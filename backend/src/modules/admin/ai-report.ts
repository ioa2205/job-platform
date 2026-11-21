import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { estimateCostUsd } from "../../ai/pricing.js";
import { sqlClient as sql } from "../../db/client.js";
import { REVIEW_TASK } from "../employers/assistant/review.js";
import { DaysSchema, nonNeg, reportWindow, type ReportDays } from "./window.js";

/** Sanitizes error kind to only the bounded prefix before ':' — never exposes raw error text. */
export function safeErrorKind(kind: string | null): string {
  if (!kind) return "unknown";
  const prefix = kind.split(":")[0]?.trim() ?? "";
  return /^[a-z0-9_.-]{1,60}$/i.test(prefix) ? prefix.toLowerCase() : "other";
}

const AiReport = z.object({
  window: z.object({
    days: z.number().int(),
    timezone: z.string(),
    from: z.string(),
    to: z.string(),
  }),
  summary: z.object({
    calls: nonNeg,
    failures: nonNeg,
    failureRate: nonNeg,
    inputTokens: nonNeg,
    cachedInputTokens: nonNeg,
    visibleOutputTokens: nonNeg,
    thinkingTokens: nonNeg,
    outputTokens: nonNeg,
    unknownUsage: nonNeg,
    estimatedCostUsd: nonNeg,
    avgLatencyMs: nonNeg.nullable(),
    p50LatencyMs: nonNeg.nullable(),
    p95LatencyMs: nonNeg.nullable(),
  }),
  byTaskModel: z.array(
    z.object({
      task: z.string(),
      provider: z.string(),
      model: z.string(),
      calls: nonNeg,
      failures: nonNeg,
      failureRate: nonNeg,
      inputTokens: nonNeg,
      cachedInputTokens: nonNeg,
      visibleOutputTokens: nonNeg,
      thinkingTokens: nonNeg,
      outputTokens: nonNeg,
      unknownUsage: nonNeg,
      estimatedCostUsd: nonNeg.nullable(),
      p50LatencyMs: nonNeg.nullable(),
      p95LatencyMs: nonNeg.nullable(),
      maxLatencyMs: nonNeg.nullable(),
    }),
  ),
  dailyCost: z.array(
    z.object({
      date: z.string(),
      ingestionUsd: nonNeg,
      candidateUsd: nonNeg,
      evaluationUsd: nonNeg,
      totalUsd: nonNeg,
      calls: nonNeg,
      failures: nonNeg,
    }),
  ),
  errorKinds: z.array(z.object({ kind: z.string(), count: nonNeg })),
  reasons: z.array(z.object({ reason: z.string(), calls: nonNeg, failures: nonNeg, estimatedCostUsd: nonNeg })),
  versions: z.array(z.object({ version: z.string(), task: z.string(), calls: nonNeg, failures: nonNeg })),
  unpricedModels: z.array(z.string()),
  // HIRING_PLAN.md H3: the applicant summary and checklist. Counts only; never what a review says.
  employerReviews: z.object({
    calls: nonNeg,
    failures: nonNeg,
    estimatedCostUsd: nonNeg,
    // Reviews finished in the window (flagged CVs, which get no model call, counted apart).
    reviews: nonNeg,
    flagged: nonNeg,
    waitingAllowance: nonNeg,
    // "Report a mistake" presses in the window, and per 100 reviews (null without reviews).
    reported: nonNeg,
    reportedPer100: nonNeg.nullable(),
  }),
  // HIRING_PLAN.md H13: every employer task, the companies that spent most, and AI drafts kept or discarded.
  employer: z.object({
    byTask: z.array(z.object({ task: z.string(), calls: nonNeg, failures: nonNeg, estimatedCostUsd: nonNeg })),
    // The 20 companies with the highest estimated cost in the window.
    byCompany: z.array(z.object({ companyId: z.uuid(), name: z.string(), calls: nonNeg, failures: nonNeg, estimatedCostUsd: nonNeg })),
    // Vacancy drafts the assistant wrote in the window: sent on (published or for review), deleted, still drafts.
    drafts: z.object({ made: nonNeg, kept: nonNeg, discarded: nonNeg, open: nonNeg }),
  }),
});

const TOP_COMPANIES = 20;

type CostRow = { key: string; utcDay: string; model: string; calls: number; failures: number; input: number; output: number };

/** Calls, failures and estimated cost per key (unpriced models cost 0 here; the report lists them apart). */
function sumByKey(rows: CostRow[]) {
  const out = new Map<string, { calls: number; failures: number; estimatedCostUsd: number }>();
  for (const row of rows) {
    const cur = out.get(row.key) ?? { calls: 0, failures: 0, estimatedCostUsd: 0 };
    cur.calls += row.calls;
    cur.failures += row.failures;
    cur.estimatedCostUsd += estimateCostUsd(row.model, row.input, row.output, new Date(row.utcDay)) ?? 0;
    out.set(row.key, cur);
  }
  return [...out.entries()].map(([key, v]) => ({ key, ...v }));
}

