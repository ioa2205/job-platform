import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { sqlClient as sql } from "../../db/client.js";
import { DaysSchema, nonNeg, reportWindow, type ReportDays } from "./window.js";

const NameCount = z.object({ name: z.string(), count: nonNeg });

const MarketplaceReport = z.object({
  window: z.object({
    days: z.number().int(),
    timezone: z.string(),
    from: z.string(),
    to: z.string(),
  }),
  vacancies: z.object({
    newDaily: z.array(
      z.object({
        date: z.string(),
        hh: nonNeg,
        telegram: nonNeg,
        manual: nonNeg,
        total: nonNeg,
      }),
    ),
    activeByMarket: z.array(NameCount),
    activeByStatus: z.array(NameCount),
    topCities: z.array(NameCount),
    workFormats: z.array(NameCount),
    schedules: z.array(NameCount),
    salaryDisclosedPct: nonNeg.nullable(),
    currencies: z.array(NameCount),
    languages: z.array(NameCount),
    extractedBy: z.array(NameCount),
    scamFlagged: nonNeg,
    expiredInPeriod: nonNeg,
    merged: nonNeg,
  }),
  pipeline: z.object({
    statuses: z.array(NameCount),
    reasons: z.array(NameCount),
  }),
  matches: z.object({
    total: nonNeg,
    levels: z.array(NameCount),
    decisions: z.array(NameCount),
    skipReasons: z.array(NameCount),
    alertsSent: nonNeg,
  }),
  applications: z.object({
    total: nonNeg,
    byChannel: z.array(z.object({ channel: z.string(), status: z.string(), count: nonNeg })),
    origin: z.array(NameCount),
    failed: nonNeg,
    unconfirmed: nonNeg,
    medianHoursToSubmit: nonNeg.nullable(),
    outcomes: z.array(NameCount),
  }),
  interviews: z.object({
    total: nonNeg,
    statuses: z.array(NameCount),
    outcomes: z.array(NameCount),
    formats: z.array(NameCount),
  }),
  offers: nonNeg,
});

