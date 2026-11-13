import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { sqlClient as sql } from "../../db/client.js";
import { describeDevice } from "../auth/service.js";
import { DaysSchema, nonNeg, reportWindow, type ReportDays } from "./window.js";

const NameCount = z.object({ name: z.string(), count: nonNeg });

const GrowthReport = z.object({
  window: z.object({
    days: z.number().int(),
    timezone: z.string(),
    from: z.string(),
    to: z.string(),
  }),
  collectionStartedAt: z.string().nullable(),
  funnel: z.array(z.object({ step: z.string(), count: nonNeg })),
  signupMethods: z.array(NameCount),
  loginMethods: z.array(NameCount),
  activeSeries: z.array(
    z.object({
      date: z.string(),
      dau: nonNeg,
      wau: nonNeg,
      mau: nonNeg,
    }),
  ),
  stickiness: nonNeg.nullable(),
  retention: z.array(
    z.object({
      cohortWeek: z.string(),
      size: nonNeg,
      weeks: z.array(nonNeg),
    }),
  ),
  locales: z.array(NameCount),
  readiness: z.object({
    total: nonNeg,
    onboarded: nonNeg,
    discoveryReady: nonNeg,
    paused: nonNeg,
  }),
  devices: z.object({
    sessions: nonNeg,
    os: z.array(NameCount),
    browser: z.array(NameCount),
    methods: z.array(NameCount),
    miniAppShare: nonNeg.nullable(),
  }),
  heatmap: z.array(z.array(nonNeg)),
  entryPages: z.array(NameCount),
  visit: z.object({
    sessions: nonNeg,
    bounceRate: nonNeg.nullable(),
    pagesPerVisit: nonNeg.nullable(),
    medianDurationSec: nonNeg.nullable(),
    signedInShare: nonNeg.nullable(),
  }),
  featureEvents: z.array(NameCount),
});

