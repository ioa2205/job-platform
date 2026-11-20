/**
 * The employer's weekly report (HIRING_PLAN.md H8 step 2) and the windowed numbers the Overview's "this week compared
 * with last week" uses.
 *
 * - **One definition per number.** Every count here is the vacancy page's own count (`activity.ts → postingCounts`)
 *   limited to a time window, so the weeks add up to what the vacancy page shows:
 *   - `suggestedTo`: people whose feed suggested the vacancy (match made in the window, the feed's rules), shown from
 *     10 and rounded down (principle 7);
 *   - `opened`: signed-in people who first opened it in the window;
 *   - `applied`: applicants delivered in the window, withdrawn ones left out (added people count, as on the page);
 *   - `answered`: platform applicants who first heard back in the window (D19), withdrawn ones left out;
 *   - `medianAnswerDays`: the median whole days to that answer, from 5 answered;
 *   - `interviews`: agreed interviews whose time fell in the window; `offers`: offers sent in it; `hires`: applicants
 *     moved to hired in it.
 * - **When.** The `employer-weekly-reports` job runs on Mondays at 10:00 (`TIMEZONE`) and reports the Monday-to-Sunday
 *   week that just ended, for each company that is not suspended with a live vacancy or one closed in the last 7 days.
 *   A run missed while the service slept is caught up within 48 hours; later it is skipped.
 * - **Once.** `employer_reports` is unique per company and week, and members are told only by the run whose insert
 *   created the row. Rows hold ids and numbers only and are removed after 400 days.
 */
import { and, desc, eq, gte, inArray, isNull, lt, lte, sql } from "drizzle-orm";
import { config } from "../../config.js";
import { db } from "../../db/client.js";
import {
  companies,
  companyMembers,
  employerReports,
  interviewInvites,
  matches,
  offers,
  postings,
  submissions,
  vacancies,
  vacancyViews,
  type EmployerReportData,
  type ReportNumbers,
  type ReportSuggestion,
} from "../../db/schema.js";
import { toMonthlyUzs } from "../../lib/salary.js";
import { logger } from "../../logger.js";
import { startOfLocalDay } from "../assistant/service.js";
import { feedRules } from "../feed/shortlist.js";
import { notify } from "../notifications/service.js";
import { DECIDING_ROLES } from "./access.js";
import { ANSWER_DAYS_MIN, LINK_OPENS_KEEP_DAYS, localDay, SUGGESTED_MIN } from "./activity.js";
import { payHint } from "./assistant/pay-hint.js";
import { localClock } from "./brief.js";
import { REPLY_MIN_SAMPLE, REPLY_WINDOW_DAYS } from "./company-card.js";
import { employerSideEnabledFor, employerSideRunning } from "./flag.js";
import { coarse } from "./reach.js";
import { WAITING_AFTER_DAYS } from "./submission-notices.js";

const HOUR = 3_600_000;
const DAY = 86_400_000;
/** The local hour on Monday the report is made. */
export const REPORT_HOUR = 10;
/** A report missed while the service slept is still made this many hours after Monday 10:00, never later. */
export const REPORT_CATCH_UP_HOURS = 48;
/** The answer rate is shown from this many platform applicants in the last 90 days (D12). */
export const ANSWER_RATE_MIN = 10;
/** Reports are removed after this many days (HIRING_PLAN.md 6.6). */
export const REPORTS_KEEP_DAYS = LINK_OPENS_KEEP_DAYS;
/** At most this many suggestions per report. */
export const MAX_SUGGESTIONS = 3;
/** Answers slower than this median (days) are worth a suggestion. */
export const SLOW_ANSWER_DAYS = WAITING_AFTER_DAYS;

export type Window = { from: Date; to: Date };
export type Totals = Omit<ReportNumbers, "suggestedTo" | "medianAnswerDays">;

const iso = (d: Date) => d.toISOString();
const ts = (d: Date) => sql`${iso(d)}::timestamptz`;
const within = (column: unknown, w: Window) => sql`${column} >= ${ts(w.from)} and ${column} < ${ts(w.to)}`;

/** Local midnight of the Monday of the week `at` falls in. Noon is used as the anchor, so a DST change can't shift it. */
export function localMonday(at: Date, timeZone = config.TIMEZONE): Date {
  const dayStart = startOfLocalDay(at, timeZone);
  const { weekday } = localClock(new Date(dayStart.getTime() + 12 * HOUR), timeZone);
  return startOfLocalDay(new Date(dayStart.getTime() - (weekday - 1) * DAY + 12 * HOUR), timeZone);
}

