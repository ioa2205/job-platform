import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { sqlClient as sql } from "../../db/client.js";
import { estimateCostUsd } from "../../ai/pricing.js";
import { currentUser } from "../../http/security.js";
import { recordEvent } from "../events/service.js";
import { costControls, CostControls } from "./costs.js";
import { assessmentCacheStats } from "../matching/assessment.js";
import { DaysSchema, reportWindow, type ReportDays } from "./window.js";

const n = z.number().nonnegative();
const Group = z.object({ name: z.string(), count: n });
const Daily = z.object({
  date: z.string(),
  visits: n.nullable(),
  pageViews: n.nullable(),
  registrations: n,
  calls: n,
  failures: n,
  inputTokens: n,
  outputTokens: n,
});
const Ai = z.object({
  task: z.string(),
  provider: z.string(),
  model: z.string(),
  calls: n,
  failures: n,
  inputTokens: n,
  outputTokens: n,
  estimatedCostUsd: n.nullable(),
});
const Analytics = z.object({
  candidateFirst: z
    .object({
      events: z.array(Group),
      confidence: z.array(Group),
      exclusions: z.array(Group),
      cache: z.object({ candidateHits: n, vacancyHits: n, misses: n }),
      matchingPlanningAiCalls: n,
    })
    .optional(),
  costControls: CostControls.optional(),
  generatedAt: z.string(),
  timezone: z.string(),
  from: z.string(),
  to: z.string(),
  collectionStartedAt: z.string().nullable(),
  current: z.object({
    users: n,
    onboarded: n,
    paused: n,
    gmailActive: n,
    gmailReconnect: n,
    activeVacancies: n,
    queuedListings: n,
    failedListings: n,
    companiesPending: n,
    postingsPending: n,
    // Vacancies with at least one open report (EMPLOYER_ADMIN_PLAN.md M4).
    reportsOpen: n,
  }),
  period: z.object({
    visits: n,
    pageViews: n,
    activeAccounts: n,
    registrations: n,
    cohortComplete: n,
    applications: n,
    submitted: n,
    matches: n,
    interviews: n,
  }),
  previous: z.object({
    visits: n.nullable(),
    activeAccounts: n.nullable(),
    registrations: n,
    applications: n,
    submitted: n,
    estimatedCostUsd: n,
  }),
  daily: z.array(Daily),
  pages: z.array(Group),
  applicationStatuses: z.array(Group),
  onboarding: z.array(Group),
  ai: z.array(Ai),
  estimatedCostUsd: n,
  unpricedModels: z.array(z.string()),
  channels: z.array(
    z.object({ channel: z.string(), failures: n, degradedUntil: z.string().nullable(), lastSuccessAt: z.string().nullable() }),
  ),
});

type DailyRow = z.infer<typeof Daily>;
type AiRow = Omit<z.infer<typeof Ai>, "estimatedCostUsd"> & { date: string };

