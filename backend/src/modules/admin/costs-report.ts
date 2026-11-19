import { desc } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { budgetLimits } from "../../ai/budget.js";
import type { BudgetScope } from "../../ai/types.js";
import { estimateCostUsd } from "../../ai/pricing.js";
import { config } from "../../config.js";
import { db, sqlClient as sql } from "../../db/client.js";
import { adminCostItems, type CostCategory } from "../../db/schema.js";
import { CostItemOut, prorateCostItems, serializeCostItem } from "./cost-items.js";
import { DaysSchema, nonNeg, reportWindow, type ReportDays } from "./window.js";

const CostsReport = z.object({
  window: z.object({
    days: z.number().int(),
    timezone: z.string(),
    from: z.string(),
    to: z.string(),
  }),
  usdUzsRate: nonNeg,
  totals: z.object({
    aiUsd: nonNeg,
    smsUsd: nonNeg.nullable(),
    fixedUsd: nonNeg,
    totalUsd: nonNeg,
    unpricedAiCalls: nonNeg,
    unpricedSmsCount: nonNeg,
  }),
  daily: z.array(
    z.object({
      date: z.string(),
      aiUsd: nonNeg,
      smsUsd: nonNeg,
      fixedUsd: nonNeg,
      totalUsd: nonNeg,
    }),
  ),
  monthToDate: z.object({
    month: z.string(),
    dayOfMonth: z.number().int().positive(),
    daysInMonth: z.number().int().positive(),
    aiUsd: nonNeg,
    smsUsd: nonNeg.nullable(),
    fixedUsd: nonNeg,
    totalUsd: nonNeg,
    projectedMonthEndUsd: nonNeg,
  }),
  byCategory: z.array(z.object({ category: z.string(), usd: nonNeg })),
  unit: z.object({
    activeCandidates: nonNeg,
    registrations: nonNeg,
    applicationsPrepared: nonNeg,
    applicationsSubmitted: nonNeg,
    newVacancies: nonNeg,
    aiCalls: nonNeg,
    ingestionUsd: nonNeg,
    candidateUsd: nonNeg,
    evaluationUsd: nonNeg,
    perActiveCandidate: nonNeg.nullable(),
    perRegistration: nonNeg.nullable(),
    perApplicationPrepared: nonNeg.nullable(),
    perSubmitted: nonNeg.nullable(),
    per1000NewVacancies: nonNeg.nullable(),
    ingestionShare: nonNeg.nullable(),
  }),
  budgetHistory: z.array(
    z.object({
      day: z.string(),
      scope: z.string(),
      limitUsd: nonNeg,
      chargedUsd: nonNeg,
      reservedUsd: nonNeg,
    }),
  ),
  budgetHits: z.object({
    usersAtLimitDays: nonNeg,
    budgetExceededErrors: nonNeg,
    deferredByBudget: nonNeg,
  }),
  topCandidates: z.array(
    z.object({
      userId: z.uuid(),
      displayName: z.string().nullable(),
      email: z.string().nullable(),
      telegramUsername: z.string().nullable(),
      calls: nonNeg,
      inputTokens: nonNeg,
      outputTokens: nonNeg,
      estimatedCostUsd: nonNeg,
    }),
  ),
  sms: z.object({
    sent: nonNeg,
    failed: nonNeg,
    pricedUnits: nonNeg,
    unpricedUnits: nonNeg,
    configuredPriceUzs: nonNeg.nullable(),
    usd: nonNeg.nullable(),
  }),
  storage: z.object({
    databaseBytes: nonNeg,
    documentsBytes: nonNeg,
    documents: nonNeg,
    tables: z.array(z.object({ name: z.string(), bytes: nonNeg, rows: nonNeg })),
  }),
  unpricedModels: z.array(z.string()),
  costItems: z.array(CostItemOut),
});

function meterCostUsd(units: number, unitPriceMicros: number | null, currency: string, rate: number): number | null {
  if (unitPriceMicros === null) return null;
  const totalMajor = (units * unitPriceMicros) / 1_000_000;
  return currency === "USD" ? totalMajor : totalMajor / rate;
}

