/**
 * Signals (HIRING_PLAN.md H13): companies that may be misusing candidates' data or leaving them without an answer,
 * computed daily by the `company-signals` job into `company_signals`. An admin reviews each one and dismisses it with
 * a note or suspends the company with the existing action. Nothing happens to a company automatically.
 *
 * - `harvesting`: CV downloads plus exports ≥ 30 in 7 days, with fewer than 20 % of the downloaded applicants answered.
 * - `ghosting`: 20 or more people waiting longer than 7 days.
 * - `risky_edit`: a live vacancy edited into review by risk flags (in the last 7 days).
 * - `exclusionary_published`: a live vacancy with an exclusionary-wording suggestion the company did not dismiss.
 * - `review_mistakes`: reported mistakes above 10 % over at least 30 reviews (30 days).
 *
 * Rows hold counts and shares only. Registered inside `adminRoutes` (requireAdmin, no-store).
 */
import { and, desc, eq, isNotNull, isNull, lt, sql } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { db, sqlClient } from "../../db/client.js";
import { COMPANY_SIGNAL_CODES, companies, companySignals, postings, users, type CompanySignalCode } from "../../db/schema.js";
import { notFound } from "../../http/errors.js";
import { currentUser } from "../../http/security.js";
import { exclusionaryRules, currentCheck } from "../employers/assistant/check.js";
import { recordEvent } from "../events/service.js";
import { WAIT_DAYS } from "./health.js";
import { nonNeg } from "./window.js";

export const SIGNAL_RULES = {
  harvesting: { days: 7, minActions: 30, maxAnswerRate: 0.2 },
  ghosting: { minWaiting: 20 },
  risky_edit: { days: 7 },
  review_mistakes: { days: 30, minReviews: 30, minShare: 0.1 },
} as const;

type Found = { companyId: string; code: CompanySignalCode; postingId?: string; data: Record<string, number> };

const ago = (now: Date, days: number) => new Date(now.getTime() - days * 86_400_000).toISOString();

async function harvesting(now: Date): Promise<Found[]> {
  const r = SIGNAL_RULES.harvesting;
  const rows = await sqlClient<{ companyId: string; downloads: number; exports: number; downloaded: number; answered: number }[]>`
    with d as (
      select e.data->>'companyId' as company_id, e.type, e.entity_id from events e
      where e.type in ('employer.cv_downloaded', 'employer.original_downloaded', 'employer.applicants_exported')
        and e.created_at > ${ago(now, r.days)}::timestamptz and e.created_at <= ${now.toISOString()}::timestamptz
    )
    select c.id as "companyId",
      count(*) filter (where d.type <> 'employer.applicants_exported' and s.id is not null)::int as downloads,
      count(*) filter (where d.type = 'employer.applicants_exported')::int as exports,
      count(distinct s.id)::int as downloaded,
      count(distinct s.id) filter (where s.answered_at is not null)::int as answered
    from d
    join companies c on c.id::text = d.company_id
    left join submissions s on d.type <> 'employer.applicants_exported' and s.id = d.entity_id
      and s.source = 'platform' and s.company_id = c.id
    group by c.id`;
  return rows.flatMap((row) => {
    if (row.downloads + row.exports < r.minActions) return [];
    // Exports alone (no downloaded applicant to measure by) count as unanswered.
    const rate = row.downloaded > 0 ? row.answered / row.downloaded : 0;
    if (rate >= r.maxAnswerRate) return [];
    return [
      {
        companyId: row.companyId,
        code: "harvesting" as const,
        data: { downloads: row.downloads, exports: row.exports, answerRate: Math.round(rate * 100) / 100 },
      },
    ];
  });
}

async function ghosting(now: Date): Promise<Found[]> {
  const rows = await sqlClient<{ companyId: string; waiting: number }[]>`
    select s.company_id as "companyId", count(*)::int as waiting from submissions s
    where s.source = 'platform' and s.answered_at is null and s.stage in ('new', 'viewed')
      and s.delivered_at <= ${ago(now, WAIT_DAYS)}::timestamptz
    group by 1 having count(*) >= ${SIGNAL_RULES.ghosting.minWaiting}`;
  return rows.map((row) => ({ companyId: row.companyId, code: "ghosting" as const, data: { waiting: row.waiting } }));
}