/** All period metrics share one server timestamp and half-open interval. */
export async function analytics(days: ReportDays, now = new Date()) {
  const { timezone, from, to, prevFrom, prevTo } = await reportWindow(days, now);
  const [current, period, prevCounts, prevAiRows, daily, pages, applicationStatuses, onboarding, aiRows, channels, meta] =
    await Promise.all([
      sql<z.infer<typeof Analytics>["current"][]>`select
      (select count(*)::int from users where role = 'candidate') as users,
      (select count(*)::int from users where role = 'candidate' and onboarding_step = 'done') as onboarded,
      (select count(*)::int from users where role = 'candidate' and paused) as paused,
      (select count(*)::int from connected_accounts c join users u on u.id=c.user_id where u.role='candidate' and c.provider='google' and c.status='active') as "gmailActive",
      (select count(*)::int from connected_accounts c join users u on u.id=c.user_id where u.role='candidate' and c.provider='google' and c.status='needs_reconnect') as "gmailReconnect",
      (select count(*)::int from vacancies where status='active') as "activeVacancies",
      (select count(*)::int from listings where status='new') as "queuedListings",
      (select count(*)::int from listings where status='failed') as "failedListings",
      (select count(*)::int from companies where verification='pending' and suspended_at is null) as "companiesPending",
      (select count(*)::int from postings where status='pending_review') as "postingsPending",
      (select count(distinct vacancy_id)::int from vacancy_reports where status='open') as "reportsOpen"`,
      sql<z.infer<typeof Analytics>["period"][]>`select
      (select count(distinct session_id)::int from page_views p left join users u on u.id=p.user_id where p.created_at >= ${from}::timestamptz and p.created_at < ${to}::timestamptz and (u.role is null or u.role='candidate')) as visits,
      (select count(*)::int from page_views p left join users u on u.id=p.user_id where p.created_at >= ${from}::timestamptz and p.created_at < ${to}::timestamptz and (u.role is null or u.role='candidate')) as "pageViews",
      (select count(distinct user_id)::int from page_views p join users u on u.id=p.user_id where u.role='candidate' and p.created_at >= ${from}::timestamptz and p.created_at < ${to}::timestamptz) as "activeAccounts",
      (select count(*)::int from users where role='candidate' and created_at >= ${from}::timestamptz and created_at < ${to}::timestamptz) as registrations,
      (select count(*)::int from users where role='candidate' and onboarding_step='done' and created_at >= ${from}::timestamptz and created_at < ${to}::timestamptz) as "cohortComplete",
      (select count(*)::int from applications a join users u on u.id=a.user_id where u.role='candidate' and a.created_at >= ${from}::timestamptz and a.created_at < ${to}::timestamptz) as applications,
      (select count(*)::int from applications a join users u on u.id=a.user_id where u.role='candidate' and a.submitted_at >= ${from}::timestamptz and a.submitted_at < ${to}::timestamptz) as submitted,
      (select count(*)::int from matches m join users u on u.id=m.user_id where u.role='candidate' and m.created_at >= ${from}::timestamptz and m.created_at < ${to}::timestamptz) as matches,
      (select count(*)::int from interviews i join users u on u.id=i.user_id where u.role='candidate' and i.created_at >= ${from}::timestamptz and i.created_at < ${to}::timestamptz) as interviews`,
      sql<{ visits: number; activeAccounts: number; registrations: number; applications: number; submitted: number }[]>`select
      (select count(distinct session_id)::int from page_views p left join users u on u.id=p.user_id where p.created_at >= ${prevFrom}::timestamptz and p.created_at < ${prevTo}::timestamptz and (u.role is null or u.role='candidate')) as visits,
      (select count(distinct user_id)::int from page_views p join users u on u.id=p.user_id where u.role='candidate' and p.created_at >= ${prevFrom}::timestamptz and p.created_at < ${prevTo}::timestamptz) as "activeAccounts",
      (select count(*)::int from users where role='candidate' and created_at >= ${prevFrom}::timestamptz and created_at < ${prevTo}::timestamptz) as registrations,
      (select count(*)::int from applications a join users u on u.id=a.user_id where u.role='candidate' and a.created_at >= ${prevFrom}::timestamptz and a.created_at < ${prevTo}::timestamptz) as applications,
      (select count(*)::int from applications a join users u on u.id=a.user_id where u.role='candidate' and a.submitted_at >= ${prevFrom}::timestamptz and a.submitted_at < ${prevTo}::timestamptz) as submitted`,
      sql<
        { date: string; model: string; inputTokens: number; outputTokens: number }[]
      >`select (created_at at time zone 'UTC')::date::text as date, model,
      sum(input_tokens)::float8 as "inputTokens", sum(output_tokens)::float8 as "outputTokens"
      from ai_usage where created_at >= ${prevFrom}::timestamptz and created_at < ${prevTo}::timestamptz group by 1, 2`,
      sql<DailyRow[]>`with dates as (
      select generate_series((${from}::timestamptz at time zone ${timezone})::date, (${to}::timestamptz at time zone ${timezone})::date, interval '1 day')::date as day
    ), traffic as (
      select (p.created_at at time zone ${timezone})::date as day, count(distinct session_id)::int as visits, count(*)::int as views
      from page_views p left join users u on u.id=p.user_id where p.created_at >= ${from}::timestamptz and p.created_at < ${to}::timestamptz and (u.role is null or u.role='candidate') group by 1
    ), registrations as (
      select (created_at at time zone ${timezone})::date as day, count(*)::int as n from users where role='candidate' and created_at >= ${from}::timestamptz and created_at < ${to}::timestamptz group by 1
    ), ai as (
      select (created_at at time zone ${timezone})::date as day, count(*)::int as calls, count(*) filter(where not ok)::int as failures,
      sum(input_tokens)::float8 as input, sum(output_tokens)::float8 as output from ai_usage where created_at >= ${from}::timestamptz and created_at < ${to}::timestamptz group by 1
    ) select dates.day::text as date, coalesce(t.visits,0) as visits, coalesce(t.views,0) as "pageViews", coalesce(r.n,0) as registrations,
      coalesce(a.calls,0) as calls, coalesce(a.failures,0) as failures, coalesce(a.input,0) as "inputTokens", coalesce(a.output,0) as "outputTokens"
      from dates left join traffic t using(day) left join registrations r using(day) left join ai a using(day) order by dates.day`,
      sql<
        z.infer<typeof Group>[]
      >`select p.page as name, count(*)::int as count from page_views p left join users u on u.id=p.user_id where p.created_at >= ${from}::timestamptz and p.created_at < ${to}::timestamptz and (u.role is null or u.role='candidate') group by 1 order by count desc, name`,
      sql<
        z.infer<typeof Group>[]
      >`select a.status as name, count(*)::int as count from applications a join users u on u.id=a.user_id where u.role='candidate' and a.created_at >= ${from}::timestamptz and a.created_at < ${to}::timestamptz group by 1 order by count desc, name`,
      sql<
        z.infer<typeof Group>[]
      >`select onboarding_step as name, count(*)::int as count from users where role='candidate' group by 1 order by count desc, name`,
      // UTC date here matches the pricing schedule, independently of the chart timezone.
      sql<AiRow[]>`select (created_at at time zone 'UTC')::date::text as date, task, provider, model, count(*)::int as calls,
      count(*) filter(where not ok)::int as failures, sum(input_tokens)::float8 as "inputTokens", sum(output_tokens)::float8 as "outputTokens"
      from ai_usage where created_at >= ${from}::timestamptz and created_at < ${to}::timestamptz group by 1,2,3,4`,
      sql<
        { channel: string; failures: number; degradedUntil: Date | null; lastSuccessAt: Date | null }[]
      >`select channel, consecutive_failures as failures, degraded_until as "degradedUntil", last_success_at as "lastSuccessAt" from channel_health order by channel`,
      sql<
        { startedAt: string; startDate: string }[]
      >`select created_at as "startedAt", (created_at at time zone ${timezone})::date::text as "startDate" from analytics_meta where key='traffic'`,
    ]);
  const grouped = new Map<string, z.infer<typeof Ai>>();
  for (const row of aiRows) {
    const key = JSON.stringify([row.task, row.provider, row.model]);
    const cost = estimateCostUsd(row.model, row.inputTokens, row.outputTokens, new Date(row.date));
    const item = grouped.get(key) ?? {
      task: row.task,
      provider: row.provider,
      model: row.model,
      calls: 0,
      failures: 0,
      inputTokens: 0,
      outputTokens: 0,
      estimatedCostUsd: 0,
    };
    item.calls += row.calls;
    item.failures += row.failures;
    item.inputTokens += row.inputTokens;
    item.outputTokens += row.outputTokens;
    item.estimatedCostUsd = item.estimatedCostUsd === null || cost === null ? null : item.estimatedCostUsd + cost;
    grouped.set(key, item);
  }
  const ai = [...grouped.values()].sort(
    (a, b) => b.inputTokens + b.outputTokens - a.inputTokens - a.outputTokens || a.model.localeCompare(b.model),
  );
  const collectionStartedAt = meta[0] ? new Date(meta[0].startedAt).toISOString() : null;
  const collectionDate = meta[0]?.startDate ?? null;
  const prevTrafficAvailable = collectionStartedAt !== null && new Date(collectionStartedAt) < new Date(prevTo);
  const prevEstimatedCostUsd = prevAiRows.reduce(
    (sum, r) => sum + (estimateCostUsd(r.model, r.inputTokens, r.outputTokens, new Date(r.date)) ?? 0),
    0,
  );
  return {
    candidateFirst: {
      events: await sql<
        z.infer<typeof Group>[]
      >`select type as name, count(*)::int as count from events where created_at >= ${from}::timestamptz and created_at < ${to}::timestamptz and (type like 'candidate.%' or type like 'discovery.%' or type like 'plan.%' or type in ('match.save','match.apply','match.skip')) group by type order by type`,
      confidence: await sql<
        z.infer<typeof Group>[]
      >`select assessment->>'confidence' as name, count(*)::int as count from matches where assessment is not null group by 1 order by 1`,
      exclusions: await sql<
        z.infer<typeof Group>[]
      >`select conflict->>'code' as name, count(*)::int as count from matches cross join lateral jsonb_array_elements(assessment->'conflicts') conflict where assessment->>'eligibility' = 'excluded' group by 1 order by 1`,
      cache: { ...assessmentCacheStats },
      matchingPlanningAiCalls:
        (
          await sql<
            { n: number }[]
          >`select count(*)::int as n from ai_usage where task in ('matching','planning','rematching','comparison','daily_plan') and created_at >= ${from}::timestamptz and created_at < ${to}::timestamptz`
        )[0]?.n ?? 0,
    },
    costControls: await costControls(from, to),
    generatedAt: to,
    timezone,
    from,
    to,
    collectionStartedAt,
    current: current[0]!,
    period: period[0]!,
    previous: {
      visits: prevTrafficAvailable ? prevCounts[0]!.visits : null,
      activeAccounts: prevTrafficAvailable ? prevCounts[0]!.activeAccounts : null,
      registrations: prevCounts[0]!.registrations,
      applications: prevCounts[0]!.applications,
      submitted: prevCounts[0]!.submitted,
      estimatedCostUsd: prevEstimatedCostUsd,
    },
    daily: daily.map((day) => (collectionDate && day.date >= collectionDate ? day : { ...day, visits: null, pageViews: null })),
    pages,
    applicationStatuses,
    onboarding,
    ai,
    estimatedCostUsd: ai.reduce((sum, row) => sum + (row.estimatedCostUsd ?? 0), 0),
    unpricedModels: [...new Set(ai.filter((row) => row.estimatedCostUsd === null).map((row) => row.model))],
    channels: channels.map((c) => ({
      ...c,
      degradedUntil: c.degradedUntil ? new Date(c.degradedUntil).toISOString() : null,
      lastSuccessAt: c.lastSuccessAt ? new Date(c.lastSuccessAt).toISOString() : null,
    })),
  };
}

