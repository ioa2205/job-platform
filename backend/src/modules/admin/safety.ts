/**
 * Admin · safety tools (EMPLOYER_ADMIN_PLAN.md M4): reported vacancies, takedown and restore of any vacancy, and
 * account suspension. Registered inside `adminRoutes` (requireAdmin, no-store).
 *
 * Reports are shown grouped by vacancy with counts and the reporters' words, never who reported. A removed vacancy
 * answers 404 to candidates and cannot be applied to. For an employer's vacancy the takedown holds until an admin
 * restores it: the employer can pause or close the posting but not publish it again (`refuseRemoved` in publish.ts).
 */
import { and, eq, inArray, sql } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { db, sqlClient } from "../../db/client.js";
import {
  applications,
  companyMembers,
  events,
  oneTimeCodes,
  postings,
  sessions,
  users,
  vacancies,
  vacancyReports,
} from "../../db/schema.js";
import { ApiError, notFound } from "../../http/errors.js";
import { currentUser } from "../../http/security.js";
import { enqueue } from "../../jobs/queue.js";
import { SCAM_HIDE_THRESHOLD } from "../../lib/scam.js";
import { logger } from "../../logger.js";
import { unclaimVacancy } from "../employers/claims.js";
import { TAKEN_DOWN } from "../employers/publish.js";
import { withdrawFromJobsChannel } from "../employers/jobs-channel.js";
import { recordEvent } from "../events/service.js";
import { notify } from "../notifications/service.js";
import { REPORT_REASONS, unhideAfterReports } from "../vacancies/reports.js";
import { nonNeg } from "./window.js";

/** Why an account was suspended. Stored as a code in `users.suspendedReason`. */
export const USER_SUSPENSION_REASONS = ["fraud", "abuse", "spam", "impersonation", "other"] as const;

const PAGE_SIZE = 25;
const SEARCH_LIMIT = 20;

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type VacancyStatus = "active" | "expired" | "removed";

const VacancyRef = z.object({
  id: z.uuid(),
  title: z.string(),
  company: z.string().nullable(),
  status: z.enum(["active", "expired", "removed"]),
  // "employer" for a vacancy posted on the platform; otherwise where it was collected (telegram, hh, manual).
  sourceKinds: z.array(z.string()),
  companyId: z.uuid().nullable(),
  postingStatus: z.enum(["draft", "pending_review", "published", "paused", "closed", "rejected"]).nullable(),
  // The scam score is at the hide threshold: matching leaves it out (by the rules or after three money reports).
  hidden: z.boolean(),
});

const ReportGroup = z.object({
  vacancy: VacancyRef,
  reports: nonNeg,
  reasons: z.array(z.object({ reason: z.enum(REPORT_REASONS), count: nonNeg })),
  // The reporters' own words, newest first, at most three. Never who wrote them.
  latestDetails: z.array(z.string()),
  firstReportedAt: z.string(),
  lastReportedAt: z.string(),
  resolution: z.enum(["removed", "kept"]).nullable(),
});

type RefRow = {
  id: string;
  title: string;
  company: string | null;
  status: VacancyStatus;
  sourceKinds: string[] | null;
  companyId: string | null;
  postingStatus: z.infer<typeof VacancyRef>["postingStatus"];
  scamScore: number;
};

function refOut(r: RefRow): z.infer<typeof VacancyRef> {
  return {
    id: r.id,
    title: r.title,
    company: r.company,
    status: r.status,
    sourceKinds: r.companyId ? ["employer", ...(r.sourceKinds ?? [])] : (r.sourceKinds ?? []),
    companyId: r.companyId,
    postingStatus: r.postingStatus,
    hidden: r.scamScore >= SCAM_HIDE_THRESHOLD,
  };
}

// Columns shared by the report queue and the vacancy search (`v` is the vacancy).
const refColumns = () => sqlClient`
  v.id, v.title, v.company, v.status, v.company_id as "companyId", v.scam_score as "scamScore",
  (select array_agg(distinct s.kind order by s.kind) from vacancy_listings vl join listings l on l.id = vl.listing_id
    join sources s on s.id = l.source_id where vl.vacancy_id = v.id) as "sourceKinds",
  (select p.status from postings p where p.vacancy_id = v.id and p.company_id = v.company_id limit 1) as "postingStatus"`;

