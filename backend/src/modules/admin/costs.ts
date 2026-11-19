import { z } from "zod";
import { config } from "../../config.js";
import { aiStatus } from "../../ai/index.js";
import { budgetLimits, nextBudgetDay } from "../../ai/budget.js";
import { estimateCostUsd } from "../../ai/pricing.js";
import { sqlClient as sql } from "../../db/client.js";

const n = z.number().nonnegative();
export const CostControls = z.object({
  enabled: z.boolean(),
  mainModel: z.string().nullable(),
  fastModel: z.string().nullable(),
  resetAt: z.string(),
  userDailyUsd: n,
  budgets: z.array(z.object({ scope: z.string(), limitUsd: n, chargedUsd: n, reservedUsd: n, remainingUsd: n })),
  scopes: z.array(z.object({ scope: z.string(), calls: n, estimatedCostUsd: n, unknownUsage: n })),
  processing: z.array(z.object({ reason: z.string(), count: n })),
  sources: z.array(z.object({ id: z.string(), name: z.string(), posts: n, extracted: n, cacheHits: n, estimatedCostUsd: n })),
  escalations: n,
  deferred: n,
  stale: n,
  cacheHits: n,
  avoidedCalls: n,
});

export async function costControls(from: string, to: string) {
  const today = new Date().toISOString().slice(0, 10);
  const [ledger, usage, processing, sources, states] = await Promise.all([
    sql<
      { scope: string; charged: string; reserved: string }[]
    >`select scope,charged_micros as charged,reserved_micros as reserved from ai_budget_days where day=${today} and scope in ('ingestion','candidate','evaluation','employer')`,
    sql<
      {
        scope: string;
        sourceId: string | null;
        day: string;
        model: string;
        calls: number;
        input: number;
        output: number;
        unknown: number;
        escalations: number;
      }[]
    >`
      select scope,source_id as "sourceId",(created_at at time zone 'UTC')::date::text as day,model,count(*)::int as calls,
        sum(input_tokens)::float8 as input,sum(output_tokens)::float8 as output,
        count(*) filter(where not usage_known)::int as unknown,count(*) filter(where reason in ('quality_escalation','multi_job_review'))::int as escalations
      from ai_usage where created_at>=${from}::timestamptz and created_at<${to}::timestamptz group by 1,2,3,4`,
    sql<
      { reason: string; count: number }[]
    >`select processing_reason as reason,count(*)::int as count from listings where collected_at>=${from}::timestamptz and collected_at<${to}::timestamptz and processing_reason is not null group by 1 order by count desc`,
    sql<
      { id: string; name: string; posts: number; extracted: number; cacheHits: number }[]
    >`select s.id,coalesce(s.title,s.handle) as name,count(l.id)::int as posts,
      count(l.id) filter(where l.status='extracted')::int as extracted,count(l.id) filter(where l.processing_reason='cache_hit')::int as "cacheHits"
      from sources s left join listings l on l.source_id=s.id and l.collected_at>=${from}::timestamptz and l.collected_at<${to}::timestamptz group by s.id order by posts desc,name`,
    sql<
      { deferred: number; stale: number }[]
    >`select count(*) filter(where status='deferred' and retry_after is not null)::int as deferred,count(*) filter(where status='deferred' and processing_reason='stale_post')::int as stale from listings`,
  ]);
  const scopeMap = new Map<string, { scope: string; calls: number; estimatedCostUsd: number; unknownUsage: number }>();
  const sourceCosts = new Map<string, number>();
  for (const u of usage) {
    const cost = estimateCostUsd(u.model, u.input, u.output, new Date(u.day));
    const row = scopeMap.get(u.scope) ?? { scope: u.scope, calls: 0, estimatedCostUsd: 0, unknownUsage: 0 };
    row.calls += u.calls;
    row.estimatedCostUsd += cost ?? 0;
    row.unknownUsage += cost === null ? u.calls : u.unknown;
    scopeMap.set(u.scope, row);
    if (u.sourceId) sourceCosts.set(u.sourceId, (sourceCosts.get(u.sourceId) ?? 0) + (cost ?? 0));
  }
  const budgets = (["ingestion", "candidate", "evaluation", "employer"] as const).map((scope) => {
    const limitUsd = budgetLimits(scope)[0]!.usd;
    const row = ledger.find((r) => r.scope === scope);
    const chargedUsd = Number(row?.charged ?? 0) / 1e6;
    const reservedUsd = Number(row?.reserved ?? 0) / 1e6;
    return { scope, limitUsd, chargedUsd, reservedUsd, remainingUsd: Math.max(0, limitUsd - chargedUsd - reservedUsd) };
  });
  const status = aiStatus();
  return {
    enabled: config.AI_BUDGET_ENFORCED,
    userDailyUsd: config.AI_USER_DAILY_USD,
    mainModel: status.mainModel,
    fastModel: status.fastModel,
    resetAt: nextBudgetDay().toISOString(),
    budgets,
    scopes: [...scopeMap.values()],
    processing,
    sources: sources.map((s) => ({ ...s, estimatedCostUsd: sourceCosts.get(s.id) ?? 0 })),
    escalations: usage.reduce((sum, u) => sum + u.escalations, 0),
    deferred: states[0]!.deferred,
    stale: states[0]!.stale,
    cacheHits: processing.find((p) => p.reason === "cache_hit")?.count ?? 0,
    avoidedCalls: processing
      .filter((p) => ["cache_hit", "stale_post", "explicit_seeker"].includes(p.reason))
      .reduce((sum, p) => sum + p.count, 0),
  };
}