/**
 * The week a report made at `now` covers: the Monday-to-Sunday week before the latest Monday 10:00 that has passed.
 * `due` is false outside the catch-up window. The week's id is the local date of its Monday.
 */
export function reportWeek(now: Date, timeZone = config.TIMEZONE): { week: string; current: Window; previous: Window; due: boolean } {
  let monday = localMonday(now, timeZone);
  if (now.getTime() < monday.getTime() + REPORT_HOUR * HOUR) monday = localMonday(new Date(monday.getTime() - 12 * HOUR), timeZone);
  const from = localMonday(new Date(monday.getTime() - 3 * DAY), timeZone);
  const before = localMonday(new Date(from.getTime() - 3 * DAY), timeZone);
  const due = now.getTime() - (monday.getTime() + REPORT_HOUR * HOUR) < REPORT_CATCH_UP_HOURS * HOUR;
  return { week: localDay(from, timeZone), current: { from, to: monday }, previous: { from: before, to: from }, due };
}

/** The window of the week whose Monday is `week` (YYYY-MM-DD), and the week before it. */
export function weekWindows(week: string, timeZone = config.TIMEZONE): { current: Window; previous: Window } {
  const from = localMonday(new Date(`${week}T12:00:00Z`), timeZone);
  const to = localMonday(new Date(from.getTime() + 8 * DAY), timeZone);
  const before = localMonday(new Date(from.getTime() - 3 * DAY), timeZone);
  return { current: { from, to }, previous: { from: before, to: from } };
}

type PostingRef = { id: string; vacancyId: string | null };

const zero = (): ReportNumbers => ({
  suggestedTo: null,
  opened: 0,
  applied: 0,
  answered: 0,
  medianAnswerDays: null,
  interviews: 0,
  offers: 0,
  hires: 0,
});

/** Every number of every given posting for one window, in grouped queries (never one query per posting). */
export async function windowNumbers(companyId: string, rows: PostingRef[], w: Window): Promise<Map<string, ReportNumbers>> {
  const postingIds = rows.map((r) => r.id);
  const vacancyIds = rows.flatMap((r) => (r.vacancyId ? [r.vacancyId] : []));
  const out = new Map<string, ReportNumbers>(rows.map((r) => [r.id, zero()]));
  if (!postingIds.length) return out;
  const rules = feedRules();
  const none = Promise.resolve([]);
  const mine = and(eq(submissions.companyId, companyId), inArray(submissions.postingId, postingIds));
  const [applied, answered, suggested, opened, interviews, sent] = await Promise.all([
    db
      .select({
        postingId: sql<string>`${submissions.postingId}`,
        applied: sql<number>`count(*) filter (where ${within(submissions.deliveredAt, w)})::int`,
        hires: sql<number>`count(*) filter (where ${submissions.stage} = 'hired' and ${within(submissions.stageChangedAt, w)})::int`,
      })
      .from(submissions)
      .where(and(mine, sql`${submissions.stage} <> 'withdrawn'`))
      .groupBy(submissions.postingId),
    db
      .select({
        postingId: sql<string>`${submissions.postingId}`,
        n: sql<number>`count(*)::int`,
        median: sql<number | null>`percentile_disc(0.5) within group (order by floor(extract(epoch from
          (${submissions.answeredAt} - ${submissions.deliveredAt})) / 86400))`,
      })
      .from(submissions)
      // Platform applicants only (H6), as on the vacancy page: added people hear from the employer directly.
      .where(
        and(mine, eq(submissions.source, "platform"), sql`${submissions.stage} <> 'withdrawn'`, sql`${within(submissions.answeredAt, w)}`),
      )
      .groupBy(submissions.postingId),
    vacancyIds.length
      ? db
          .select({ vacancyId: matches.vacancyId, n: sql<number>`count(distinct ${matches.userId})::int` })
          .from(matches)
          .innerJoin(vacancies, eq(vacancies.id, matches.vacancyId))
          .where(
            and(
              eq(vacancies.companyId, companyId),
              inArray(matches.vacancyId, vacancyIds),
              sql`${within(matches.createdAt, w)}`,
              rules.eligible,
              rules.shortlist,
            ),
          )
          .groupBy(matches.vacancyId)
      : none,
    vacancyIds.length
      ? db
          .select({ vacancyId: vacancyViews.vacancyId, n: sql<number>`count(*)::int` })
          .from(vacancyViews)
          .where(and(inArray(vacancyViews.vacancyId, vacancyIds), sql`${within(vacancyViews.firstOpenedAt, w)}`))
          .groupBy(vacancyViews.vacancyId)
      : none,
    db
      .select({ postingId: sql<string>`${submissions.postingId}`, n: sql<number>`count(*)::int` })
      .from(interviewInvites)
      .innerJoin(submissions, eq(submissions.id, interviewInvites.submissionId))
      .where(and(mine, eq(interviewInvites.status, "accepted"), sql`${within(interviewInvites.startsAt, w)}`))
      .groupBy(submissions.postingId),
    db
      .select({ postingId: sql<string>`${submissions.postingId}`, n: sql<number>`count(*)::int` })
      .from(offers)
      .innerJoin(submissions, eq(submissions.id, offers.submissionId))
      .where(and(mine, eq(offers.companyId, companyId), sql`${within(offers.createdAt, w)}`))
      .groupBy(submissions.postingId),
  ]);
  for (const p of rows) {
    const n = out.get(p.id)!;
    const a = applied.find((r) => r.postingId === p.id);
    const ans = answered.find((r) => r.postingId === p.id);
    n.applied = a?.applied ?? 0;
    n.hires = a?.hires ?? 0;
    n.answered = ans?.n ?? 0;
    n.medianAnswerDays = n.answered >= ANSWER_DAYS_MIN && ans?.median != null ? Math.max(0, Number(ans.median)) : null;
    n.suggestedTo = coarse((p.vacancyId && suggested.find((s) => s.vacancyId === p.vacancyId)?.n) || 0, SUGGESTED_MIN);
    n.opened = (p.vacancyId && opened.find((o) => o.vacancyId === p.vacancyId)?.n) || 0;
    n.interviews = interviews.find((r) => r.postingId === p.id)?.n ?? 0;
    n.offers = sent.find((r) => r.postingId === p.id)?.n ?? 0;
  }
  return out;
}