async function employerBreakdown(w: { from: string; to: string }) {
  const [tasks, perCompany, [drafts]] = await Promise.all([
    sql<CostRow[]>`select task as key, (created_at at time zone 'UTC')::date::text as "utcDay", model,
      count(*)::int as calls, count(*) filter (where not ok)::int as failures,
      coalesce(sum(input_tokens), 0)::float8 as input, coalesce(sum(output_tokens), 0)::float8 as output
    from ai_usage where scope = 'employer' and created_at >= ${w.from}::timestamptz and created_at < ${w.to}::timestamptz
    group by 1, 2, 3`,
    sql<CostRow[]>`select company_id::text as key, (created_at at time zone 'UTC')::date::text as "utcDay", model,
      count(*)::int as calls, count(*) filter (where not ok)::int as failures,
      coalesce(sum(input_tokens), 0)::float8 as input, coalesce(sum(output_tokens), 0)::float8 as output
    from ai_usage where scope = 'employer' and company_id is not null
      and created_at >= ${w.from}::timestamptz and created_at < ${w.to}::timestamptz
    group by 1, 2, 3`,
    sql<{ made: number; kept: number; discarded: number; open: number }[]>`select
      count(*)::int as made,
      count(*) filter (where p.id is not null and p.status <> 'draft')::int as kept,
      count(*) filter (where p.id is null)::int as discarded,
      count(*) filter (where p.status = 'draft')::int as open
    from events e left join postings p on p.id = e.entity_id
    where e.type = 'posting.created' and e.data->>'drafted' = 'true'
      and e.created_at >= ${w.from}::timestamptz and e.created_at < ${w.to}::timestamptz`,
  ]);
  const top = sumByKey(perCompany)
    .sort((a, b) => b.estimatedCostUsd - a.estimatedCostUsd || b.calls - a.calls)
    .slice(0, TOP_COMPANIES);
  const names = top.length
    ? await sql<{ id: string; name: string }[]>`select id::text, name from companies where id = any(${top.map((t) => t.key)}::uuid[])`
    : [];
  const nameOf = new Map(names.map((n) => [n.id, n.name]));
  return {
    byTask: sumByKey(tasks)
      .map(({ key, ...v }) => ({ task: key, ...v }))
      .sort((a, b) => b.estimatedCostUsd - a.estimatedCostUsd || b.calls - a.calls),
    // A company deleted since keeps its usage rows without the id (set null), so every row here has a name.
    byCompany: top.flatMap(({ key, ...v }) => (nameOf.has(key) ? [{ companyId: key, name: nameOf.get(key)!, ...v }] : [])),
    drafts: drafts ?? { made: 0, kept: 0, discarded: 0, open: 0 },
  };
}

