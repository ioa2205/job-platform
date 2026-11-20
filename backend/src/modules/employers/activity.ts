/**
 * How each vacancy is doing (HIRING_PLAN.md H1): who opened it, how many opened its link, and its applicants' state.
 *
 * - Opens are recorded on the server only: the candidate's vacancy page and the public link page call `recordView`
 *   and `recordLinkOpen`. Members of the company and admins are never counted, and a failure never fails the page.
 * - Counts come from grouped queries over all of a company's postings at once, never one query per row.
 * - A number the data cannot support is null: `suggestedTo` below 10 (principle 7), the answer share below 5
 *   applicants, the answer time below 5 answered (D19).
 */
import { and, eq, gte, inArray, isNotNull, lt, sql } from "drizzle-orm";
import { z } from "zod";
import { config } from "../../config.js";
import { db } from "../../db/client.js";
import { companyMembers, matches, postings, submissions, vacancies, vacancyLinkOpens, vacancyViews } from "../../db/schema.js";
import { logger } from "../../logger.js";
import { feedRules } from "../feed/shortlist.js";
import type { Posting } from "./publish.js";
import { coarse } from "./reach.js";
import { WAITING_AFTER_DAYS } from "./submission-notices.js";

const DAY = 86_400_000;
/** Below this many applicants (withdrawn ones left out) the answer share says nothing. */
export const ANSWER_SHARE_MIN = 5;
/** Below this many answered applicants the answer time says nothing. */
export const ANSWER_DAYS_MIN = 5;
/** `suggestedTo` is shown from this many people, rounded down (principle 7). */
export const SUGGESTED_MIN = 10;
export const SERIES_DAYS = 30;
export const VIEWS_KEEP_AFTER_CLOSE_DAYS = 90;
export const LINK_OPENS_KEEP_DAYS = 400;

const STAGES = ["new", "viewed", "shortlisted", "contacted", "interview", "offer", "hired", "rejected", "withdrawn", "closed"] as const;

export const PostingCounts = z.object({
  // Applicants, withdrawn ones left out.
  applicants: z.number().int(),
  // Not answered yet: new or only viewed.
  new: z.number().int(),
  // New or viewed for more than three days.
  waiting: z.number().int(),
  byStage: z.record(z.enum(STAGES), z.number().int()),
  // People whose feed suggests this vacancy now; null below 10, rounded down (principle 7).
  suggestedTo: z.number().int().nullable(),
  // Signed-in people who opened the vacancy, once each.
  openedBy: z.number().int(),
  // Opens of the public link.
  linkOpens: z.number().int(),
  // Share of applicants who heard back (D19); null below 5 applicants.
  answeredShare: z.number().min(0).max(1).nullable(),
  // Median whole days from applying to hearing back; null below 5 answered.
  medianAnswerDays: z.number().int().nonnegative().nullable(),
  // Whole days until a live or paused vacancy ends; null otherwise.
  daysLeft: z.number().int().nonnegative().nullable(),
});
export type PostingCounts = z.infer<typeof PostingCounts>;

export const SeriesDay = z.object({
  day: z.string(),
  opens: z.number().int(),
  linkOpens: z.number().int(),
  applied: z.number().int(),
});

/** The calendar day in the service's time zone, as YYYY-MM-DD. */
export function localDay(at: Date, timeZone = config.TIMEZONE): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

const localDate = (column: unknown) => sql<string>`to_char((${column} at time zone ${config.TIMEZONE})::date, 'YYYY-MM-DD')`;

type Viewer = { id: string; role: string } | null | undefined;

/** Recording must never fail the page that triggers it; only the error's message is logged, never who or what. */
async function quietly(what: string, run: () => Promise<unknown>): Promise<void> {
  try {
    await run();
  } catch (err) {
    logger.warn({ err: err instanceof Error ? err.message : String(err) }, `Could not record ${what}`);
  }
}

const notMember = (companyId: string, userId: string) =>
  sql`not exists (select 1 from ${companyMembers} where ${companyMembers.companyId} = ${companyId} and ${companyMembers.userId} = ${userId})`;

/** A signed-in person opened an employer's vacancy: one row per person, members and admins left out. */
export async function recordView(vacancy: { id: string; companyId: string | null }, viewer: Viewer): Promise<void> {
  if (!vacancy.companyId || !viewer || viewer.role === "admin") return;
  const { companyId } = vacancy;
  await quietly("a vacancy view", () =>
    db.execute(sql`
      insert into ${vacancyViews} (vacancy_id, user_id)
      select ${vacancy.id}, ${viewer.id} where ${notMember(companyId, viewer.id)}
      on conflict do nothing`),
  );
}

