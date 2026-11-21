/**
 * Employer health (HIRING_PLAN.md H13): how a company treats the people who apply, in numbers, for the admin's
 * company directory. Counts and shares only; never who applied or what a CV says.
 *
 * Each value is a correlated subquery on `"companies"."id"`, so the directory can sort by it. Windows end now.
 */
import { sql } from "drizzle-orm";
import { z } from "zod";
import { nonNeg } from "./window.js";

/** The window of the health numbers, in days. */
export const HEALTH_DAYS = 30;
/** An application unanswered for longer than this is "waiting" (the 7-day promise, D19). */
export const WAIT_DAYS = 7;
/** Fewer applications than this give no answer rate: the number would not mean much. */
export const MIN_RATE_SAMPLE = 5;

const CO = sql.raw(`"companies"."id"`);
const SINCE = sql.raw(`now() - interval '${HEALTH_DAYS} days'`);
const DUE = sql.raw(`now() - interval '${WAIT_DAYS} days'`);

/** The company's platform applications in the window, without those withdrawn before any answer. */
const platformSubs = sql`from submissions s where s.company_id = ${CO} and s.source = 'platform'
  and s.delivered_at > ${SINCE} and not (s.answered_at is null and s.stage = 'withdrawn')`;

/**
 * Of the window's applications that were answered or have waited 7 days, the share answered. Fresh unanswered ones
 * don't count against the company yet. Null below MIN_RATE_SAMPLE.
 */
export const answerRateSql = sql<number | null>`(select case
  when count(*) filter (where s.answered_at is not null or s.delivered_at <= ${DUE}) >= ${MIN_RATE_SAMPLE}
  then (count(*) filter (where s.answered_at is not null))::float8
    / count(*) filter (where s.answered_at is not null or s.delivered_at <= ${DUE}) end ${platformSubs})`.mapWith((v: unknown) =>
  v === null ? null : Number(v),
);

export const medianDaysSql = sql<number | null>`(select percentile_disc(0.5) within group (order by
  floor(extract(epoch from (s.answered_at - s.delivered_at)) / 86400)) ${platformSubs} and s.answered_at is not null)`.mapWith(
  (v: unknown) => (v === null ? null : Math.max(0, Number(v))),
);

/** People who applied on the platform more than 7 days ago and have heard nothing (any time, not only the window). */
export const waitingSql = sql<number>`(select count(*)::int from submissions s where s.company_id = ${CO}
  and s.source = 'platform' and s.answered_at is null and s.stage in ('new', 'viewed') and s.delivered_at <= ${DUE})`.mapWith(Number);

const eventCount = (types: string[]) =>
  sql<number>`(select count(*)::int from events e where e.type in (${sql.join(
    types.map((t) => sql`${t}`),
    sql`, `,
  )}) and e.data->>'companyId' = ${CO}::text and e.created_at > ${SINCE})`.mapWith(Number);

export const downloadsSql = eventCount(["employer.cv_downloaded", "employer.original_downloaded"]);
export const exportsSql = eventCount(["employer.applicants_exported"]);

export const addedSql = sql<number>`(select count(*)::int from submissions s where s.company_id = ${CO}
  and s.source = 'added' and s.delivered_at > ${SINCE})`.mapWith(Number);

/** Candidates' reports about the company's vacancies, in the window. */
export const reportsSql = sql<number>`(select count(*)::int from vacancy_reports r
  where r.created_at > ${SINCE} and r.vacancy_id in (select p.vacancy_id from postings p where p.company_id = ${CO}
  and p.vacancy_id is not null))`.mapWith(Number);

/** What the company's AI calls were charged in the last 30 UTC days (the budget's own record), in USD. */
export const aiUsdSql = sql<number>`(select coalesce(sum(b.charged_micros), 0)::float8 / 1000000 from ai_budget_days b
  where b.scope = 'company:' || ${CO}::text
  and b.day >= to_char((now() at time zone 'UTC') - interval '${sql.raw(String(HEALTH_DAYS - 1))} days', 'YYYY-MM-DD'))`.mapWith(Number);

/** The last time any member used the app or did something for the company. */
export const lastActiveSql = sql<string | null>`(select greatest(
  (select max(se.last_used_at) from sessions se join company_members m on m.user_id = se.user_id where m.company_id = ${CO}),
  (select max(e.created_at) from events e where e.actor = 'employer' and e.data->>'companyId' = ${CO}::text)
))`.mapWith((v: unknown) => (v === null ? null : new Date(v as string).toISOString()));

export const healthColumns = {
  answerRate: answerRateSql,
  medianDays: medianDaysSql,
  waiting: waitingSql,
  downloads: downloadsSql,
  exports: exportsSql,
  added: addedSql,
  reports: reportsSql,
  aiUsd: aiUsdSql,
  lastActiveAt: lastActiveSql,
};

export const HealthOut = z.object({
  // Share 0–1 of applications answered (see answerRateSql); null with fewer than 5.
  answerRate: z.number().min(0).max(1).nullable(),
  medianDaysToAnswer: nonNeg.nullable(),
  waitingOver7d: nonNeg,
  cvDownloads30d: nonNeg,
  exports30d: nonNeg,
  added30d: nonNeg,
  reports30d: nonNeg,
  aiUsd30d: nonNeg,
  lastActiveAt: z.string().nullable(),
});
export type Health = z.infer<typeof HealthOut>;

export function healthOut(r: {
  answerRate: number | null;
  medianDays: number | null;
  waiting: number;
  downloads: number;
  exports: number;
  added: number;
  reports: number;
  aiUsd: number;
  lastActiveAt: string | null;
}): Health {
  return {
    answerRate: r.answerRate,
    medianDaysToAnswer: r.medianDays,
    waitingOver7d: r.waiting,
    cvDownloads30d: r.downloads,
    exports30d: r.exports,
    added30d: r.added,
    reports30d: r.reports,
    aiUsd30d: Math.round(r.aiUsd * 10_000) / 10_000,
    lastActiveAt: r.lastActiveAt,
  };
}

/** Directory orders by a health column (HIRING_PLAN.md H13). Worst first; unknown values last. */
export const HEALTH_SORTS = ["answerRate", "waiting", "downloads", "reports", "aiUsd", "lastActive"] as const;
export type HealthSort = (typeof HEALTH_SORTS)[number];

export function healthOrder(sort: HealthSort) {
  switch (sort) {
    case "answerRate":
      return sql`${answerRateSql} asc nulls last`;
    case "waiting":
      return sql`${waitingSql} desc`;
    case "downloads":
      return sql`(${downloadsSql} + ${exportsSql}) desc`;
    case "reports":
      return sql`${reportsSql} desc`;
    case "aiUsd":
      return sql`${aiUsdSql} desc`;
    case "lastActive":
      return sql`${lastActiveSql} desc nulls last`;
  }
}