export async function buildMarketplaceReport(days: ReportDays, now = new Date()) {
  const w = await reportWindow(days, now);

  const [
    vacancyDailyRows,
    activeMarketRows,
    activeStatusRows,
    cityRows,
    formatRows,
    scheduleRows,
    salaryRows,
    currencyRows,
    languageRows,
    extractedByRows,
    vacancyPeriodCounts,
    pipelineStatusRows,
    pipelineReasonRows,
    matchLevelRows,
    matchDecisionRows,
    matchSkipRows,
    matchSummaryRows,
    appChannelRows,
    appOriginRows,
    appMetricRows,
    appOutcomeRows,
    interviewStatusRows,
    interviewOutcomeRows,
    interviewFormatRows,
    offerRows,
  ] = await Promise.all([
    sql<{ date: string; kind: string; count: number }[]>`with vac_source as (
      select
        v.id,
        (v.created_at at time zone ${w.timezone})::date::text as date,
        case
          when bool_or(s.kind = 'hh') then 'hh'
          when bool_or(s.kind = 'telegram_channel') then 'telegram'
          else 'manual'
        end as kind
      from vacancies v
      left join vacancy_listings vl on vl.vacancy_id = v.id
      left join listings l on l.id = vl.listing_id
      left join sources s on s.id = l.source_id
      where v.created_at >= ${w.from}::timestamptz
        and v.created_at < ${w.to}::timestamptz
      group by v.id, (v.created_at at time zone ${w.timezone})::date
    )
    select date, kind, count(*)::int as count
    from vac_source
    group by 1, 2
    order by 1, 2`,

    sql<
      { name: string; count: number }[]
    >`select market as name, count(*)::int as count from vacancies where status = 'active' group by 1 order by count desc, name asc`,

    sql<
      { name: string; count: number }[]
    >`select status as name, count(*)::int as count from vacancies group by 1 order by count desc, name asc`,

    sql<
      { name: string; count: number }[]
    >`select coalesce(nullif(trim(city), ''), 'unknown') as name, count(*)::int as count from vacancies where status = 'active' group by 1 order by count desc, name asc limit 10`,

    sql<
      { name: string; count: number }[]
    >`select coalesce(work_format, 'unspecified') as name, count(*)::int as count from vacancies where status = 'active' group by 1 order by count desc, name asc`,

    sql<
      { name: string; count: number }[]
    >`select coalesce(schedule, 'unspecified') as name, count(*)::int as count from vacancies where status = 'active' group by 1 order by count desc, name asc`,

    sql<{ total: number; disclosed: number; scamFlagged: number }[]>`select
      count(*)::int as total,
      count(*) filter (where salary_min is not null or salary_max is not null)::int as disclosed,
      count(*) filter (where scam_score > 0 or jsonb_array_length(flags) > 0)::int as "scamFlagged"
    from vacancies
    where status = 'active'`,

    sql<
      { name: string; count: number }[]
    >`select salary_currency as name, count(*)::int as count from vacancies where status = 'active' and salary_currency is not null group by 1 order by count desc, name asc`,

    sql<
      { name: string; count: number }[]
    >`select coalesce(post_language, 'unknown') as name, count(*)::int as count from vacancies where status = 'active' group by 1 order by count desc, name asc`,

    sql<
      { name: string; count: number }[]
    >`select coalesce(extracted_by, 'unknown') as name, count(*)::int as count from vacancies where status = 'active' group by 1 order by count desc, name asc limit 15`,

    sql<{ expiredInPeriod: number; merged: number }[]>`select
      (select count(*)::int from vacancies where status in ('expired', 'removed') and last_checked_at >= ${w.from}::timestamptz and last_checked_at < ${w.to}::timestamptz) as "expiredInPeriod",
      (select count(*)::int from vacancy_listings vl where vl.created_at >= ${w.from}::timestamptz and vl.created_at < ${w.to}::timestamptz and exists (select 1 from vacancy_listings vl2 where vl2.vacancy_id = vl.vacancy_id and vl2.created_at < vl.created_at)) as merged`,

    sql<
      { name: string; count: number }[]
    >`select status as name, count(*)::int as count from listings where collected_at >= ${w.from}::timestamptz and collected_at < ${w.to}::timestamptz group by 1 order by count desc, name asc`,

    sql<
      { name: string; count: number }[]
    >`select processing_reason as name, count(*)::int as count from listings where collected_at >= ${w.from}::timestamptz and collected_at < ${w.to}::timestamptz and processing_reason is not null group by 1 order by count desc, name asc limit 20`,

    sql<
      { name: string; count: number }[]
    >`select m.level as name, count(*)::int as count from matches m join users u on u.id = m.user_id where u.role = 'candidate' and m.created_at >= ${w.from}::timestamptz and m.created_at < ${w.to}::timestamptz group by 1 order by count desc, name asc`,

    sql<
      { name: string; count: number }[]
    >`select m.decision as name, count(*)::int as count from matches m join users u on u.id = m.user_id where u.role = 'candidate' and m.created_at >= ${w.from}::timestamptz and m.created_at < ${w.to}::timestamptz group by 1 order by count desc, name asc`,

    sql<
      { name: string; count: number }[]
    >`select m.skip_reason as name, count(*)::int as count from matches m join users u on u.id = m.user_id where u.role = 'candidate' and m.decision = 'skip' and m.skip_reason is not null and m.created_at >= ${w.from}::timestamptz and m.created_at < ${w.to}::timestamptz group by 1 order by count desc, name asc limit 20`,

    sql<{ total: number; alertsSent: number }[]>`select
      (select count(*)::int from matches m join users u on u.id = m.user_id where u.role = 'candidate' and m.created_at >= ${w.from}::timestamptz and m.created_at < ${w.to}::timestamptz) as total,
      (select count(*)::int from matches m join users u on u.id = m.user_id where u.role = 'candidate' and m.notified_at >= ${w.from}::timestamptz and m.notified_at < ${w.to}::timestamptz) as "alertsSent"`,

    sql<{ channel: string; status: string; count: number }[]>`select
      a.channel,
      a.status,
      count(*)::int as count
    from applications a
    join users u on u.id = a.user_id
    where u.role = 'candidate'
      and a.created_at >= ${w.from}::timestamptz
      and a.created_at < ${w.to}::timestamptz
    group by 1, 2
    order by count desc, channel asc, status asc`,

    sql<
      { name: string; count: number }[]
    >`select a.origin as name, count(*)::int as count from applications a join users u on u.id = a.user_id where u.role = 'candidate' and a.created_at >= ${w.from}::timestamptz and a.created_at < ${w.to}::timestamptz group by 1 order by count desc, name asc`,

    sql<{ total: number; failed: number; unconfirmed: number; medianHoursToSubmit: number | null }[]>`select
      (select count(*)::int from applications a join users u on u.id = a.user_id where u.role = 'candidate' and a.created_at >= ${w.from}::timestamptz and a.created_at < ${w.to}::timestamptz) as total,
      (select count(*)::int from applications a join users u on u.id = a.user_id where u.role = 'candidate' and a.status = 'failed' and a.created_at >= ${w.from}::timestamptz and a.created_at < ${w.to}::timestamptz) as failed,
      (select count(*)::int from applications a join users u on u.id = a.user_id where u.role = 'candidate' and a.status = 'submission_unconfirmed' and a.created_at >= ${w.from}::timestamptz and a.created_at < ${w.to}::timestamptz) as unconfirmed,
      (select round((percentile_cont(0.5) within group (order by extract(epoch from (a.submitted_at - a.created_at)) / 3600.0) filter (where a.submitted_at is not null and a.submitted_at >= a.created_at))::numeric, 1)::float8
        from applications a join users u on u.id = a.user_id
        where u.role = 'candidate' and a.submitted_at >= ${w.from}::timestamptz and a.submitted_at < ${w.to}::timestamptz) as "medianHoursToSubmit"`,

    sql<{ name: string; count: number }[]>`select
      a.status as name,
      count(*)::int as count
    from applications a
    join users u on u.id = a.user_id
    where u.role = 'candidate'
      and a.status in ('viewed', 'responded', 'interview', 'offer', 'rejected', 'no_response', 'withdrawn')
      and a.status_changed_at >= ${w.from}::timestamptz
      and a.status_changed_at < ${w.to}::timestamptz
    group by 1
    order by count desc, name asc`,

    sql<
      { name: string; count: number }[]
    >`select i.status as name, count(*)::int as count from interviews i join users u on u.id = i.user_id where u.role = 'candidate' and i.created_at >= ${w.from}::timestamptz and i.created_at < ${w.to}::timestamptz group by 1 order by count desc, name asc`,

    sql<
      { name: string; count: number }[]
    >`select coalesce(i.outcome, 'pending') as name, count(*)::int as count from interviews i join users u on u.id = i.user_id where u.role = 'candidate' and i.created_at >= ${w.from}::timestamptz and i.created_at < ${w.to}::timestamptz group by 1 order by count desc, name asc`,

    sql<
      { name: string; count: number }[]
    >`select i.format as name, count(*)::int as count from interviews i join users u on u.id = i.user_id where u.role = 'candidate' and i.created_at >= ${w.from}::timestamptz and i.created_at < ${w.to}::timestamptz group by 1 order by count desc, name asc`,

    sql<{ count: number }[]>`select (
      (select count(*)::int from applications a join users u on u.id = a.user_id where u.role = 'candidate' and (a.status = 'offer' or a.offer is not null) and a.status_changed_at >= ${w.from}::timestamptz and a.status_changed_at < ${w.to}::timestamptz)
      +
      (select count(*)::int from interviews i join users u on u.id = i.user_id where u.role = 'candidate' and i.outcome = 'offer' and i.updated_at >= ${w.from}::timestamptz and i.updated_at < ${w.to}::timestamptz)
    ) as count`,
  ]);

  const dailyMap = new Map(w.dates.map((date) => [date, { date, hh: 0, telegram: 0, manual: 0, total: 0 }]));
  for (const row of vacancyDailyRows) {
    const entry = dailyMap.get(row.date);
    if (!entry) continue;
    if (row.kind === "hh") entry.hh += row.count;
    else if (row.kind === "telegram") entry.telegram += row.count;
    else entry.manual += row.count;
    entry.total += row.count;
  }

  const s = salaryRows[0] ?? { total: 0, disclosed: 0, scamFlagged: 0 };
  const vp = vacancyPeriodCounts[0] ?? { expiredInPeriod: 0, merged: 0 };
  const ms = matchSummaryRows[0] ?? { total: 0, alertsSent: 0 };
  const am = appMetricRows[0] ?? { total: 0, failed: 0, unconfirmed: 0, medianHoursToSubmit: null };

  return {
    window: { days, timezone: w.timezone, from: w.from, to: w.to },
    vacancies: {
      newDaily: [...dailyMap.values()],
      activeByMarket: activeMarketRows,
      activeByStatus: activeStatusRows,
      topCities: cityRows,
      workFormats: formatRows,
      schedules: scheduleRows,
      salaryDisclosedPct: s.total > 0 ? Math.round((s.disclosed / s.total) * 1000) / 10 : null,
      currencies: currencyRows,
      languages: languageRows,
      extractedBy: extractedByRows,
      scamFlagged: s.scamFlagged,
      expiredInPeriod: vp.expiredInPeriod,
      merged: vp.merged,
    },
    pipeline: {
      statuses: pipelineStatusRows,
      reasons: pipelineReasonRows,
    },
    matches: {
      total: ms.total,
      levels: matchLevelRows,
      decisions: matchDecisionRows,
      skipReasons: matchSkipRows,
      alertsSent: ms.alertsSent,
    },
    applications: {
      total: am.total,
      byChannel: appChannelRows,
      origin: appOriginRows,
      failed: am.failed,
      unconfirmed: am.unconfirmed,
      medianHoursToSubmit: am.medianHoursToSubmit,
      outcomes: appOutcomeRows,
    },
    interviews: {
      total: interviewStatusRows.reduce((acc, r) => acc + r.count, 0),
      statuses: interviewStatusRows,
      outcomes: interviewOutcomeRows,
      formats: interviewFormatRows,
    },
    offers: offerRows[0]?.count ?? 0,
  };
}

/** Registered under the parent admin plugin, inheriting requireAdmin. */
export const marketplaceRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    "/marketplace",
    {
      schema: {
        tags: ["admin"],
        description: "Vacancies, ingestion pipeline, matches, applications, interviews and offer breakdowns.",
        querystring: z.object({ days: DaysSchema }),
        response: { 200: MarketplaceReport },
      },
    },
    async (request) => buildMarketplaceReport(request.query.days),
  );
};