/** Someone opened the vacancy's public link and it answered 200: today's count goes up by one. */
export async function recordLinkOpen(vacancy: { id: string; companyId: string }, viewer: Viewer, now = new Date()): Promise<void> {
  if (viewer?.role === "admin") return;
  const day = localDay(now);
  await quietly("a link open", () =>
    db.execute(sql`
      insert into ${vacancyLinkOpens} (vacancy_id, day, count)
      select ${vacancy.id}, ${day}::date, 1 ${viewer ? sql`where ${notMember(vacancy.companyId, viewer.id)}` : sql``}
      on conflict (vacancy_id, day) do update set count = ${vacancyLinkOpens.count} + 1`),
  );
}

/**
 * Daily: views of vacancies whose posting closed more than 90 days ago, and link counts older than 400 days. Views also
 * go with the account (foreign key). Returns the rows removed.
 */
export async function purgeActivity(now = new Date()): Promise<{ views: number; linkOpens: number }> {
  const closedBefore = new Date(now.getTime() - VIEWS_KEEP_AFTER_CLOSE_DAYS * DAY);
  const views = await db
    .delete(vacancyViews)
    .where(
      sql`exists (select 1 from ${postings} p where p.vacancy_id = ${vacancyViews.vacancyId} and p.status = 'closed' and p.updated_at <= ${closedBefore.toISOString()}::timestamptz)`,
    )
    .returning({ id: vacancyViews.vacancyId });
  const links = await db
    .delete(vacancyLinkOpens)
    .where(lt(vacancyLinkOpens.day, localDay(new Date(now.getTime() - LINK_OPENS_KEEP_DAYS * DAY))))
    .returning({ id: vacancyLinkOpens.vacancyId });
  return { views: views.length, linkOpens: links.length };
}

type PostingRef = Pick<Posting, "id" | "vacancyId" | "status" | "expiresAt">;

const empty = (): Record<(typeof STAGES)[number], number> =>
  Object.fromEntries(STAGES.map((s) => [s, 0])) as Record<(typeof STAGES)[number], number>;

/**
 * People whose feed suggests each vacancy now (distinct people, eligible and on the shortlist), unrounded. Only ever shown
 * through `coarse()`; the diagnostics (H10) compare it with opens.
 */
export async function suggestedRaw(companyId: string, vacancyIds: string[]): Promise<Map<string, number>> {
  if (!vacancyIds.length) return new Map();
  const rules = feedRules();
  const rows = await db
    .select({ vacancyId: matches.vacancyId, n: sql<number>`count(distinct ${matches.userId})::int` })
    .from(matches)
    .innerJoin(vacancies, eq(vacancies.id, matches.vacancyId))
    .where(and(eq(vacancies.companyId, companyId), inArray(matches.vacancyId, vacancyIds), rules.live, rules.eligible, rules.shortlist))
    .groupBy(matches.vacancyId);
  return new Map(rows.map((r) => [r.vacancyId, r.n]));
}