/** Sums of the additive numbers (people suggested and the median don't add up across vacancies). */
export function totals(numbers: Iterable<ReportNumbers>): Totals {
  const t: Totals = { opened: 0, applied: 0, answered: 0, interviews: 0, offers: 0, hires: 0 };
  for (const n of numbers) {
    t.opened += n.opened;
    t.applied += n.applied;
    t.answered += n.answered;
    t.interviews += n.interviews;
    t.offers += n.offers;
    t.hires += n.hires;
  }
  return t;
}

/** Every posting of the company that was ever published (drafts have no numbers). */
async function companyPostings(companyId: string) {
  return db
    .select({
      id: postings.id,
      vacancyId: postings.vacancyId,
      status: postings.status,
      closedAt: postings.closedAt,
      content: postings.content,
    })
    .from(postings)
    .where(and(eq(postings.companyId, companyId), sql`${postings.status} <> 'draft'`));
}

/** The company's totals for the last 7 days and the 7 before (the Overview's "this week compared with last week"). */
export async function rollingWeeks(companyId: string, now = new Date()): Promise<{ current: Totals; previous: Totals }> {
  const rows = await companyPostings(companyId);
  const current = { from: new Date(now.getTime() - 7 * DAY), to: now };
  const previous = { from: new Date(now.getTime() - 14 * DAY), to: current.from };
  const [a, b] = await Promise.all([windowNumbers(companyId, rows, current), windowNumbers(companyId, rows, previous)]);
  return { current: totals(a.values()), previous: totals(b.values()) };
}

/**
 * The company's answer rate (share of platform applicants delivered in the 90 days before `at` who heard back, from 10
 * applicants: D12) and reply time (median days to that answer, from 5 answered: the company card's rule, D19).
 */