/** Tells every member of the posting's company what an admin did to its vacancy. A delivery failure keeps the decision. */
async function notifyCompany(
  posting: { id: string; companyId: string; title: string },
  decision: "rejected" | "removed" | "restored" | "unclaimed",
  reason: string | null,
) {
  const members = await db
    .select({ userId: companyMembers.userId, companyName: sql<string>`(select name from companies where id = ${posting.companyId})` })
    .from(companyMembers)
    // H12: owners and recruiters; interviewers do not work on vacancies.
    .where(and(eq(companyMembers.companyId, posting.companyId), inArray(companyMembers.role, ["owner", "recruiter"])));
  for (const m of members) {
    await notify(m.userId, {
      kind: "employer_posting_reviewed",
      companyId: posting.companyId,
      companyName: m.companyName,
      postingId: posting.id,
      title: posting.title,
      decision,
      reason,
    });
  }
}

type Takedown = { posting: { id: string; companyId: string; title: string } | null; postingRejected: boolean };

/**
 * Takes a vacancy out of every candidate view. `rejectPosting` (a report found true) also refuses the employer's
 * posting as `misleading`; otherwise the posting stays published but marked, so the admin can restore it.
 */
async function takeDown(tx: Tx, vacancyId: string, rejectPosting: boolean): Promise<Takedown> {
  await tx.update(vacancies).set({ status: "removed" }).where(eq(vacancies.id, vacancyId));
  const [posting] = await tx.select().from(postings).where(eq(postings.vacancyId, vacancyId)).for("update");
  if (!posting) return { posting: null, postingRejected: false };
  const ref = { id: posting.id, companyId: posting.companyId, title: posting.content.title ?? "" };
  if (rejectPosting && ["published", "paused", "pending_review"].includes(posting.status)) {
    await tx
      .update(postings)
      .set({ status: "rejected", reviewReason: "misleading", updatedAt: new Date() })
      .where(eq(postings.id, posting.id));
    return { posting: ref, postingRejected: true };
  }
  if (posting.status === "published") {
    await tx.update(postings).set({ reviewReason: TAKEN_DOWN, updatedAt: new Date() }).where(eq(postings.id, posting.id));
  }
  return { posting: ref, postingRejected: false };
}

/**
 * Locks the employer's posting of a vacancy, if any, before the vacancy itself: publishing locks the posting and then
 * writes the vacancy, so taking the locks in the same order means the two can never wait on each other.
 */
async function lockPostingOf(tx: Tx, vacancyId: string): Promise<void> {
  await tx.select({ id: postings.id }).from(postings).where(eq(postings.vacancyId, vacancyId)).for("update");
}

async function resolveOpenReports(tx: Tx, vacancyId: string, resolution: "removed" | "kept", adminId: string): Promise<number> {
  const rows = await tx
    .update(vacancyReports)
    .set({ status: "resolved", resolution, resolvedBy: adminId, resolvedAt: new Date() })
    .where(and(eq(vacancyReports.vacancyId, vacancyId), eq(vacancyReports.status, "open")))
    .returning({ id: vacancyReports.id });
  return rows.length;
}

async function matchSoon(vacancyId: string) {
  try {
    await enqueue("match-vacancy", { vacancyId }, { singletonKey: vacancyId, singletonSeconds: 60 });
  } catch (err) {
    logger.warn({ err: err instanceof Error ? err.message : err, vacancyId }, "Could not queue matching for a restored vacancy");
  }
}

async function vacancyRef(id: string) {
  const [row] = await sqlClient<RefRow[]>`select ${refColumns()} from vacancies v where v.id = ${id}::uuid`;
  return row ? refOut(row) : null;
}