/** Every count of every given posting of one company, in five grouped queries. */
export async function postingCounts(companyId: string, rows: PostingRef[], now = new Date()): Promise<Map<string, PostingCounts>> {
  const postingIds = rows.map((r) => r.id);
  const vacancyIds = rows.flatMap((r) => (r.vacancyId ? [r.vacancyId] : []));
  const waitingSince = new Date(now.getTime() - WAITING_AFTER_DAYS * DAY).toISOString();
  const none = Promise.resolve([]);
  const [stages, answers, suggested, opened, links] = await Promise.all([
    postingIds.length
      ? db
          .select({
            postingId: sql<string>`${submissions.postingId}`,
            stage: submissions.stage,
            n: sql<number>`count(*)::int`,
            waiting: sql<number>`count(*) filter (where ${submissions.stage} in ('new', 'viewed') and ${submissions.deliveredAt} <= ${waitingSince}::timestamptz)::int`,
          })
          .from(submissions)
          .where(and(eq(submissions.companyId, companyId), inArray(submissions.postingId, postingIds)))
          .groupBy(submissions.postingId, submissions.stage)
      : none,
    postingIds.length
      ? db
          .select({
            postingId: sql<string>`${submissions.postingId}`,
            platform: sql<number>`count(*)::int`,
            answered: sql<number>`count(*) filter (where ${submissions.answeredAt} is not null)::int`,
            median: sql<number | null>`percentile_disc(0.5) within group (order by floor(extract(epoch from
              (${submissions.answeredAt} - ${submissions.deliveredAt})) / 86400)) filter (where ${submissions.answeredAt} is not null)`,
          })
          .from(submissions)
          .where(
            // H6: reply time is a promise to platform applicants; people the employer added hear from the employer directly.
            and(
              eq(submissions.companyId, companyId),
              inArray(submissions.postingId, postingIds),
              sql`${submissions.stage} <> 'withdrawn'`,
              eq(submissions.source, "platform"),
            ),
          )
          .groupBy(submissions.postingId)
      : none,
    suggestedRaw(companyId, vacancyIds),
    vacancyIds.length
      ? db
          .select({ vacancyId: vacancyViews.vacancyId, n: sql<number>`count(*)::int` })
          .from(vacancyViews)
          .where(inArray(vacancyViews.vacancyId, vacancyIds))
          .groupBy(vacancyViews.vacancyId)
      : none,
    vacancyIds.length
      ? db
          .select({ vacancyId: vacancyLinkOpens.vacancyId, n: sql<number>`sum(${vacancyLinkOpens.count})::int` })
          .from(vacancyLinkOpens)
          .where(inArray(vacancyLinkOpens.vacancyId, vacancyIds))
          .groupBy(vacancyLinkOpens.vacancyId)
      : none,
  ]);

  const out = new Map<string, PostingCounts>();
  for (const p of rows) {
    const byStage = empty();
    let waiting = 0;
    for (const s of stages) {
      if (s.postingId !== p.id) continue;
      byStage[s.stage] = s.n;
      waiting += s.waiting;
    }
    const applicants = STAGES.reduce((sum, s) => sum + (s === "withdrawn" ? 0 : byStage[s]), 0);
    const answer = answers.find((a) => a.postingId === p.id);
    const answered = answer?.answered ?? 0;
    const live = p.status === "published" || p.status === "paused";
    const vid = p.vacancyId;
    out.set(p.id, {
      applicants,
      new: byStage.new + byStage.viewed,
      waiting,
      byStage,
      suggestedTo: coarse((vid && suggested.get(vid)) || 0, SUGGESTED_MIN),
      openedBy: (vid && opened.find((o) => o.vacancyId === vid)?.n) || 0,
      linkOpens: (vid && links.find((l) => l.vacancyId === vid)?.n) || 0,
      // Of the platform applicants (H6): added people are answered by the employer outside the platform.
      answeredShare: (answer?.platform ?? 0) >= ANSWER_SHARE_MIN ? answered / answer!.platform : null,
      medianAnswerDays:
        answered >= ANSWER_DAYS_MIN && answer?.median !== null && answer?.median !== undefined ? Math.max(0, Number(answer.median)) : null,
      daysLeft: live && p.expiresAt ? Math.max(0, Math.ceil((p.expiresAt.getTime() - now.getTime()) / DAY)) : null,
    });
  }
  return out;
}

/** The last 30 local days of one posting, oldest first: opens by signed-in people, link opens and applications. */
export async function postingSeries(companyId: string, posting: PostingRef, now = new Date()): Promise<z.infer<typeof SeriesDay>[]> {
  const days = Array.from({ length: SERIES_DAYS }, (_, i) => localDay(new Date(now.getTime() - (SERIES_DAYS - 1 - i) * DAY)));
  // A day of margin: the local-day grouping below decides which rows belong to the window.
  const since = new Date(now.getTime() - (SERIES_DAYS + 1) * DAY);
  const vid = posting.vacancyId;
  const none = Promise.resolve([] as { day: string; n: number }[]);
  const [opens, links, applied] = await Promise.all([
    vid
      ? db
          .select({ day: localDate(vacancyViews.firstOpenedAt), n: sql<number>`count(*)::int` })
          .from(vacancyViews)
          .where(and(eq(vacancyViews.vacancyId, vid), gte(vacancyViews.firstOpenedAt, since)))
          .groupBy(sql`1`)
      : none,
    vid
      ? db
          .select({ day: sql<string>`to_char(${vacancyLinkOpens.day}, 'YYYY-MM-DD')`, n: vacancyLinkOpens.count })
          .from(vacancyLinkOpens)
          .where(and(eq(vacancyLinkOpens.vacancyId, vid), gte(vacancyLinkOpens.day, days[0]!)))
      : none,
    db
      .select({ day: localDate(submissions.deliveredAt), n: sql<number>`count(*)::int` })
      .from(submissions)
      // Applications on the platform only (H6): added people did not come through the vacancy.
      .where(
        and(
          eq(submissions.companyId, companyId),
          eq(submissions.postingId, posting.id),
          gte(submissions.deliveredAt, since),
          eq(submissions.source, "platform"),
        ),
      )
      .groupBy(sql`1`),
  ]);
  const at = (list: { day: string; n: number }[], day: string) => list.find((r) => r.day === day)?.n ?? 0;
  return days.map((day) => ({ day, opens: at(opens, day), linkOpens: at(links, day), applied: at(applied, day) }));
}

/** The Overview's last 7 days: distinct people who opened any of the company's vacancies. */
export async function openedSince(companyId: string, since: Date): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(distinct ${vacancyViews.userId})::int` })
    .from(vacancyViews)
    .innerJoin(vacancies, eq(vacancies.id, vacancyViews.vacancyId))
    .where(and(eq(vacancies.companyId, companyId), gte(vacancyViews.firstOpenedAt, since), isNotNull(vacancies.companyId)));
  return row?.n ?? 0;
}