export async function companyRates(companyId: string, at: Date): Promise<{ answerRate: number | null; replyDays: number | null }> {
  const since = new Date(at.getTime() - REPLY_WINDOW_DAYS * DAY);
  const [row] = await db
    .select({
      all: sql<number>`count(*)::int`,
      answered: sql<number>`count(*) filter (where ${submissions.answeredAt} is not null and ${submissions.answeredAt} < ${ts(at)})::int`,
      median: sql<number | null>`percentile_disc(0.5) within group (order by floor(extract(epoch from
        (${submissions.answeredAt} - ${submissions.deliveredAt})) / 86400)) filter (where ${submissions.answeredAt} is not null and ${submissions.answeredAt} < ${ts(at)})`,
    })
    .from(submissions)
    .where(
      and(
        eq(submissions.companyId, companyId),
        eq(submissions.source, "platform"),
        sql`${submissions.stage} <> 'withdrawn'`,
        gte(submissions.deliveredAt, since),
        lt(submissions.deliveredAt, at),
      ),
    );
  const all = row?.all ?? 0;
  const answered = row?.answered ?? 0;
  return {
    answerRate: all >= ANSWER_RATE_MIN ? answered / all : null,
    replyDays: answered >= REPLY_MIN_SAMPLE && row?.median != null ? Math.max(0, Number(row.median)) : null,
  };
}

type Posted = Awaited<ReturnType<typeof companyPostings>>[number];

/**
 * Up to three suggestions until H10's diagnostics exist: pay below what similar vacancies pay (the pay hint's lower
 * quarter), a live vacancy with no applicants all week, and slow answers (people waiting more than 3 days, or a median
 * answer slower than 3 days).
 */
async function suggestionsFor(
  companyId: string,
  rows: Posted[],
  current: Map<string, ReportNumbers>,
  waitingLong: number,
  at: Date,
): Promise<ReportSuggestion[]> {
  const out: ReportSuggestion[] = [];
  const live = rows.filter((r) => r.status === "published");
  for (const p of live) {
    if (out.length >= MAX_SUGGESTIONS) break;
    const c = p.content;
    const monthly = toMonthlyUzs(c.salaryMax ?? c.salaryMin ?? null, c.salaryCurrency ?? null, c.salaryPeriod ?? null, config.USD_UZS_RATE);
    if (!monthly || !c.title) continue;
    const hint = await payHint({ title: c.title, city: c.city ?? null, companyId }, at);
    if (hint && monthly < hint.p25) out.push({ code: "pay_below_market", postingId: p.id, days: null });
  }
  for (const p of live) {
    if (out.length >= MAX_SUGGESTIONS) break;
    if ((current.get(p.id)?.applied ?? 0) === 0) out.push({ code: "no_applicants", postingId: p.id, days: null });
  }
  const medians = [...current.values()].map((n) => n.medianAnswerDays).filter((d): d is number => d !== null);
  const slowest = medians.length ? Math.max(...medians) : null;
  if (out.length < MAX_SUGGESTIONS && (waitingLong > 0 || (slowest !== null && slowest > SLOW_ANSWER_DAYS))) {
    out.push({ code: "slow_answers", postingId: null, days: slowest });
  }
  return out;
}

/**
 * Builds one company's report for a week (numbers only). Vacancies listed: the ones live at the end of the week, or
 * that had any activity in either week.
 */
export async function buildReport(companyId: string, week: string): Promise<EmployerReportData> {
  const { current, previous } = weekWindows(week);
  const rows = await companyPostings(companyId);
  const [a, b, rates, [waiting]] = await Promise.all([
    windowNumbers(companyId, rows, current),
    windowNumbers(companyId, rows, previous),
    companyRates(companyId, current.to),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(submissions)
      .where(
        and(
          eq(submissions.companyId, companyId),
          inArray(submissions.stage, ["new", "viewed"]),
          lte(submissions.deliveredAt, new Date(current.to.getTime() - WAITING_AFTER_DAYS * DAY)),
        ),
      ),
  ]);
  const active = (n: ReportNumbers) => n.opened + n.applied + n.answered + n.interviews + n.offers + n.hires + (n.suggestedTo ?? 0) > 0;
  const listed = rows.filter((p) => {
    const closedBefore = p.status === "closed" && p.closedAt && p.closedAt < current.from;
    return (!closedBefore && p.status !== "rejected" && p.status !== "pending_review") || active(a.get(p.id)!) || active(b.get(p.id)!);
  });
  return {
    version: 1,
    from: iso(current.from),
    to: iso(current.to),
    vacancies: listed.map((p) => ({ postingId: p.id, current: a.get(p.id)!, previous: b.get(p.id)! })),
    company: rates,
    suggestions: await suggestionsFor(companyId, listed, a, waiting?.n ?? 0, current.to),
  };
}