export const safetyRoutes: FastifyPluginAsyncZod = async (app) => {
  // ── Reported vacancies ──────────────────────────────────────────────────────

  app.get(
    "/reports",
    {
      schema: {
        tags: ["admin"],
        description:
          "Reports grouped by vacancy, 25 per page; by default the open ones, most reported first. Shows reason counts and " +
          "the latest details, never who reported.",
        querystring: z.object({
          status: z.enum(["open", "resolved"]).default("open"),
          page: z.coerce.number().int().min(1).max(10000).default(1),
        }),
        response: {
          200: z.object({
            items: z.array(ReportGroup),
            total: nonNeg,
            page: z.number().int().positive(),
            pageSize: z.number().int().positive(),
          }),
        },
      },
    },
    async (request) => {
      const { status, page } = request.query;
      const [[count], rows] = await Promise.all([
        sqlClient<{ n: number }[]>`select count(distinct vacancy_id)::int as n from vacancy_reports where status = ${status}`,
        sqlClient<
          (RefRow & {
            reports: number;
            reasons: Array<{ reason: (typeof REPORT_REASONS)[number]; count: number }>;
            latestDetails: string[] | null;
            firstReportedAt: Date;
            lastReportedAt: Date;
            resolution: "removed" | "kept" | null;
          })[]
        >`with grouped as (
            select r.vacancy_id, count(*)::int as reports, min(r.created_at) as first_at, max(r.updated_at) as last_at,
              (array_agg(r.resolution order by r.resolved_at desc nulls last))[1] as resolution
            from vacancy_reports r where r.status = ${status} group by r.vacancy_id
          )
          select ${refColumns()}, g.reports, g.first_at as "firstReportedAt", g.last_at as "lastReportedAt", g.resolution,
            (select json_agg(json_build_object('reason', x.reason, 'count', x.n) order by x.n desc, x.reason)
              from (select reason, count(*)::int as n from vacancy_reports
                where vacancy_id = v.id and status = ${status} group by reason) x) as reasons,
            (select array_agg(d.details) from (select details from vacancy_reports
                where vacancy_id = v.id and status = ${status} and details is not null and details <> ''
                order by updated_at desc limit 3) d) as "latestDetails"
          from grouped g join vacancies v on v.id = g.vacancy_id
          order by ${status === "open" ? sqlClient`g.reports desc, g.first_at asc` : sqlClient`g.last_at desc`}, v.id
          limit ${PAGE_SIZE} offset ${(page - 1) * PAGE_SIZE}`,
      ]);
      return {
        items: rows.map((r) => ({
          vacancy: refOut(r),
          reports: r.reports,
          reasons: r.reasons ?? [],
          latestDetails: r.latestDetails ?? [],
          firstReportedAt: new Date(r.firstReportedAt).toISOString(),
          lastReportedAt: new Date(r.lastReportedAt).toISOString(),
          resolution: status === "resolved" ? r.resolution : null,
        })),
        total: count?.n ?? 0,
        page,
        pageSize: PAGE_SIZE,
      };
    },
  );

  app.post(
    "/reports/vacancy/:vacancyId/resolve",
    {
      schema: {
        tags: ["admin"],
        description:
          "Resolves every open report about a vacancy. `removed` takes the vacancy down and, for an employer's posting, " +
          "refuses it as misleading and tells the company; `kept` leaves it (and undoes the automatic hiding, if any).",
        params: z.object({ vacancyId: z.uuid() }),
        body: z.object({ resolution: z.enum(["removed", "kept"]) }),
        response: { 200: z.object({ resolved: nonNeg, vacancy: VacancyRef }) },
      },
    },
    async (request) => {
      const admin = currentUser(request);
      const { vacancyId } = request.params;
      const { resolution } = request.body;
      const outcome = await db.transaction(async (tx) => {
        await lockPostingOf(tx, vacancyId);
        const [vacancy] = await tx.select({ id: vacancies.id }).from(vacancies).where(eq(vacancies.id, vacancyId)).for("update");
        if (!vacancy) throw notFound("Vacancy");
        const resolved = await resolveOpenReports(tx, vacancyId, resolution, admin.id);
        if (!resolved) throw new ApiError(409, "no_open_reports", "This vacancy has no open reports");
        const down = resolution === "removed" ? await takeDown(tx, vacancyId, true) : null;
        if (resolution === "kept") await unhideAfterReports(tx, vacancyId);
        return { resolved, down };
      });
      await recordEvent({
        userId: admin.id,
        actor: "admin",
        type: "admin.report_resolution",
        entityType: "vacancy",
        entityId: vacancyId,
        data: { resolution, results: outcome.resolved },
      });
      if (outcome.down?.posting && outcome.down.postingRejected) {
        await notifyCompany(outcome.down.posting, "rejected", "misleading");
      }
      if (outcome.down?.posting) await withdrawFromJobsChannel({ postingIds: [outcome.down.posting.id] });
      return { resolved: outcome.resolved, vacancy: (await vacancyRef(vacancyId))! };
    },
  );

  // ── Any vacancy: find, remove, restore ──────────────────────────────────────

  app.get(
    "/vacancies",
    {
      schema: {
        tags: ["admin"],
        description: "Find a vacancy by id, or by words in its title or company. At most 20, most recently seen first.",
        querystring: z.object({ q: z.string().trim().min(2).max(120) }),
        response: { 200: z.object({ items: z.array(VacancyRef) }) },
      },
    },
    async (request) => {
      const q = request.query.q;
      const byId = z.uuid().safeParse(q).success;
      const like = `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
      const rows = await sqlClient<RefRow[]>`select ${refColumns()} from vacancies v
        where ${byId ? sqlClient`v.id = ${q}::uuid` : sqlClient`(v.title ilike ${like} or v.company ilike ${like})`}
        order by v.last_seen_at desc, v.id limit ${SEARCH_LIMIT}`;
      await recordEvent({ userId: admin(request), actor: "admin", type: "admin.vacancy_lookup", data: { results: rows.length } });
      return { items: rows.map(refOut) };
    },
  );

  app.post(
    "/vacancies/:id/status",
    {
      schema: {
        tags: ["admin"],
        description:
          "Remove a vacancy from every candidate view, or restore one an admin removed. Works for collected and employer " +
          "vacancies; an employer's vacancy can be restored only while its posting is published. The reason is internal.",
        params: z.object({ id: z.uuid() }),
        body: z.object({ status: z.enum(["removed", "active"]), reason: z.string().trim().min(1).max(200) }),
        response: { 200: z.object({ vacancy: VacancyRef }) },
      },
    },
    async (request) => {
      const adminId = admin(request);
      const { status, reason } = request.body;
      const vacancyId = request.params.id;
      const now = new Date();
      const result = await db.transaction(async (tx) => {
        await lockPostingOf(tx, vacancyId);
        const [vacancy] = await tx.select().from(vacancies).where(eq(vacancies.id, vacancyId)).for("update");
        if (!vacancy) throw notFound("Vacancy");
        if (status === "removed") {
          if (vacancy.status === "removed") throw new ApiError(409, "invalid_transition", "This vacancy is already removed");
          const down = await takeDown(tx, vacancyId, false);
          // A takedown answers every open report about it.
          await resolveOpenReports(tx, vacancyId, "removed", adminId);
          return { notice: down.posting ? { posting: down.posting, decision: "removed" as const } : null, restored: false };
        }
        if (vacancy.status !== "removed") throw new ApiError(409, "invalid_transition", "Only a removed vacancy can be restored");
        const [posting] = await tx.select().from(postings).where(eq(postings.vacancyId, vacancyId)).for("update");
        if (vacancy.companyId && posting?.status !== "published") {
          throw new ApiError(409, "posting_not_live", "The employer's posting is not published, so its vacancy cannot be restored");
        }
        const expired = (vacancy.expiresAt && vacancy.expiresAt <= now) || (vacancy.deadline && vacancy.deadline <= now);
        await tx
          .update(vacancies)
          .set({ status: expired ? "expired" : "active" })
          .where(eq(vacancies.id, vacancyId));
        if (posting?.reviewReason === TAKEN_DOWN) {
          await tx.update(postings).set({ reviewReason: null, updatedAt: now }).where(eq(postings.id, posting.id));
        }
        const notice = posting
          ? { posting: { id: posting.id, companyId: posting.companyId, title: posting.content.title ?? "" }, decision: "restored" as const }
          : null;
        return { notice, restored: !expired };
      });
      // The reason is the admin's free text: kept in the vacancy's history (`note`), never in the audit log.
      await recordEvent({
        userId: adminId,
        actor: "admin",
        type: "admin.vacancy_status",
        entityType: "vacancy",
        entityId: vacancyId,
        data: { status, note: reason },
      });
      if (result.notice) await notifyCompany(result.notice.posting, result.notice.decision, null);
      if (result.notice?.decision === "removed") await withdrawFromJobsChannel({ postingIds: [result.notice.posting.id] });
      if (result.restored) await matchSoon(vacancyId);
      return { vacancy: (await vacancyRef(vacancyId))! };
    },
  );

  app.post(
    "/vacancies/:id/unclaim",
    {
      schema: {
        tags: ["admin"],
        description:
          "Reverses a company's claim of a collected vacancy (EMPLOYER_ADMIN_PLAN.md M8): the vacancy becomes the " +
          "collected record it was, the company's posting closes (reviewReason unclaimed) and its members are told. " +
          "Applications already delivered stay with the company. 409 not_claimed when no company claimed it. The reason " +
          "is internal.",
        params: z.object({ id: z.uuid() }),
        body: z.object({ reason: z.string().trim().min(1).max(200) }),
        response: { 200: z.object({ vacancy: VacancyRef }) },
      },
    },
    async (request) => {
      const adminId = admin(request);
      const vacancyId = request.params.id;
      const result = await unclaimVacancy(vacancyId);
      await recordEvent({
        userId: adminId,
        actor: "admin",
        type: "admin.vacancy_unclaimed",
        entityType: "vacancy",
        entityId: vacancyId,
        data: { postingId: result.posting.id, companyId: result.companyId, note: request.body.reason },
      });
      // In the company's history too, next to the claim.
      await recordEvent({
        userId: adminId,
        actor: "admin",
        type: "admin.company_vacancy_unclaimed",
        entityType: "company",
        entityId: result.companyId,
        data: { vacancyId, postingId: result.posting.id },
      });
      const title = result.posting.content.title ?? "";
      await notifyCompany({ id: result.posting.id, companyId: result.companyId, title }, "unclaimed", null);
      await withdrawFromJobsChannel({ postingIds: [result.posting.id] });
      if (result.restored) await matchSoon(vacancyId);
      return { vacancy: (await vacancyRef(vacancyId))! };
    },
  );

  // ── Accounts ────────────────────────────────────────────────────────────────

  app.post(
    "/users/:id/suspension",
    {
      schema: {
        tags: ["admin"],
        description:
          "Suspend an account (a reason code is required) or restore it. Suspending signs it out everywhere, blocks every " +
          "sign-in method and returns its scheduled sends to review. Admin accounts cannot be suspended.",
        params: z.object({ id: z.uuid() }),
        body: z.object({ suspended: z.boolean(), reason: z.enum(USER_SUSPENSION_REASONS).optional() }),
        response: {
          200: z.object({
            status: z.enum(["active", "suspended"]),
            suspendedReason: z.enum(USER_SUSPENSION_REASONS).nullable(),
            sessionsEnded: nonNeg,
          }),
        },
      },
    },
    async (request) => {
      const adminId = admin(request);
      const { suspended, reason } = request.body;
      if (suspended && !reason) throw new ApiError(400, "reason_required", "Choose why the account is suspended");
      const result = await db.transaction(async (tx) => {
        const [target] = await tx.select().from(users).where(eq(users.id, request.params.id)).for("update");
        if (!target) throw notFound("User");
        if (target.role === "admin") throw new ApiError(409, "admin_account", "Admin accounts cannot be suspended");
        if (!suspended) {
          await tx.update(users).set({ status: "active", suspendedReason: null, updatedAt: new Date() }).where(eq(users.id, target.id));
          return { sessionsEnded: 0, cancelled: [] as string[] };
        }
        await tx.update(users).set({ status: "suspended", suspendedReason: reason!, updatedAt: new Date() }).where(eq(users.id, target.id));
        const ended = await tx.delete(sessions).where(eq(sessions.userId, target.id)).returning({ id: sessions.id });
        // Unused sign-in links would fail at createSession anyway; removing them leaves nothing behind.
        await tx.delete(oneTimeCodes).where(and(eq(oneTimeCodes.userId, target.id), sql`${oneTimeCodes.usedAt} is null`));
        const cancelled = await tx
          .update(applications)
          .set({ status: "prepared", sendAt: null, statusChangedAt: new Date(), updatedAt: new Date() })
          .where(and(eq(applications.userId, target.id), eq(applications.status, "approved")))
          .returning({ id: applications.id });
        if (cancelled.length) {
          await tx.insert(events).values(
            cancelled.map((a) => ({
              userId: target.id,
              actor: "system" as const,
              type: "application.send_cancelled",
              entityType: "application",
              entityId: a.id,
              data: { reason: "account_suspended" },
            })),
          );
        }
        return { sessionsEnded: ended.length, cancelled: cancelled.map((c) => c.id) };
      });
      await recordEvent({
        userId: adminId,
        actor: "admin",
        type: "admin.user_suspension",
        entityType: "user",
        entityId: request.params.id,
        data: { suspended, ...(suspended ? { reason } : {}) },
      });
      return {
        status: suspended ? ("suspended" as const) : ("active" as const),
        suspendedReason: suspended ? reason! : null,
        sessionsEnded: result.sessionsEnded,
      };
    },
  );
};

function admin(request: Parameters<typeof currentUser>[0]): string {
  return currentUser(request).id;
}