async function riskyEdits(now: Date): Promise<Found[]> {
  // A posting that was live before the edit: published once, earlier than the request for review.
  const rows = await sqlClient<{ companyId: string; postingId: string; edits: number }[]>`
    select p.company_id as "companyId", p.id as "postingId", count(*)::int as edits
    from events e join postings p on p.id = e.entity_id
    where e.type = 'posting.review_requested' and e.data->>'reason' = 'risk_flags'
      and e.created_at > ${ago(now, SIGNAL_RULES.risky_edit.days)}::timestamptz and e.created_at <= ${now.toISOString()}::timestamptz
      and p.published_at is not null and p.published_at < e.created_at
    group by 1, 2`;
  return rows.map((row) => ({
    companyId: row.companyId,
    code: "risky_edit" as const,
    postingId: row.postingId,
    data: { edits: row.edits },
  }));
}

async function exclusionaryPublished(): Promise<Found[]> {
  const live = await db
    .select({ id: postings.id, companyId: postings.companyId, content: postings.content, assist: postings.assist })
    .from(postings)
    .where(eq(postings.status, "published"));
  return live.flatMap((p) => {
    const dismissed = new Set(currentCheck(p)?.dismissed ?? []);
    const open = exclusionaryRules(p.content).filter((s) => !dismissed.has(s.id));
    return open.length
      ? [{ companyId: p.companyId, code: "exclusionary_published" as const, postingId: p.id, data: { phrases: open.length } }]
      : [];
  });
}

async function reviewMistakes(now: Date): Promise<Found[]> {
  const r = SIGNAL_RULES.review_mistakes;
  const from = ago(now, r.days);
  const rows = await sqlClient<{ companyId: string; reviews: number; reported: number }[]>`
    with reviewed as (
      select s.company_id, count(*)::int as reviews from applicant_reviews ar join submissions s on s.id = ar.submission_id
      where ar.status = 'ready' and coalesce(ar.band, '') <> 'check'
        and ar.reviewed_at > ${from}::timestamptz and ar.reviewed_at <= ${now.toISOString()}::timestamptz
      group by 1
    ), reported as (
      select e.data->>'companyId' as company_id, count(*)::int as reported from events e
      where e.type = 'employer.review_reported'
        and e.created_at > ${from}::timestamptz and e.created_at <= ${now.toISOString()}::timestamptz
      group by 1
    )
    select v.company_id as "companyId", v.reviews, coalesce(p.reported, 0)::int as reported
    from reviewed v left join reported p on p.company_id = v.company_id::text
    where v.reviews >= ${r.minReviews}`;
  return rows
    .filter((row) => row.reported / row.reviews > r.minShare)
    .map((row) => ({ companyId: row.companyId, code: "review_mistakes" as const, data: { reviews: row.reviews, reported: row.reported } }));
}

/**
 * Computes every signal and stores them. A signal found again keeps its first-seen time and its dismissal; one no
 * longer found is cleared; one found again after it cleared opens anew (without the old dismissal).
 */
export async function computeSignals(now = new Date()): Promise<{ found: number; cleared: number }> {
  const found = (await Promise.all([harvesting(now), ghosting(now), riskyEdits(now), exclusionaryPublished(), reviewMistakes(now)])).flat();
  return db.transaction(async (tx) => {
    for (const f of found) {
      await tx
        .insert(companySignals)
        .values({
          companyId: f.companyId,
          code: f.code,
          subject: f.postingId ?? "",
          postingId: f.postingId ?? null,
          data: f.data,
          firstSeenAt: now,
          lastSeenAt: now,
        })
        .onConflictDoUpdate({
          target: [companySignals.companyId, companySignals.code, companySignals.subject],
          set: {
            data: f.data,
            lastSeenAt: now,
            firstSeenAt: sql`case when ${companySignals.clearedAt} is null then ${companySignals.firstSeenAt} else ${now.toISOString()}::timestamptz end`,
            dismissedAt: sql`case when ${companySignals.clearedAt} is null then ${companySignals.dismissedAt} end`,
            dismissedBy: sql`case when ${companySignals.clearedAt} is null then ${companySignals.dismissedBy} end`,
            dismissNote: sql`case when ${companySignals.clearedAt} is null then ${companySignals.dismissNote} end`,
            clearedAt: null,
          },
        });
    }
    const cleared = await tx
      .update(companySignals)
      .set({ clearedAt: now })
      .where(and(isNull(companySignals.clearedAt), lt(companySignals.lastSeenAt, now)))
      .returning({ id: companySignals.id });
    return { found: found.length, cleared: cleared.length };
  });
}

