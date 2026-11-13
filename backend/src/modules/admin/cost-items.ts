import { desc, eq } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { config } from "../../config.js";
import { db } from "../../db/client.js";
import { adminCostItems, type CostCategory, type CostPeriod } from "../../db/schema.js";
import { badRequest, notFound } from "../../http/errors.js";
import { currentUser } from "../../http/security.js";
import { recordEvent } from "../events/service.js";

export const COST_CATEGORIES = [
  "hosting",
  "database",
  "storage",
  "domain",
  "sms",
  "ai",
  "email",
  "tools",
  "marketing",
  "other",
] as const satisfies readonly CostCategory[];

export const COST_PERIODS = ["monthly", "yearly", "one_time"] as const satisfies readonly CostPeriod[];

export function isValidYmd(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  if (!y || !m || !d) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function daysInYear(year: number): number {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 366 : 365;
}

export type ProratableCostItem = {
  category: CostCategory;
  amountMicros: number;
  currency: "USD" | "UZS";
  period: CostPeriod;
  startsOn: string;
  endsOn: string | null;
};

export type ProratedCosts = {
  daily: Map<string, number>;
  byCategory: Map<CostCategory, number>;
  totalUsd: number;
};

/**
 * Allocates owner-entered cost items day by day over calendar YYYY-MM-DD dates.
 * Monthly items contribute amount / daysInThatMonth per active day; yearly items
 * amount / daysInThatYear; one-time items the full amount on `startsOn`.
 */
export function prorateCostItems(items: readonly ProratableCostItem[], dates: readonly string[], usdUzsRate: number): ProratedCosts {
  const daily = new Map<string, number>();
  const byCategory = new Map<CostCategory, number>();
  let totalUsd = 0;

  for (const date of dates) {
    const [yearStr, monthStr] = date.split("-");
    const year = Number(yearStr);
    const month = Number(monthStr);
    const monthDays = daysInMonth(year, month);
    const yearDays = daysInYear(year);
    let daySum = 0;

    for (const item of items) {
      let factor = 0;
      if (item.period === "one_time") {
        if (item.startsOn === date) factor = 1;
      } else if (item.startsOn <= date && (item.endsOn === null || date <= item.endsOn)) {
        factor = item.period === "monthly" ? 1 / monthDays : 1 / yearDays;
      }
      if (!factor) continue;
      const baseAmount = item.amountMicros / 1_000_000;
      const baseUsd = item.currency === "USD" ? baseAmount : baseAmount / usdUzsRate;
      const contribution = baseUsd * factor;
      daySum += contribution;
      totalUsd += contribution;
      byCategory.set(item.category, (byCategory.get(item.category) ?? 0) + contribution);
    }
    daily.set(date, daySum);
  }

  return { daily, byCategory, totalUsd };
}

const YmdSchema = z.string().refine(isValidYmd, "Invalid YYYY-MM-DD calendar date");

export const CostItemOut = z.object({
  id: z.uuid(),
  name: z.string(),
  category: z.enum(COST_CATEGORIES),
  amount: z.number().nonnegative(),
  currency: z.enum(["USD", "UZS"]),
  usdEquivalent: z.number().nonnegative(),
  period: z.enum(COST_PERIODS),
  startsOn: z.string(),
  endsOn: z.string().nullable(),
  notes: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type CostItemDto = z.infer<typeof CostItemOut>;

export function serializeCostItem(row: typeof adminCostItems.$inferSelect, usdUzsRate = config.USD_UZS_RATE): CostItemDto {
  const amount = row.amountMicros / 1_000_000;
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    amount,
    currency: row.currency,
    usdEquivalent: row.currency === "USD" ? amount : amount / usdUzsRate,
    period: row.period,
    startsOn: row.startsOn,
    endsOn: row.endsOn ?? null,
    notes: row.notes ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

const CreateCostItemBody = z
  .object({
    name: z.string().trim().min(1).max(80),
    category: z.enum(COST_CATEGORIES),
    amount: z.number().finite().min(0).max(1_000_000_000),
    currency: z.enum(["USD", "UZS"]).default("USD"),
    period: z.enum(COST_PERIODS),
    startsOn: YmdSchema,
    endsOn: YmdSchema.nullable().optional(),
    notes: z.string().trim().max(300).nullable().optional(),
  })
  .strict();

const UpdateCostItemBody = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    category: z.enum(COST_CATEGORIES).optional(),
    amount: z.number().finite().min(0).max(1_000_000_000).optional(),
    currency: z.enum(["USD", "UZS"]).optional(),
    period: z.enum(COST_PERIODS).optional(),
    startsOn: YmdSchema.optional(),
    endsOn: YmdSchema.nullable().optional(),
    notes: z.string().trim().max(300).nullable().optional(),
  })
  .strict();

/** Registered under the parent admin plugin, inheriting requireAdmin and no-store headers. */
export const costItemRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    "/cost-items",
    {
      schema: {
        tags: ["admin"],
        response: { 200: z.object({ items: z.array(CostItemOut) }) },
      },
    },
    async () => {
      const rows = await db.select().from(adminCostItems).orderBy(desc(adminCostItems.startsOn), desc(adminCostItems.createdAt));
      return { items: rows.map((r) => serializeCostItem(r)) };
    },
  );

  app.post(
    "/cost-items",
    {
      schema: {
        tags: ["admin"],
        body: CreateCostItemBody,
        response: { 201: z.object({ item: CostItemOut }) },
      },
    },
    async (request, reply) => {
      const body = request.body;
      const endsOn = body.period === "one_time" ? null : (body.endsOn ?? null);
      if (endsOn && endsOn < body.startsOn) {
        throw badRequest("End date must be on or after start date");
      }
      const [row] = await db
        .insert(adminCostItems)
        .values({
          name: body.name,
          category: body.category,
          amountMicros: Math.round(body.amount * 1_000_000),
          currency: body.currency,
          period: body.period,
          startsOn: body.startsOn,
          endsOn,
          notes: body.notes?.trim() ? body.notes.trim() : null,
          createdBy: currentUser(request).id,
        })
        .returning();
      await recordEvent({
        userId: currentUser(request).id,
        actor: "admin",
        type: "admin.cost_item_added",
        entityType: "cost_item",
        entityId: row!.id,
        data: { name: row!.name, category: row!.category, period: row!.period, currency: row!.currency },
      });
      return reply.status(201).send({ item: serializeCostItem(row!) });
    },
  );

  app.patch(
    "/cost-items/:id",
    {
      schema: {
        tags: ["admin"],
        params: z.object({ id: z.uuid() }),
        body: UpdateCostItemBody,
        response: { 200: z.object({ item: CostItemOut }) },
      },
    },
    async (request) => {
      const existing = await db.query.adminCostItems.findFirst({ where: eq(adminCostItems.id, request.params.id) });
      if (!existing) throw notFound("Cost item");
      const b = request.body;
      const nextPeriod = b.period ?? existing.period;
      const nextStartsOn = b.startsOn ?? existing.startsOn;
      const rawEndsOn = b.endsOn !== undefined ? b.endsOn : existing.endsOn;
      const nextEndsOn = nextPeriod === "one_time" ? null : rawEndsOn;
      if (nextEndsOn && nextEndsOn < nextStartsOn) {
        throw badRequest("End date must be on or after start date");
      }
      const [row] = await db
        .update(adminCostItems)
        .set({
          name: b.name ?? existing.name,
          category: b.category ?? existing.category,
          amountMicros: b.amount !== undefined ? Math.round(b.amount * 1_000_000) : existing.amountMicros,
          currency: b.currency ?? existing.currency,
          period: nextPeriod,
          startsOn: nextStartsOn,
          endsOn: nextEndsOn,
          notes: b.notes !== undefined ? (b.notes?.trim() ? b.notes.trim() : null) : existing.notes,
          updatedAt: new Date(),
        })
        .where(eq(adminCostItems.id, request.params.id))
        .returning();
      await recordEvent({
        userId: currentUser(request).id,
        actor: "admin",
        type: "admin.cost_item_updated",
        entityType: "cost_item",
        entityId: row!.id,
        data: { name: row!.name, category: row!.category, period: row!.period, currency: row!.currency },
      });
      return { item: serializeCostItem(row!) };
    },
  );

  app.delete(
    "/cost-items/:id",
    {
      schema: {
        tags: ["admin"],
        params: z.object({ id: z.uuid() }),
      },
    },
    async (request, reply) => {
      const [row] = await db.delete(adminCostItems).where(eq(adminCostItems.id, request.params.id)).returning();
      if (!row) throw notFound("Cost item");
      await recordEvent({
        userId: currentUser(request).id,
        actor: "admin",
        type: "admin.cost_item_deleted",
        entityType: "cost_item",
        entityId: row.id,
        data: { name: row.name, category: row.category },
      });
      return reply.status(204).send();
    },
  );
};