export async function buildCostsReport(days: ReportDays, now = new Date()) {
  const w = await reportWindow(days, now);
  const rate = config.USD_UZS_RATE;
  const userCapMicros = Math.floor(config.AI_USER_DAILY_USD * 1_000_000);

  const [
    aiPeriodRows,
    aiMonthRows,
    aiCandidateRows,
    smsPeriodRows,
    smsMonthRows,
    costItemRows,
    unitRows,
    budgetDays,
    userHitsRows,
    dbSizeRows,
    tableSizeRows,
    docStatRows,
  ] = await Promise.all([
    sql<
      {
        tzDay: string;
        utcDay: string;
        scope: string;
        model: string;
        calls: number;
        input: number;
        output: number;
        unknownUsage: number;
        budgetErrors: number;
      }[]
    >`select
      (created_at at time zone ${w.timezone})::date::text as "tzDay",
      (created_at at time zone 'UTC')::date::text as "utcDay",
      scope,
      model,
      count(*)::int as calls,
      coalesce(sum(input_tokens), 0)::float8 as input,
      coalesce(sum(output_tokens), 0)::float8 as output,
      count(*) filter (where not usage_known)::int as "unknownUsage",
      count(*) filter (where not ok and error like 'budget_exceeded%')::int as "budgetErrors"
    from ai_usage
    where created_at >= ${w.from}::timestamptz and created_at < ${w.to}::timestamptz
    group by 1, 2, 3, 4`,

    sql<{ utcDay: string; model: string; input: number; output: number }[]>`select
      (created_at at time zone 'UTC')::date::text as "utcDay",
      model,
      coalesce(sum(input_tokens), 0)::float8 as input,
      coalesce(sum(output_tokens), 0)::float8 as output
    from ai_usage
    where created_at >= ${w.monthFrom}::timestamptz and created_at < ${w.to}::timestamptz
    group by 1, 2`,

    sql<
      {
        userId: string;
        displayName: string | null;
        email: string | null;
        telegramUsername: string | null;
        utcDay: string;
        model: string;
        calls: number;
        input: number;
        output: number;
      }[]
    >`select
      u.id as "userId",
      u.display_name as "displayName",
      u.email,
      u.telegram_username as "telegramUsername",
      (a.created_at at time zone 'UTC')::date::text as "utcDay",
      a.model,
      count(*)::int as calls,
      coalesce(sum(a.input_tokens), 0)::float8 as input,
      coalesce(sum(a.output_tokens), 0)::float8 as output
    from ai_usage a
    join users u on u.id = a.user_id
    where u.role = 'candidate' and a.created_at >= ${w.from}::timestamptz and a.created_at < ${w.to}::timestamptz
    group by 1, 2, 3, 4, 5, 6`,

    sql<
      {
        tzDay: string;
        ok: boolean;
        unitPriceMicros: string | null;
        currency: string;
        units: number;
      }[]
    >`select
      (created_at at time zone ${w.timezone})::date::text as "tzDay",
      ok,
      unit_price_micros as "unitPriceMicros",
      currency,
      coalesce(sum(units), 0)::int as units
    from usage_meters
    where service = 'sms' and created_at >= ${w.from}::timestamptz and created_at < ${w.to}::timestamptz
    group by 1, 2, 3, 4`,

    sql<{ ok: boolean; unitPriceMicros: string | null; currency: string; units: number }[]>`select
      ok,
      unit_price_micros as "unitPriceMicros",
      currency,
      coalesce(sum(units), 0)::int as units
    from usage_meters
    where service = 'sms' and created_at >= ${w.monthFrom}::timestamptz and created_at < ${w.to}::timestamptz
    group by 1, 2, 3`,

    db.select().from(adminCostItems).orderBy(desc(adminCostItems.startsOn), desc(adminCostItems.createdAt)),

    sql<
      {
        activeCandidates: number;
        registrations: number;
        applicationsPrepared: number;
        applicationsSubmitted: number;
        newVacancies: number;
        deferredByBudget: number;
      }[]
    >`select
      (select count(distinct p.user_id)::int from page_views p join users u on u.id = p.user_id
        where u.role = 'candidate' and p.created_at >= ${w.from}::timestamptz and p.created_at < ${w.to}::timestamptz) as "activeCandidates",
      (select count(*)::int from users where role = 'candidate' and created_at >= ${w.from}::timestamptz and created_at < ${w.to}::timestamptz) as registrations,
      (select count(*)::int from applications a join users u on u.id = a.user_id
        where u.role = 'candidate' and a.created_at >= ${w.from}::timestamptz and a.created_at < ${w.to}::timestamptz) as "applicationsPrepared",
      (select count(*)::int from applications a join users u on u.id = a.user_id
        where u.role = 'candidate' and a.submitted_at >= ${w.from}::timestamptz and a.submitted_at < ${w.to}::timestamptz) as "applicationsSubmitted",
      (select count(*)::int from vacancies where created_at >= ${w.from}::timestamptz and created_at < ${w.to}::timestamptz) as "newVacancies",
      (select count(*)::int from listings where processing_reason = 'budget_exceeded' and collected_at >= ${w.from}::timestamptz and collected_at < ${w.to}::timestamptz) as "deferredByBudget"`,

    sql<{ day: string; scope: string; chargedMicros: string; reservedMicros: string }[]>`select
      day,
      scope,
      charged_micros as "chargedMicros",
      reserved_micros as "reservedMicros"
    from ai_budget_days
    where scope in ('ingestion', 'candidate', 'evaluation', 'employer') and day >= ${w.utcFromDay} and day <= ${w.utcToDay}
    order by day desc, scope asc
    limit 270`,

    sql<{ n: number }[]>`select count(*)::int as n
    from ai_budget_days
    where scope like 'user:%' and day >= ${w.utcFromDay} and day <= ${w.utcToDay}
      and (charged_micros + reserved_micros) >= ${userCapMicros}`,

    sql<{ bytes: number }[]>`select pg_database_size(current_database())::bigint::float8 as bytes`,

    sql<{ name: string; bytes: number; rows: number }[]>`select
      n.nspname || '.' || c.relname as name,
      pg_total_relation_size(c.oid)::bigint::float8 as bytes,
      greatest(0, c.reltuples)::bigint::float8 as rows
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname in ('public', 'pgboss') and c.relkind in ('r', 'p')
    order by pg_total_relation_size(c.oid) desc, c.relname asc
    limit 12`,

    sql<{ documents: number; bytes: number }[]>`select
      count(*)::int as documents,
      coalesce(sum(size_bytes), 0)::bigint::float8 as bytes
    from documents`,
  ]);

  // Period AI cost & daily breakdown
  const aiDaily = new Map<string, number>();
  const unpricedModelsSet = new Set<string>();
  let aiUsd = 0;
  let aiCalls = 0;
  let unpricedAiCalls = 0;
  let budgetExceededErrors = 0;
  let ingestionUsd = 0;
  let candidateUsd = 0;
  let evaluationUsd = 0;

  for (const row of aiPeriodRows) {
    aiCalls += row.calls;
    budgetExceededErrors += row.budgetErrors;
    const cost = estimateCostUsd(row.model, row.input, row.output, new Date(row.utcDay));
    if (cost === null) {
      unpricedModelsSet.add(row.model);
      unpricedAiCalls += row.calls;
    } else {
      aiUsd += cost;
      aiDaily.set(row.tzDay, (aiDaily.get(row.tzDay) ?? 0) + cost);
      if (row.scope === "ingestion") ingestionUsd += cost;
      else if (row.scope === "evaluation") evaluationUsd += cost;
      else candidateUsd += cost;
      if (row.unknownUsage > 0) unpricedAiCalls += row.unknownUsage;
    }
  }

  // Month-to-date AI cost
  let mtdAiUsd = 0;
  for (const row of aiMonthRows) {
    const cost = estimateCostUsd(row.model, row.input, row.output, new Date(row.utcDay));
    if (cost !== null) mtdAiUsd += cost;
    else unpricedModelsSet.add(row.model);
  }

  // Period SMS ledger
  const smsDaily = new Map<string, number>();
  let smsSent = 0;
  let smsFailed = 0;
  let pricedSmsUnits = 0;
  let unpricedSmsUnits = 0;
  let smsUsdSum = 0;
  for (const row of smsPeriodRows) {
    if (!row.ok) {
      smsFailed += row.units;
      continue;
    }
    smsSent += row.units;
    const price = row.unitPriceMicros === null ? null : Number(row.unitPriceMicros);
    const usd = meterCostUsd(row.units, price, row.currency, rate);
    if (usd === null) {
      unpricedSmsUnits += row.units;
    } else {
      pricedSmsUnits += row.units;
      smsUsdSum += usd;
      smsDaily.set(row.tzDay, (smsDaily.get(row.tzDay) ?? 0) + usd);
    }
  }
  const periodSmsUsd = smsSent === 0 ? 0 : pricedSmsUnits === 0 ? null : smsUsdSum;

  // Month-to-date SMS cost
  let mtdSmsSent = 0;
  let mtdSmsPriced = 0;
  let mtdSmsUsdSum = 0;
  for (const row of smsMonthRows) {
    if (!row.ok) continue;
    mtdSmsSent += row.units;
    const price = row.unitPriceMicros === null ? null : Number(row.unitPriceMicros);
    const usd = meterCostUsd(row.units, price, row.currency, rate);
    if (usd !== null) {
      mtdSmsPriced += row.units;
      mtdSmsUsdSum += usd;
    }
  }
  const mtdSmsUsd = mtdSmsSent === 0 ? 0 : mtdSmsPriced === 0 ? null : mtdSmsUsdSum;

  // Fixed / owner-entered cost items prorated over period, MTD, and full month
  const periodProrated = prorateCostItems(costItemRows, w.dates, rate);
  const mtdProrated = prorateCostItems(costItemRows, w.monthDates, rate);
  const fullMonthProrated = prorateCostItems(costItemRows, w.fullMonthDates, rate);

  const daily = w.dates.map((date) => {
    const ai = aiDaily.get(date) ?? 0;
    const sms = smsDaily.get(date) ?? 0;
    const fixed = periodProrated.daily.get(date) ?? 0;
    return { date, aiUsd: ai, smsUsd: sms, fixedUsd: fixed, totalUsd: ai + sms + fixed };
  });

  const totalUsd = aiUsd + (periodSmsUsd ?? 0) + periodProrated.totalUsd;
  const mtdTotalUsd = mtdAiUsd + (mtdSmsUsd ?? 0) + mtdProrated.totalUsd;

  const elapsedMonthDays = Math.max(0.25, (now.getTime() - new Date(w.monthFrom).getTime()) / 86_400_000);
  const daysInMonthCount = w.fullMonthDates.length || 30;
  const variableMtd = mtdAiUsd + (mtdSmsUsd ?? 0);
  const projectedMonthEndUsd = (variableMtd / elapsedMonthDays) * daysInMonthCount + fullMonthProrated.totalUsd;

  // Category totals combining metered AI/SMS + manual cost items
  const categoryTotals = new Map<CostCategory, number>(periodProrated.byCategory);
  if (aiUsd > 0) categoryTotals.set("ai", (categoryTotals.get("ai") ?? 0) + aiUsd);
  if (periodSmsUsd && periodSmsUsd > 0) categoryTotals.set("sms", (categoryTotals.get("sms") ?? 0) + periodSmsUsd);
  const byCategory = [...categoryTotals.entries()]
    .map(([category, usd]) => ({ category, usd }))
    .sort((a, b) => b.usd - a.usd || a.category.localeCompare(b.category));

  // Top candidates by spend
  const candidateMap = new Map<
    string,
    {
      userId: string;
      displayName: string | null;
      email: string | null;
      telegramUsername: string | null;
      calls: number;
      inputTokens: number;
      outputTokens: number;
      estimatedCostUsd: number;
    }
  >();
  for (const r of aiCandidateRows) {
    const cost = estimateCostUsd(r.model, r.input, r.output, new Date(r.utcDay)) ?? 0;
    const cur = candidateMap.get(r.userId) ?? {
      userId: r.userId,
      displayName: r.displayName,
      email: r.email,
      telegramUsername: r.telegramUsername,
      calls: 0,
      inputTokens: 0,
      outputTokens: 0,
      estimatedCostUsd: 0,
    };
    cur.calls += r.calls;
    cur.inputTokens += r.input;
    cur.outputTokens += r.output;
    cur.estimatedCostUsd += cost;
    candidateMap.set(r.userId, cur);
  }
  const topCandidates = [...candidateMap.values()]
    .sort((a, b) => b.estimatedCostUsd - a.estimatedCostUsd || b.calls - a.calls)
    .slice(0, 10);

  const counts = unitRows[0]!;
  const ratio = (num: number, den: number) => (den > 0 ? num / den : null);

  return {
    window: { days: w.days, timezone: w.timezone, from: w.from, to: w.to },
    usdUzsRate: rate,
    totals: {
      aiUsd,
      smsUsd: periodSmsUsd,
      fixedUsd: periodProrated.totalUsd,
      totalUsd,
      unpricedAiCalls,
      unpricedSmsCount: unpricedSmsUnits,
    },
    daily,
    monthToDate: {
      month: w.todayDate.slice(0, 7),
      dayOfMonth: w.monthDates.length || 1,
      daysInMonth: daysInMonthCount,
      aiUsd: mtdAiUsd,
      smsUsd: mtdSmsUsd,
      fixedUsd: mtdProrated.totalUsd,
      totalUsd: mtdTotalUsd,
      projectedMonthEndUsd,
    },
    byCategory,
    unit: {
      activeCandidates: counts.activeCandidates,
      registrations: counts.registrations,
      applicationsPrepared: counts.applicationsPrepared,
      applicationsSubmitted: counts.applicationsSubmitted,
      newVacancies: counts.newVacancies,
      aiCalls,
      ingestionUsd,
      candidateUsd,
      evaluationUsd,
      perActiveCandidate: ratio(totalUsd, counts.activeCandidates),
      perRegistration: ratio(totalUsd, counts.registrations),
      perApplicationPrepared: ratio(totalUsd, counts.applicationsPrepared),
      perSubmitted: ratio(totalUsd, counts.applicationsSubmitted),
      per1000NewVacancies: counts.newVacancies > 0 ? (totalUsd / counts.newVacancies) * 1000 : null,
      ingestionShare: totalUsd > 0 ? ingestionUsd / totalUsd : null,
    },
    budgetHistory: budgetDays.map((b) => ({
      day: b.day,
      scope: b.scope,
      limitUsd: budgetLimits(b.scope as BudgetScope)[0]!.usd,
      chargedUsd: Number(b.chargedMicros) / 1_000_000,
      reservedUsd: Number(b.reservedMicros) / 1_000_000,
    })),
    budgetHits: {
      usersAtLimitDays: userHitsRows[0]!.n,
      budgetExceededErrors,
      deferredByBudget: counts.deferredByBudget,
    },
    topCandidates,
    sms: {
      sent: smsSent,
      failed: smsFailed,
      pricedUnits: pricedSmsUnits,
      unpricedUnits: unpricedSmsUnits,
      configuredPriceUzs: config.SMS_PRICE_UZS > 0 ? config.SMS_PRICE_UZS : null,
      usd: periodSmsUsd,
    },
    storage: {
      databaseBytes: dbSizeRows[0]!.bytes,
      documentsBytes: docStatRows[0]!.bytes,
      documents: docStatRows[0]!.documents,
      tables: tableSizeRows,
    },
    unpricedModels: [...unpricedModelsSet].sort(),
    costItems: costItemRows.map((r) => serializeCostItem(r, rate)),
  };
}

/** Registered under the parent admin plugin, inheriting requireAdmin and no-store headers. */
export const costsReportRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    "/costs",
    {
      schema: {
        tags: ["admin"],
        querystring: z.object({ days: DaysSchema }),
        response: { 200: CostsReport },
      },
    },
    (request) => buildCostsReport(request.query.days),
  );
};