const SignalOut = z.object({
  id: z.uuid(),
  code: z.enum(COMPANY_SIGNAL_CODES),
  company: z.object({ id: z.uuid(), name: z.string(), suspended: z.boolean() }),
  // Vacancy signals: the posting and its title (the company's own text).
  posting: z.object({ id: z.uuid(), title: z.string() }).nullable(),
  data: z.record(z.string(), z.number()),
  firstSeenAt: z.string(),
  lastSeenAt: z.string(),
  dismissedAt: z.string().nullable(),
  dismissedByName: z.string().nullable(),
  // The admin's internal note. Admin-only; never in the audit log.
  dismissNote: z.string().nullable(),
});

const LIST_LIMIT = 100;

export const signalRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    "/signals",
    {
      schema: {
        tags: ["admin"],
        description:
          "Signals about companies (HIRING_PLAN.md H13), computed daily: open ones (not dismissed) or dismissed ones, while " +
          "they last, most recent first (at most 100). Counts only, never anything about an applicant.",
        querystring: z.object({ status: z.enum(["open", "dismissed"]).default("open") }),
        response: { 200: z.object({ items: z.array(SignalOut), total: nonNeg }) },
      },
    },
    async (request) => {
      const where = and(
        isNull(companySignals.clearedAt),
        request.query.status === "open" ? isNull(companySignals.dismissedAt) : isNotNull(companySignals.dismissedAt),
      );
      const [[total], rows] = await Promise.all([
        db
          .select({ n: sql<number>`count(*)::int` })
          .from(companySignals)
          .where(where),
        db
          .select({
            signal: companySignals,
            companyName: companies.name,
            suspendedAt: companies.suspendedAt,
            title: sql<string | null>`${postings.content}->>'title'`,
            dismissedByName: users.displayName,
          })
          .from(companySignals)
          .innerJoin(companies, eq(companies.id, companySignals.companyId))
          .leftJoin(postings, eq(postings.id, companySignals.postingId))
          .leftJoin(users, eq(users.id, companySignals.dismissedBy))
          .where(where)
          .orderBy(desc(companySignals.lastSeenAt), desc(companySignals.firstSeenAt), desc(companySignals.id))
          .limit(LIST_LIMIT),
      ]);
      return {
        total: total?.n ?? 0,
        items: rows.map(({ signal: s, ...r }) => ({
          id: s.id,
          code: s.code,
          company: { id: s.companyId, name: r.companyName, suspended: r.suspendedAt !== null },
          posting: s.postingId ? { id: s.postingId, title: r.title ?? "" } : null,
          data: s.data,
          firstSeenAt: s.firstSeenAt.toISOString(),
          lastSeenAt: s.lastSeenAt.toISOString(),
          dismissedAt: s.dismissedAt?.toISOString() ?? null,
          dismissedByName: s.dismissedAt ? r.dismissedByName : null,
          dismissNote: s.dismissNote,
        })),
      };
    },
  );

  app.post(
    "/signals/:id/dismiss",
    {
      schema: {
        tags: ["admin"],
        description:
          "Dismisses a signal with an internal note. It stays dismissed while the daily job keeps finding it; once it " +
          "clears and comes back, it is open again. Recorded in the audit log (the signal's code, never the note).",
        params: z.object({ id: z.uuid() }),
        body: z.object({ note: z.string().trim().min(1).max(300) }),
        response: { 200: z.object({ dismissed: z.boolean() }) },
      },
    },
    async (request) => {
      const admin = currentUser(request);
      const [row] = await db
        .update(companySignals)
        .set({ dismissedAt: new Date(), dismissedBy: admin.id, dismissNote: request.body.note })
        .where(and(eq(companySignals.id, request.params.id), isNull(companySignals.clearedAt), isNull(companySignals.dismissedAt)))
        .returning();
      if (!row) {
        const exists = await db.query.companySignals.findFirst({ where: eq(companySignals.id, request.params.id) });
        if (!exists || exists.clearedAt) throw notFound("Signal");
        return { dismissed: true };
      }
      await recordEvent({
        userId: admin.id,
        actor: "admin",
        type: "admin.signal_dismissed",
        entityType: "company",
        entityId: row.companyId,
        data: { signal: row.code },
      });
      return { dismissed: true };
    },
  );

  app.post(
    "/signals/check",
    {
      schema: {
        tags: ["admin"],
        description: "Computes the signals now instead of waiting for the daily run (no AI). Returns how many were found and cleared.",
        response: { 200: z.object({ found: nonNeg, cleared: nonNeg }) },
      },
    },
    async (request) => {
      const result = await computeSignals();
      await recordEvent({
        userId: currentUser(request).id,
        actor: "admin",
        type: "admin.signals_checked",
        data: { results: result.found },
      });
      return result;
    },
  );
};
