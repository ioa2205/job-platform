import { randomUUID } from "node:crypto";
import { z } from "zod";
import { config } from "../config.js";
import { sqlClient as sql } from "../db/client.js";
import { priceOf } from "./pricing.js";
import { AiError, type AiProvider, type BudgetScope, type CallContext, type GenerateObjectRequest } from "./types.js";

export function scopeOf(ctx: CallContext): BudgetScope {
  return ctx.scope ?? (ctx.task === "vacancy_extract" && !ctx.userId ? "ingestion" : "candidate");
}

export type BudgetLimit = { scope: string; usd: number };

/**
 * The allowances one call reserves. Candidate calls also reserve the person's own cap (`user:<id>`). Employer calls
 * reserve the global employer budget and the company's cap (`company:<id>`), never a person's candidate allowance,
 * so hiring work cannot use up what someone has for their own job search.
 */
export function budgetLimits(scope: BudgetScope, userId?: string | null, company?: { id: string; dailyUsd: number }): BudgetLimit[] {
  const limit =
    scope === "ingestion"
      ? config.AI_INGESTION_DAILY_USD
      : scope === "evaluation"
        ? config.AI_EVALUATION_DAILY_USD
        : scope === "employer"
          ? config.AI_EMPLOYER_DAILY_USD
          : config.AI_CANDIDATE_DAILY_USD;
  const own: BudgetLimit[] =
    scope === "candidate" && userId
      ? [{ scope: `user:${userId}`, usd: config.AI_USER_DAILY_USD }]
      : scope === "employer" && company
        ? [{ scope: `company:${company.id}`, usd: company.dailyUsd }]
        : [];
  return [{ scope, usd: limit }, ...own];
}

/** The allowances for a call context. An employer call must name its company and cap; anything else is a bug. */
export function limitsForContext(ctx: CallContext): BudgetLimit[] {
  const scope = scopeOf(ctx);
  if (scope !== "employer") return budgetLimits(scope, ctx.userId);
  if (!ctx.companyId || ctx.companyDailyUsd === undefined) throw new Error("Employer AI calls need companyId and companyDailyUsd");
  return budgetLimits(scope, ctx.userId, { id: ctx.companyId, dailyUsd: ctx.companyDailyUsd });
}

export function nextBudgetDay(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
}

/** Every competing worker reserves before dispatch. A crash leaves a conservative reservation for this day. */
export async function reserveCost(amountMicros: number, limits: { scope: string; usd: number }[], now = new Date()): Promise<string> {
  const day = now.toISOString().slice(0, 10);
  const id = randomUUID();
  await sql.begin(async (tx) => {
    const keys: string[] = [];
    for (const limit of [...limits].sort((a, b) => a.scope.localeCompare(b.scope))) {
      const key = `${day}:${limit.scope}`;
      const cap = Math.floor(limit.usd * 1_000_000);
      if (!Number.isSafeInteger(amountMicros) || amountMicros < 0 || amountMicros > cap) throw budgetError();
      const rows = await tx`insert into ai_budget_days (key,day,scope,reserved_micros,charged_micros)
        values (${key},${day},${limit.scope},${amountMicros},0)
        on conflict (key) do update set reserved_micros=ai_budget_days.reserved_micros+excluded.reserved_micros
        where ai_budget_days.charged_micros+ai_budget_days.reserved_micros+excluded.reserved_micros <= ${cap}
        returning key`;
      if (!rows.length) throw budgetError();
      keys.push(key);
    }
    await tx`insert into ai_reservations (id,keys,amount_micros) values (${id},${keys},${amountMicros})`;
  });
  return id;
}

function budgetError() {
  return new AiError(
    "budget_exceeded",
    "The AI allowance is temporarily unavailable. Existing jobs remain available; please try again after the daily reset.",
    true,
  );
}

/** Unknown provider usage is charged at the reservation, never optimistically refunded. Idempotent. */
export async function settleCost(id: string | null, costUsd: number | null): Promise<void> {
  if (!id) return;
  await sql.begin(async (tx) => {
    const [r] = await tx<{ keys: string[]; amount: string; settled: string | null }[]>`
      select keys, amount_micros as amount, settled_at as settled from ai_reservations where id=${id} for update`;
    if (!r || r.settled) return;
    const amount = Number(r.amount);
    const charged = costUsd === null ? amount : Math.ceil(costUsd * 1_000_000);
    for (const key of [...r.keys].sort()) {
      await tx`update ai_budget_days set reserved_micros=reserved_micros-${amount}, charged_micros=charged_micros+${charged} where key=${key}`;
    }
    await tx`update ai_reservations set settled_at=now(),charged_micros=${charged} where id=${id}`;
  });
}

export async function reserveRequest<T>(ctx: CallContext, req: GenerateObjectRequest<T>, provider: AiProvider): Promise<string | null> {
  // Checked even without enforcement, so an employer call without its company fails in tests too.
  const limits = limitsForContext(ctx);
  if (!config.AI_BUDGET_ENFORCED) return null;
  const price = priceOf(provider.modelFor(req.tier));
  if (!price) throw new AiError("budget_exceeded", "This model needs a configured price before paid requests can run.", true);
  const schemaBytes = Buffer.byteLength(JSON.stringify(z.toJSONSchema(req.schema)));
  const textBytes =
    Buffer.byteLength(req.system) + req.parts.reduce((sum, p) => sum + (p.type === "text" ? Buffer.byteLength(p.text) : 0), 0);
  // Bytes deliberately overestimate text tokens. Multimodal inputs need the provider's actual tokenizer.
  let input = textBytes + schemaBytes + 1024;
  if (req.parts.some((p) => p.type !== "text")) {
    if (!provider.countInputTokens)
      throw new AiError("budget_exceeded", "This provider cannot reserve a safe allowance for media inputs.", true);
    input = Math.ceil((await provider.countInputTokens(req)) * 1.1) + schemaBytes + Buffer.byteLength(req.system) + 1024;
  }
  const micros = Math.ceil(input * price.input + (req.maxOutputTokens ?? 16000) * price.output);
  return reserveCost(micros, limits);
}