export async function buildAiReport(days: ReportDays, now = new Date()) {
  const w = await reportWindow(days, now);

  const [summaryRows, latencyRows, taskCostRows, dailyRows, errorRows, reasonRows, versionRows, reviewRows, employer] = await Promise.all([
    sql<
      {
        calls: number;
        failures: number;
        inputTokens: number;
        cachedInputTokens: number;
        visibleOutputTokens: number;
        thinkingTokens: number;
        outputTokens: number;
        unknownUsage: number;
        avgLatencyMs: number | null;
        p50LatencyMs: number | null;
        p95LatencyMs: number | null;
      }[]
    >`select
      count(*)::int as calls,
      count(*) filter (where not ok)::int as failures,
      coalesce(sum(input_tokens), 0)::float8 as "inputTokens",
      coalesce(sum(cached_input_tokens), 0)::float8 as "cachedInputTokens",
      coalesce(sum(visible_output_tokens), 0)::float8 as "visibleOutputTokens",
      coalesce(sum(thinking_tokens), 0)::float8 as "thinkingTokens",
      coalesce(sum(output_tokens), 0)::float8 as "outputTokens",
      count(*) filter (where not usage_known)::int as "unknownUsage",
      round(avg(latency_ms))::float8 as "avgLatencyMs",
      round((percentile_cont(0.5) within group (order by latency_ms) filter (where latency_ms is not null))::numeric)::float8 as "p50LatencyMs",
      round((percentile_cont(0.95) within group (order by latency_ms) filter (where latency_ms is not null))::numeric)::float8 as "p95LatencyMs"
    from ai_usage
    where created_at >= ${w.from}::timestamptz and created_at < ${w.to}::timestamptz`,

    sql<
      {
        task: string;
        provider: string;
        model: string;
        calls: number;
        failures: number;
        inputTokens: number;
        cachedInputTokens: number;
        visibleOutputTokens: number;
        thinkingTokens: number;
        outputTokens: number;
        unknownUsage: number;
        p50LatencyMs: number | null;
        p95LatencyMs: number | null;
        maxLatencyMs: number | null;
      }[]
    >`select
      task,
      provider,
      model,
      count(*)::int as calls,
      count(*) filter (where not ok)::int as failures,
      coalesce(sum(input_tokens), 0)::float8 as "inputTokens",
      coalesce(sum(cached_input_tokens), 0)::float8 as "cachedInputTokens",
      coalesce(sum(visible_output_tokens), 0)::float8 as "visibleOutputTokens",
      coalesce(sum(thinking_tokens), 0)::float8 as "thinkingTokens",
      coalesce(sum(output_tokens), 0)::float8 as "outputTokens",
      count(*) filter (where not usage_known)::int as "unknownUsage",
      round((percentile_cont(0.5) within group (order by latency_ms) filter (where latency_ms is not null))::numeric)::float8 as "p50LatencyMs",
      round((percentile_cont(0.95) within group (order by latency_ms) filter (where latency_ms is not null))::numeric)::float8 as "p95LatencyMs",
      max(latency_ms)::float8 as "maxLatencyMs"
    from ai_usage
    where created_at >= ${w.from}::timestamptz and created_at < ${w.to}::timestamptz
    group by 1, 2, 3`,

    sql<{ utcDay: string; task: string; provider: string; model: string; input: number; output: number }[]>`select
      (created_at at time zone 'UTC')::date::text as "utcDay",
      task,
      provider,
      model,
      coalesce(sum(input_tokens), 0)::float8 as input,
      coalesce(sum(output_tokens), 0)::float8 as output
    from ai_usage
    where created_at >= ${w.from}::timestamptz and created_at < ${w.to}::timestamptz
    group by 1, 2, 3, 4`,

    sql<
      { tzDay: string; utcDay: string; scope: string; model: string; calls: number; failures: number; input: number; output: number }[]
    >`select
      (created_at at time zone ${w.timezone})::date::text as "tzDay",
      (created_at at time zone 'UTC')::date::text as "utcDay",
      scope,
      model,
      count(*)::int as calls,
      count(*) filter (where not ok)::int as failures,
      coalesce(sum(input_tokens), 0)::float8 as input,
      coalesce(sum(output_tokens), 0)::float8 as output
    from ai_usage
    where created_at >= ${w.from}::timestamptz and created_at < ${w.to}::timestamptz
    group by 1, 2, 3, 4`,

    sql<{ kind: string; count: number }[]>`select
      left(split_part(coalesce(error, 'unknown'), ':', 1), 60) as kind,
      count(*)::int as count
    from ai_usage
    where created_at >= ${w.from}::timestamptz and created_at < ${w.to}::timestamptz and not ok
    group by 1
    order by count desc, kind asc`,

    sql<{ reason: string; utcDay: string; model: string; calls: number; failures: number; input: number; output: number }[]>`select
      coalesce(reason, 'unspecified') as reason,
      (created_at at time zone 'UTC')::date::text as "utcDay",
      model,
      count(*)::int as calls,
      count(*) filter (where not ok)::int as failures,
      coalesce(sum(input_tokens), 0)::float8 as input,
      coalesce(sum(output_tokens), 0)::float8 as output
    from ai_usage
    where created_at >= ${w.from}::timestamptz and created_at < ${w.to}::timestamptz
    group by 1, 2, 3`,

    sql<{ version: string; task: string; calls: number; failures: number }[]>`select
      coalesce(version, 'unversioned') as version,
      task,
      count(*)::int as calls,
      count(*) filter (where not ok)::int as failures
    from ai_usage
    where created_at >= ${w.from}::timestamptz and created_at < ${w.to}::timestamptz
    group by 1, 2
    order by calls desc, version asc`,

    sql<{ reviews: number; flagged: number; waitingAllowance: number; reported: number }[]>`select
      (select count(*) from applicant_reviews
        where status = 'ready' and coalesce(band, '') <> 'check'
          and reviewed_at >= ${w.from}::timestamptz and reviewed_at < ${w.to}::timestamptz)::int as reviews,
      (select count(*) from applicant_reviews
        where band = 'check' and reviewed_at >= ${w.from}::timestamptz and reviewed_at < ${w.to}::timestamptz)::int as flagged,
      (select count(*) from applicant_reviews where status = 'waiting_allowance')::int as "waitingAllowance",
      (select count(*) from events
        where type = 'employer.review_reported'
          and created_at >= ${w.from}::timestamptz and created_at < ${w.to}::timestamptz)::int as reported`,
    employerBreakdown(w),
  ]);

  const unpricedModelsSet = new Set<string>();
  const taskModelCosts = new Map<string, number | null>();
  for (const row of taskCostRows) {
    const key = JSON.stringify([row.task, row.provider, row.model]);
    const cost = estimateCostUsd(row.model, row.input, row.output, new Date(row.utcDay));
    if (cost === null) {
      unpricedModelsSet.add(row.model);
      taskModelCosts.set(key, null);
    } else {
      const prev = taskModelCosts.get(key);
      if (prev !== null) taskModelCosts.set(key, (prev ?? 0) + cost);
    }
  }

  let totalCostUsd = 0;
  const byTaskModel = latencyRows
    .map((r) => {
      const key = JSON.stringify([r.task, r.provider, r.model]);
      const cost = taskModelCosts.get(key) ?? null;
      if (cost !== null) totalCostUsd += cost;
      return {
        ...r,
        failureRate: r.calls > 0 ? r.failures / r.calls : 0,
        estimatedCostUsd: cost,
      };
    })
    .sort((a, b) => (b.estimatedCostUsd ?? 0) - (a.estimatedCostUsd ?? 0) || b.calls - a.calls);

  const dailyMap = new Map(
    w.dates.map((date) => [date, { date, ingestionUsd: 0, candidateUsd: 0, evaluationUsd: 0, totalUsd: 0, calls: 0, failures: 0 }]),
  );
  for (const row of dailyRows) {
    const day = dailyMap.get(row.tzDay);
    if (!day) continue;
    day.calls += row.calls;
    day.failures += row.failures;
    const cost = estimateCostUsd(row.model, row.input, row.output, new Date(row.utcDay)) ?? 0;
    if (row.scope === "ingestion") day.ingestionUsd += cost;
    else if (row.scope === "evaluation") day.evaluationUsd += cost;
    else day.candidateUsd += cost;
    day.totalUsd += cost;
  }

  const errorKindMap = new Map<string, number>();
  for (const row of errorRows) {
    const clean = safeErrorKind(row.kind);
    errorKindMap.set(clean, (errorKindMap.get(clean) ?? 0) + row.count);
  }
  const errorKinds = [...errorKindMap.entries()]
    .map(([kind, count]) => ({ kind, count }))
    .sort((a, b) => b.count - a.count || a.kind.localeCompare(b.kind));

  const reasonMap = new Map<string, { reason: string; calls: number; failures: number; estimatedCostUsd: number }>();
  for (const row of reasonRows) {
    const cost = estimateCostUsd(row.model, row.input, row.output, new Date(row.utcDay)) ?? 0;
    const cur = reasonMap.get(row.reason) ?? { reason: row.reason, calls: 0, failures: 0, estimatedCostUsd: 0 };
    cur.calls += row.calls;
    cur.failures += row.failures;
    cur.estimatedCostUsd += cost;
    reasonMap.set(row.reason, cur);
  }
  const reasons = [...reasonMap.values()].sort((a, b) => b.calls - a.calls || a.reason.localeCompare(b.reason));

  const sum = summaryRows[0]!;
  const review = reviewRows[0]!;
  const reviewCalls = byTaskModel.filter((r) => r.task === REVIEW_TASK);
  const employerReviews = {
    calls: reviewCalls.reduce((n, r) => n + r.calls, 0),
    failures: reviewCalls.reduce((n, r) => n + r.failures, 0),
    estimatedCostUsd: reviewCalls.reduce((n, r) => n + (r.estimatedCostUsd ?? 0), 0),
    reviews: review.reviews,
    flagged: review.flagged,
    waitingAllowance: review.waitingAllowance,
    reported: review.reported,
    reportedPer100: review.reviews > 0 ? Math.round((review.reported * 1000) / review.reviews) / 10 : null,
  };
  return {
    window: { days: w.days, timezone: w.timezone, from: w.from, to: w.to },
    summary: {
      ...sum,
      failureRate: sum.calls > 0 ? sum.failures / sum.calls : 0,
      estimatedCostUsd: totalCostUsd,
    },
    byTaskModel,
    dailyCost: [...dailyMap.values()],
    errorKinds,
    reasons,
    versions: versionRows,
    unpricedModels: [...unpricedModelsSet].sort(),
    employerReviews,
    employer,
  };
}

/** Registered under the parent admin plugin, inheriting requireAdmin and no-store headers. */
export const aiReportRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    "/ai",
    {
      schema: {
        tags: ["admin"],
        querystring: z.object({ days: DaysSchema }),
        response: { 200: AiReport },
      },
    },
    (request) => buildAiReport(request.query.days),
  );
};