/** Companies due a report: not suspended, with a live vacancy now or one closed in the 7 days before `now`. */
async function dueCompanies(now: Date) {
  const recent = new Date(now.getTime() - 7 * DAY);
  return db
    .select({ id: companies.id, name: companies.name })
    .from(companies)
    .where(
      and(
        isNull(companies.suspendedAt),
        sql`exists (select 1 from ${postings} p where p.company_id = ${companies.id} and (p.status = 'published' or (p.status = 'closed' and p.closed_at >= ${ts(recent)})))`,
      ),
    );
}

/**
 * The `employer-weekly-reports` job. Makes each due company's report for the week that just ended and tells its owners
 * and recruiters (in the app; in Telegram unless their setting is `off`). Returns how many reports were made.
 */
export async function sendWeeklyReports(now = new Date()): Promise<number> {
  if (!employerSideRunning()) return 0;
  const { week, due } = reportWeek(now);
  if (!due) return 0;
  let made = 0;
  for (const company of await dueCompanies(now)) {
    try {
      if (await reportCompany(company, week)) made++;
    } catch (err) {
      logger.warn({ err: err instanceof Error ? err.message : err, companyId: company.id }, "Weekly report failed");
    }
  }
  return made;
}

/**
 * Makes one company's report for a week and tells its owners and recruiters (Telegram unless their setting is off).
 * The insert claims the week: a second run (or a second worker) finds the row, tells nobody and returns false.
 */
export async function reportCompany(company: { id: string; name: string }, week: string): Promise<boolean> {
  const data = await buildReport(company.id, week);
  const [row] = await db
    .insert(employerReports)
    .values({ companyId: company.id, week, data })
    .onConflictDoNothing()
    .returning({ id: employerReports.id });
  if (!row) return false;
  const sum = totals(data.vacancies.map((v) => v.current));
  const members = await db
    .select({ userId: companyMembers.userId })
    .from(companyMembers)
    .where(and(eq(companyMembers.companyId, company.id), inArray(companyMembers.role, [...DECIDING_ROLES])));
  for (const { userId } of members) {
    if (!(await employerSideEnabledFor(userId))) continue;
    await notify(userId, {
      kind: "employer_weekly_report",
      companyId: company.id,
      companyName: company.name,
      week,
      applied: sum.applied,
      answered: sum.answered,
      interviews: sum.interviews,
      hires: sum.hires,
      answerRate: data.company.answerRate,
    });
  }
  return true;
}

/** The company's reports, newest first (weeks and when they were made). */
export async function listReports(companyId: string, limit = 26) {
  return db
    .select({ week: employerReports.week, createdAt: employerReports.createdAt })
    .from(employerReports)
    .where(eq(employerReports.companyId, companyId))
    .orderBy(desc(employerReports.week))
    .limit(limit);
}

/** One report by its week (or the latest), with the vacancies' current titles; null when there is none. */
export async function readReport(companyId: string, week: string | "latest") {
  const [row] = await db
    .select()
    .from(employerReports)
    .where(and(eq(employerReports.companyId, companyId), week === "latest" ? undefined : eq(employerReports.week, week)))
    .orderBy(desc(employerReports.week))
    .limit(1);
  if (!row) return null;
  const ids = row.data.vacancies.map((v) => v.postingId);
  const titles = ids.length
    ? await db
        .select({ id: postings.id, title: sql<string | null>`${postings.content}->>'title'` })
        .from(postings)
        .where(and(eq(postings.companyId, companyId), inArray(postings.id, ids)))
    : [];
  const titleOf = (id: string | null) => (id ? (titles.find((t) => t.id === id)?.title ?? null) : null);
  return {
    week: row.week,
    createdAt: row.createdAt.toISOString(),
    from: row.data.from,
    to: row.data.to,
    company: row.data.company,
    vacancies: row.data.vacancies.map((v) => ({ ...v, title: titleOf(v.postingId) })),
    totals: { current: totals(row.data.vacancies.map((v) => v.current)), previous: totals(row.data.vacancies.map((v) => v.previous)) },
    suggestions: row.data.suggestions.map((s) => ({ ...s, title: titleOf(s.postingId) })),
  };
}

/** Daily: reports older than 400 days. Returns how many were removed. */
export async function purgeReports(now = new Date()): Promise<number> {
  const rows = await db
    .delete(employerReports)
    .where(lt(employerReports.week, localDay(new Date(now.getTime() - REPORTS_KEEP_DAYS * DAY))))
    .returning({ id: employerReports.id });
  return rows.length;
}