function sortCounts(map: Map<string, number>): Array<{ name: string; count: number }> {
  return [...map.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

function splitDeviceLabel(label: string | null): { browser: string; os: string } {
  if (!label) return { browser: "unknown", os: "unknown" };
  const idx = label.indexOf(" on ");
  if (idx !== -1) {
    return { browser: label.slice(0, idx), os: label.slice(idx + 4) };
  }
  if (["Android", "iOS", "Windows", "macOS", "Linux"].includes(label)) {
    return { browser: "unknown", os: label };
  }
  return { browser: label, os: "unknown" };
}

export async function buildGrowthReport(days: ReportDays, now = new Date()) {
  const w = await reportWindow(days, now);

  const [
    metaRows,
    funnelRows,
    signupRows,
    loginRows,
    activeRows,
    localeRows,
    readinessRows,
    sessionRows,
    heatmapRows,
    entryPageRows,
    visitRows,
    featureRows,
    retentionRaw,
  ] = await Promise.all([
    sql<{ startedAt: string; startDate: string }[]>`select
      created_at as "startedAt",
      (created_at at time zone ${w.timezone})::date::text as "startDate"
    from analytics_meta
    where key = 'traffic'`,

    sql<
      {
        registered: number;
        uploadedCv: number;
        confirmedFacts: number;
        setPreferences: number;
        onboardingDone: number;
        firstDecision: number;
        applicationStarted: number;
        applicationSubmitted: number;
        interview: number;
        offer: number;
      }[]
    >`with cohort as (
      select id, onboarding_step
      from users
      where role = 'candidate'
        and created_at >= ${w.from}::timestamptz
        and created_at < ${w.to}::timestamptz
    )
    select
      count(*)::int as registered,
      count(*) filter (where exists (select 1 from documents d where d.user_id = cohort.id))::int as "uploadedCv",
      count(*) filter (where exists (select 1 from facts f where f.user_id = cohort.id and f.status = 'confirmed'))::int as "confirmedFacts",
      count(*) filter (where exists (select 1 from preferences p where p.user_id = cohort.id))::int as "setPreferences",
      count(*) filter (where onboarding_step = 'done')::int as "onboardingDone",
      count(*) filter (where exists (select 1 from matches m where m.user_id = cohort.id and m.decision <> 'none'))::int as "firstDecision",
      count(*) filter (where exists (select 1 from applications a where a.user_id = cohort.id))::int as "applicationStarted",
      count(*) filter (where exists (
        select 1 from applications a
        where a.user_id = cohort.id
          and (a.submitted_at is not null or a.status in ('submitted','viewed','responded','interview','offer','rejected','no_response'))
      ))::int as "applicationSubmitted",
      count(*) filter (where exists (select 1 from interviews i where i.user_id = cohort.id))::int as interview,
      count(*) filter (where
        exists (select 1 from applications a where a.user_id = cohort.id and (a.status = 'offer' or a.offer is not null))
        or exists (select 1 from interviews i where i.user_id = cohort.id and i.outcome = 'offer')
      )::int as offer
    from cohort`,

    sql<{ name: string; count: number }[]>`select
      coalesce(nullif(data->>'method', ''), 'unknown') as name,
      count(*)::int as count
    from events
    where type = 'account.created'
      and created_at >= ${w.from}::timestamptz
      and created_at < ${w.to}::timestamptz
    group by 1
    order by count desc, name asc`,

    sql<{ name: string; count: number }[]>`select
      coalesce(nullif(data->>'method', ''), 'unknown') as name,
      count(*)::int as count
    from events
    where type = 'auth.login'
      and created_at >= ${w.from}::timestamptz
      and created_at < ${w.to}::timestamptz
    group by 1
    order by count desc, name asc`,

    sql<{ date: string; dau: number; wau: number; mau: number }[]>`with active_users as (
      select (p.created_at at time zone ${w.timezone})::date as day, p.user_id
      from page_views p
      join users u on u.id = p.user_id
      where u.role = 'candidate'
        and p.user_id is not null
        and p.created_at >= (${w.from}::timestamptz - interval '29 days')
        and p.created_at < ${w.to}::timestamptz
      union
      select (e.created_at at time zone ${w.timezone})::date as day, e.user_id
      from events e
      join users u on u.id = e.user_id
      where u.role = 'candidate'
        and e.user_id is not null
        and e.type in ('auth.login', 'account.created')
        and e.created_at >= (${w.from}::timestamptz - interval '29 days')
        and e.created_at < ${w.to}::timestamptz
    ), dates as (
      select generate_series(${w.fromDate}::date, ${w.todayDate}::date, interval '1 day')::date as day
    )
    select
      d.day::text as date,
      (select count(distinct a.user_id)::int from active_users a where a.day = d.day) as dau,
      (select count(distinct a.user_id)::int from active_users a where a.day between d.day - 6 and d.day) as wau,
      (select count(distinct a.user_id)::int from active_users a where a.day between d.day - 29 and d.day) as mau
    from dates d
    order by d.day`,

    sql<{ name: string; count: number }[]>`select
      locale as name,
      count(*)::int as count
    from users
    where role = 'candidate'
    group by 1
    order by count desc, name asc`,

    sql<{ total: number; onboarded: number; discoveryReady: number; paused: number }[]>`select
      count(*)::int as total,
      count(*) filter (where onboarding_step = 'done')::int as onboarded,
      count(*) filter (where discovery_ready)::int as "discoveryReady",
      count(*) filter (where paused)::int as paused
    from users
    where role = 'candidate'`,

    sql<{ method: string; userAgent: string | null }[]>`select
      s.method,
      s.user_agent as "userAgent"
    from sessions s
    join users u on u.id = s.user_id
    where u.role = 'candidate'
      and s.last_used_at >= ${w.from}::timestamptz
      and s.created_at < ${w.to}::timestamptz`,

    sql<{ dow: number; hour: number; count: number }[]>`select
      (extract(isodow from (p.created_at at time zone ${w.timezone}))::int - 1) as dow,
      extract(hour from (p.created_at at time zone ${w.timezone}))::int as hour,
      count(*)::int as count
    from page_views p
    left join users u on u.id = p.user_id
    where p.created_at >= ${w.from}::timestamptz
      and p.created_at < ${w.to}::timestamptz
      and (u.role is null or u.role = 'candidate')
    group by 1, 2`,

    sql<{ name: string; count: number }[]>`with first_pages as (
      select distinct on (p.session_id)
        p.page
      from page_views p
      left join users u on u.id = p.user_id
      where p.created_at >= ${w.from}::timestamptz
        and p.created_at < ${w.to}::timestamptz
        and (u.role is null or u.role = 'candidate')
      order by p.session_id, p.created_at asc
    )
    select page as name, count(*)::int as count
    from first_pages
    group by 1
    order by count desc, name asc`,

    sql<
      {
        sessions: number;
        bounces: number;
        pagesPerVisit: number | null;
        medianDurationSec: number | null;
        signedInSessions: number;
      }[]
    >`with sess as (
      select
        p.session_id,
        count(*)::int as views,
        extract(epoch from (max(p.created_at) - min(p.created_at)))::float8 as dur_sec,
        bool_or(p.user_id is not null) as signed_in
      from page_views p
      left join users u on u.id = p.user_id
      where p.created_at >= ${w.from}::timestamptz
        and p.created_at < ${w.to}::timestamptz
        and (u.role is null or u.role = 'candidate')
      group by p.session_id
    )
    select
      count(*)::int as sessions,
      count(*) filter (where views = 1)::int as bounces,
      round(avg(views)::numeric, 2)::float8 as "pagesPerVisit",
      round((percentile_cont(0.5) within group (order by dur_sec) filter (where dur_sec is not null))::numeric, 1)::float8 as "medianDurationSec",
      count(*) filter (where signed_in)::int as "signedInSessions"
    from sess`,

    sql<{ name: string; count: number }[]>`select
      e.type as name,
      count(*)::int as count
    from events e
    join users u on u.id = e.user_id
    where u.role = 'candidate'
      and e.created_at >= ${w.from}::timestamptz
      and e.created_at < ${w.to}::timestamptz
      and (e.type like 'candidate.%' or e.type like 'discovery.%' or e.type like 'plan.%')
    group by 1
    order by count desc, name asc
    limit 20`,

    sql<{ cohortWeek: string; size: number; weekOffset: number; active: number }[]>`with bounds as (
      select
        date_trunc(
          'week',
          coalesce(
            (select (created_at at time zone ${w.timezone})::date from analytics_meta where key = 'traffic'),
            ${w.todayDate}::date
          )
        )::date as tracking_week,
        date_trunc('week', ${w.todayDate}::date)::date as current_week
    ), cohorts as (
      select
        u.id as user_id,
        date_trunc('week', (u.created_at at time zone ${w.timezone})::date)::date as cohort_week
      from users u, bounds b
      where u.role = 'candidate'
        and u.created_at < ${w.to}::timestamptz
        and date_trunc('week', (u.created_at at time zone ${w.timezone})::date)::date >= greatest(b.tracking_week, b.current_week - interval '11 weeks')
        and date_trunc('week', (u.created_at at time zone ${w.timezone})::date)::date <= b.current_week
    ), cohort_sizes as (
      select cohort_week, count(*)::int as size
      from cohorts
      group by cohort_week
    ), activity as (
      select distinct
        p.user_id,
        date_trunc('week', (p.created_at at time zone ${w.timezone})::date)::date as active_week
      from page_views p, bounds b
      where p.user_id is not null
        and p.created_at >= (b.tracking_week::timestamp at time zone ${w.timezone})
        and p.created_at < ${w.to}::timestamptz
      union
      select distinct
        e.user_id,
        date_trunc('week', (e.created_at at time zone ${w.timezone})::date)::date as active_week
      from events e, bounds b
      where e.user_id is not null
        and e.type in ('auth.login', 'account.created')
        and e.created_at >= (b.tracking_week::timestamp at time zone ${w.timezone})
        and e.created_at < ${w.to}::timestamptz
    ), offsets as (
      select
        cs.cohort_week,
        cs.size,
        ((b.current_week - cs.cohort_week) / 7)::int as max_offset
      from cohort_sizes cs, bounds b
    ), grid as (
      select
        o.cohort_week,
        o.size,
        gs.week_offset
      from offsets o
      cross join lateral generate_series(0, o.max_offset) as gs(week_offset)
    )
    select
      g.cohort_week::text as "cohortWeek",
      g.size,
      g.week_offset::int as "weekOffset",
      count(distinct c.user_id) filter (where a.user_id is not null)::int as active
    from grid g
    join cohorts c on c.cohort_week = g.cohort_week
    left join activity a
      on a.user_id = c.user_id
     and a.active_week = (g.cohort_week + g.week_offset * 7)
    group by g.cohort_week, g.size, g.week_offset
    order by g.cohort_week asc, g.week_offset asc`,
  ]);

  const collectionStartedAt = metaRows[0] ? new Date(metaRows[0].startedAt).toISOString() : null;

  const retentionMap = new Map<string, { cohortWeek: string; size: number; weeks: number[] }>();
  for (const r of retentionRaw) {
    let entry = retentionMap.get(r.cohortWeek);
    if (!entry) {
      entry = { cohortWeek: r.cohortWeek, size: r.size, weeks: [] };
      retentionMap.set(r.cohortWeek, entry);
    }
    const pct = r.size > 0 ? Math.round((r.active / r.size) * 1000) / 10 : 0;
    entry.weeks[r.weekOffset] = pct;
  }

  const f = funnelRows[0] ?? {
    registered: 0,
    uploadedCv: 0,
    confirmedFacts: 0,
    setPreferences: 0,
    onboardingDone: 0,
    firstDecision: 0,
    applicationStarted: 0,
    applicationSubmitted: 0,
    interview: 0,
    offer: 0,
  };
  const funnel = [
    { step: "registered", count: f.registered },
    { step: "uploaded_cv", count: f.uploadedCv },
    { step: "confirmed_facts", count: f.confirmedFacts },
    { step: "set_preferences", count: f.setPreferences },
    { step: "onboarding_done", count: f.onboardingDone },
    { step: "first_decision", count: f.firstDecision },
    { step: "application_started", count: f.applicationStarted },
    { step: "application_submitted", count: f.applicationSubmitted },
    { step: "interview", count: f.interview },
    { step: "offer", count: f.offer },
  ];

  const lastActive = activeRows.at(-1);
  const stickiness = lastActive && lastActive.mau > 0 ? Math.round((lastActive.dau / lastActive.mau) * 1000) / 1000 : null;

  const osMap = new Map<string, number>();
  const browserMap = new Map<string, number>();
  const methodMap = new Map<string, number>();
  let miniAppCount = 0;
  for (const s of sessionRows) {
    methodMap.set(s.method, (methodMap.get(s.method) ?? 0) + 1);
    if (s.method === "telegram_mini_app") miniAppCount++;
    const { browser, os } = splitDeviceLabel(describeDevice(s.userAgent));
    osMap.set(os, (osMap.get(os) ?? 0) + 1);
    browserMap.set(browser, (browserMap.get(browser) ?? 0) + 1);
  }

  const heatmap = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 0));
  for (const row of heatmapRows) {
    if (row.dow >= 0 && row.dow < 7 && row.hour >= 0 && row.hour < 24) {
      heatmap[row.dow]![row.hour] = row.count;
    }
  }

  const v = visitRows[0] ?? { sessions: 0, bounces: 0, pagesPerVisit: null, medianDurationSec: null, signedInSessions: 0 };

  return {
    window: { days, timezone: w.timezone, from: w.from, to: w.to },
    collectionStartedAt,
    funnel,
    signupMethods: signupRows,
    loginMethods: loginRows,
    activeSeries: activeRows,
    stickiness,
    retention: [...retentionMap.values()],
    locales: localeRows,
    readiness: readinessRows[0] ?? { total: 0, onboarded: 0, discoveryReady: 0, paused: 0 },
    devices: {
      sessions: sessionRows.length,
      os: sortCounts(osMap),
      browser: sortCounts(browserMap),
      methods: sortCounts(methodMap),
      miniAppShare: sessionRows.length > 0 ? Math.round((miniAppCount / sessionRows.length) * 1000) / 1000 : null,
    },
    heatmap,
    entryPages: entryPageRows,
    visit: {
      sessions: v.sessions,
      bounceRate: v.sessions > 0 ? Math.round((v.bounces / v.sessions) * 1000) / 1000 : null,
      pagesPerVisit: v.pagesPerVisit,
      medianDurationSec: v.medianDurationSec,
      signedInShare: v.sessions > 0 ? Math.round((v.signedInSessions / v.sessions) * 1000) / 1000 : null,
    },
    featureEvents: featureRows,
  };
}

/** Registered under the parent admin plugin, inheriting requireAdmin. */
export const growthRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    "/growth",
    {
      schema: {
        tags: ["admin"],
        description: "Cohort funnel, signup/login method mix, DAU/WAU/MAU, retention cohorts, device mix and traffic engagement.",
        querystring: z.object({ days: DaysSchema }),
        response: { 200: GrowthReport },
      },
    },
    async (request) => buildGrowthReport(request.query.days),
  );
};