const User = z.object({
  id: z.uuid(),
  email: z.string().nullable(),
  displayName: z.string().nullable(),
  telegramUsername: z.string().nullable(),
  locale: z.string(),
  role: z.enum(["candidate", "admin"]),
  onboardingStep: z.string(),
  paused: z.boolean(),
  createdAt: z.string(),
  lastSeenAt: z.string().nullable(),
  tokens: n,
  costUsd: n,
  applications: n,
  matches: n,
  methods: z.object({
    email: z.boolean(),
    telegram: z.boolean(),
    google: z.boolean(),
    phone: z.boolean(),
  }),
});

type DirectoryRow = {
  id: string;
  email: string | null;
  displayName: string | null;
  telegramUsername: string | null;
  locale: string;
  role: "candidate" | "admin";
  onboardingStep: string;
  paused: boolean;
  createdAt: Date;
  lastSeenAt: Date | null;
  tokens: number;
  applications: number;
  matches: number;
  hasEmail: boolean;
  hasTelegram: boolean;
  hasGoogle: boolean;
  hasPhone: boolean;
};

/** Registered under the parent admin plugin, inheriting requireAdmin. */
export const analyticsRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    "/analytics",
    {
      schema: {
        tags: ["admin"],
        querystring: z.object({
          days: DaysSchema,
        }),
        response: { 200: Analytics },
      },
    },
    (request) => analytics(request.query.days),
  );
  app.get(
    "/directory",
    {
      schema: {
        tags: ["admin"],
        querystring: z.object({
          q: z.string().trim().max(100).default(""),
          page: z.coerce.number().int().min(1).max(10000).default(1),
          role: z.enum(["all", "candidate", "admin"]).default("all"),
          step: z.enum(["all", "cv", "facts", "preferences", "done"]).default("all"),
          method: z.enum(["all", "email", "telegram", "google", "phone"]).default("all"),
          gmail: z.enum(["all", "active", "needs_reconnect", "none"]).default("all"),
          paused: z.enum(["all", "paused", "active"]).default("all"),
          sort: z.enum(["joined", "lastSeen", "tokens", "cost"]).default("joined"),
        }),
        response: { 200: z.object({ items: z.array(User), total: n, page: n, pageSize: n }) },
      },
    },
    async (request) => {
      const { q, page, role, step, method, gmail, paused, sort } = request.query;
      const pattern = `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
      const pageSize = 25;
      const offset = (page - 1) * pageSize;

      const where = sql`(${q} = '' or u.email ilike ${pattern} or u.display_name ilike ${pattern} or u.telegram_username ilike ${pattern})
        and (${role} = 'all' or u.role = ${role})
        and (${step} = 'all' or u.onboarding_step = ${step})
        and (
          ${method} = 'all'
          or (${method} = 'email' and u.email is not null)
          or (${method} = 'telegram' and u.telegram_id is not null)
          or (${method} = 'google' and u.google_sub is not null)
          or (${method} = 'phone' and u.phone is not null)
        )
        and (
          ${paused} = 'all'
          or (${paused} = 'paused' and u.paused)
          or (${paused} = 'active' and not u.paused)
        )
        and (
          ${gmail} = 'all'
          or (${gmail} = 'active' and exists (select 1 from connected_accounts c where c.user_id = u.id and c.provider = 'google' and c.status = 'active'))
          or (${gmail} = 'needs_reconnect' and exists (select 1 from connected_accounts c where c.user_id = u.id and c.provider = 'google' and c.status = 'needs_reconnect'))
          or (${gmail} = 'none' and not exists (select 1 from connected_accounts c where c.user_id = u.id and c.provider = 'google'))
        )`;

      // Same snapshot keeps count, pagination, and per-user cost consistent during registrations.
      const [counts, rows, costByUser] = await sql.begin(async (tx) => {
        await tx`set transaction isolation level repeatable read`;
        const counts = await tx<{ total: number }[]>`select count(*)::int as total from users u where ${where}`;
        const baseSelect = sql`select
          u.id,
          u.email,
          u.display_name as "displayName",
          u.telegram_username as "telegramUsername",
          u.locale,
          u.role,
          u.onboarding_step as "onboardingStep",
          u.paused,
          u.created_at as "createdAt",
          (select max(last_used_at) from sessions s where s.user_id = u.id) as "lastSeenAt",
          (select coalesce(sum(input_tokens::bigint + output_tokens::bigint), 0)::float8 from ai_usage a where a.user_id = u.id) as tokens,
          (select count(*)::int from applications ap where ap.user_id = u.id) as applications,
          (select count(*)::int from matches m where m.user_id = u.id) as matches,
          (u.email is not null) as "hasEmail",
          (u.telegram_id is not null) as "hasTelegram",
          (u.google_sub is not null) as "hasGoogle",
          (u.phone is not null) as "hasPhone"`;

        if (sort === "cost") {
          const matchedUsers = await tx<
            { id: string; createdAt: Date }[]
          >`select u.id, u.created_at as "createdAt" from users u where ${where}`;
          const matchedIds = matchedUsers.map((u) => u.id);
          const aiRows = matchedIds.length
            ? await tx<{ userId: string; utcDay: string; model: string; inputTokens: number; outputTokens: number }[]>`select
                user_id::text as "userId",
                (created_at at time zone 'UTC')::date::text as "utcDay",
                model,
                coalesce(sum(input_tokens), 0)::float8 as "inputTokens",
                coalesce(sum(output_tokens), 0)::float8 as "outputTokens"
              from ai_usage
              where user_id = any(${matchedIds}::uuid[])
              group by 1, 2, 3`
            : [];
          const costMap = new Map<string, number>();
          for (const ar of aiRows) {
            const c = estimateCostUsd(ar.model, ar.inputTokens, ar.outputTokens, new Date(ar.utcDay));
            if (c !== null) costMap.set(ar.userId, (costMap.get(ar.userId) ?? 0) + c);
          }
          const orderedIds = matchedUsers
            .sort(
              (a, b) =>
                (costMap.get(b.id) ?? 0) - (costMap.get(a.id) ?? 0) ||
                b.createdAt.getTime() - a.createdAt.getTime() ||
                a.id.localeCompare(b.id),
            )
            .slice(offset, offset + pageSize)
            .map((u) => u.id);
          const fetched = orderedIds.length
            ? await tx<DirectoryRow[]>`${baseSelect} from users u where u.id = any(${orderedIds}::uuid[])`
            : [];
          const byId = new Map(fetched.map((r) => [r.id, r]));
          const orderedRows = orderedIds.map((id) => byId.get(id)!).filter(Boolean);
          return [counts, orderedRows, costMap] as const;
        }

        const rows =
          sort === "lastSeen"
            ? await tx<
                DirectoryRow[]
              >`select * from (${baseSelect} from users u where ${where}) sub order by sub."lastSeenAt" desc nulls last, sub."createdAt" desc, sub.id limit ${pageSize} offset ${offset}`
            : sort === "tokens"
              ? await tx<
                  DirectoryRow[]
                >`select * from (${baseSelect} from users u where ${where}) sub order by sub.tokens desc, sub."createdAt" desc, sub.id limit ${pageSize} offset ${offset}`
              : await tx<
                  DirectoryRow[]
                >`${baseSelect} from users u where ${where} order by u.created_at desc, u.id limit ${pageSize} offset ${offset}`;

        const pageIds = rows.map((r) => r.id);
        const aiRows = pageIds.length
          ? await tx<{ userId: string; utcDay: string; model: string; inputTokens: number; outputTokens: number }[]>`select
              user_id::text as "userId",
              (created_at at time zone 'UTC')::date::text as "utcDay",
              model,
              coalesce(sum(input_tokens), 0)::float8 as "inputTokens",
              coalesce(sum(output_tokens), 0)::float8 as "outputTokens"
            from ai_usage
            where user_id = any(${pageIds}::uuid[])
            group by 1, 2, 3`
          : [];
        const costMap = new Map<string, number>();
        for (const ar of aiRows) {
          const c = estimateCostUsd(ar.model, ar.inputTokens, ar.outputTokens, new Date(ar.utcDay));
          if (c !== null) costMap.set(ar.userId, (costMap.get(ar.userId) ?? 0) + c);
        }
        return [counts, rows, costMap] as const;
      });
      await recordEvent({ userId: currentUser(request).id, actor: "admin", type: "admin.user_lookup", data: { results: rows.length } });
      return {
        items: rows.map((r) => ({
          id: r.id,
          email: r.email,
          displayName: r.displayName,
          telegramUsername: r.telegramUsername,
          locale: r.locale,
          role: r.role,
          onboardingStep: r.onboardingStep,
          paused: r.paused,
          createdAt: new Date(r.createdAt).toISOString(),
          lastSeenAt: r.lastSeenAt ? new Date(r.lastSeenAt).toISOString() : null,
          tokens: r.tokens,
          costUsd: costByUser.get(r.id) ?? 0,
          applications: r.applications,
          matches: r.matches,
          methods: {
            email: r.hasEmail,
            telegram: r.hasTelegram,
            google: r.hasGoogle,
            phone: r.hasPhone,
          },
        })),
        total: counts[0]!.total,
        page,
        pageSize,
      };
    },
  );
};
