/**
 * Restricted internal view (admin role): service health, sources, failed items, support lookup, AI cost.
 * Admin actions are recorded in the history. Grant the role with `pnpm admin:grant <email>` on the server.
 */
import { and, desc, eq, gt, ilike, or, sql } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { aiStatus } from "../../ai/index.js";
import { estimateCostUsd } from "../../ai/pricing.js";
import { db } from "../../db/client.js";
import { aiUsage, listings, matches, sources, users, vacancies } from "../../db/schema.js";
import { badRequest, notFound } from "../../http/errors.js";
import { currentUser, requireAdmin } from "../../http/security.js";
import { enqueue } from "../../jobs/queue.js";
import { listChannelHealth, resetChannel } from "../assistant/health.js";
import { recordEvent } from "../events/service.js";
import { jobsChannelHandle } from "../employers/jobs-channel.js";
import { parseChannelHandle } from "../sources/telegram.js";
import { aiReportRoutes } from "./ai-report.js";
import { analyticsRoutes } from "./analytics.js";
import { auditRoutes } from "./audit.js";
import { costItemRoutes } from "./cost-items.js";
import { costsReportRoutes } from "./costs-report.js";
import { employerAdminRoutes } from "./employers.js";
import { growthRoutes } from "./growth.js";
import { marketplaceRoutes } from "./marketplace.js";
import { moderationRoutes } from "./moderation.js";
import { safetyRoutes } from "./safety.js";
import { signalRoutes } from "./signals.js";
import { verificationHelpRoutes } from "./verification-help.js";
import { systemRoutes } from "./system.js";
import { userDetailRoutes } from "./user-detail.js";

const SourceOut = z.object({
  id: z.uuid(),
  kind: z.string(),
  market: z.string(),
  handle: z.string(),
  title: z.string().nullable(),
  tags: z.array(z.string()),
  enabled: z.boolean(),
  lastCheckedAt: z.string().nullable(),
  lastSuccessAt: z.string().nullable(),
  lastError: z.string().nullable(),
  consecutiveFailures: z.number(),
  itemsCollected: z.number(),
});

const ListingOut = z.object({
  id: z.uuid(),
  url: z.string().nullable(),
  status: z.string(),
  error: z.string().nullable(),
  attempts: z.number(),
  processingReason: z.string().nullable(),
  retryAfter: z.string().nullable(),
  collectedAt: z.string(),
  source: z.string(),
  preview: z.string(),
});

const ChannelOut = z.object({
  channel: z.string(),
  consecutiveFailures: z.number(),
  degradedUntil: z.string().nullable(),
  lastError: z.string().nullable(),
  lastFailureAt: z.string().nullable(),
  lastSuccessAt: z.string().nullable(),
});

type SourceRow = typeof sources.$inferSelect;
const iso = (d: Date | null) => (d ? d.toISOString() : null);
const sourceOut = (s: SourceRow) => ({
  ...s,
  lastCheckedAt: iso(s.lastCheckedAt),
  lastSuccessAt: iso(s.lastSuccessAt),
  createdAt: undefined,
  cursor: undefined,
});

export const adminRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook("onRequest", async (_request, reply) => {
    reply.header("cache-control", "no-store");
  });
  app.addHook("preHandler", requireAdmin);
  await app.register(analyticsRoutes);
  await app.register(costItemRoutes);
  await app.register(costsReportRoutes);
  await app.register(aiReportRoutes);
  await app.register(growthRoutes);
  await app.register(marketplaceRoutes);
  await app.register(systemRoutes);
  await app.register(auditRoutes);
  await app.register(userDetailRoutes);
  await app.register(employerAdminRoutes);
  await app.register(moderationRoutes);
  await app.register(safetyRoutes);
  // HIRING_PLAN.md H13: signals about companies and the verification helper.
  await app.register(signalRoutes);
  await app.register(verificationHelpRoutes);

  app.get("/overview", { schema: { tags: ["admin"] } }, async () => {
    const day = new Date(Date.now() - 86_400_000);
    const [[u], [v], listingStats, [m], ai] = await Promise.all([
      db
        .select({
          total: sql<number>`count(*)::int`,
          onboarded: sql<number>`count(*) filter (where ${users.onboardingStep} = 'done')::int`,
        })
        .from(users),
      db
        .select({
          active: sql<number>`count(*) filter (where ${vacancies.status} = 'active')::int`,
          today: sql<number>`count(*) filter (where ${vacancies.createdAt} > ${day.toISOString()}::timestamptz)::int`,
        })
        .from(vacancies),
      db
        .select({ status: listings.status, n: sql<number>`count(*)::int` })
        .from(listings)
        .where(gt(listings.collectedAt, day))
        .groupBy(listings.status),
      db
        .select({ today: sql<number>`count(*)::int`, decided: sql<number>`count(*) filter (where ${matches.decision} <> 'none')::int` })
        .from(matches)
        .where(gt(matches.createdAt, day)),
      db
        .select({
          calls: sql<number>`count(*)::int`,
          failures: sql<number>`count(*) filter (where not ${aiUsage.ok})::int`,
          input: sql<number>`coalesce(sum(${aiUsage.inputTokens}),0)::int`,
          output: sql<number>`coalesce(sum(${aiUsage.outputTokens}),0)::int`,
        })
        .from(aiUsage)
        .where(gt(aiUsage.createdAt, day)),
    ]);
    return {
      users: u,
      vacancies: v,
      listingsLast24h: Object.fromEntries(listingStats.map((l) => [l.status, l.n])),
      matchesLast24h: m,
      aiLast24h: ai[0],
      ai: aiStatus(),
    };
  });

  app.get("/sources", { schema: { tags: ["admin"], response: { 200: z.object({ items: z.array(SourceOut) }) } } }, async () => ({
    items: (await db.select().from(sources).orderBy(sources.kind, sources.handle)).map(sourceOut),
  }));

  app.post(
    "/sources",
    {
      schema: {
        tags: ["admin"],
        body: z.object({
          handle: z.string().max(200),
          tags: z.array(z.string().max(30)).max(10).default([]),
          // The country whose candidates this channel serves (Uzbekistan unless set).
          market: z.enum(["uz", "kz", "kg", "tj"]).default("uz"),
        }),
        response: { 201: z.object({ source: SourceOut }) },
      },
    },
    async (request, reply) => {
      const handle = parseChannelHandle(request.body.handle);
      if (!handle) throw badRequest("Enter a public Telegram channel, e.g. @channel or https://t.me/channel");
      // Our own channel of verified vacancies (M7) would feed its posts back in as collected copies.
      if (handle.toLowerCase() === jobsChannelHandle()) {
        throw badRequest("This is the channel the bot posts verified vacancies to; it cannot be a source", "jobs_channel_source");
      }
      const [row] = await db
        .insert(sources)
        .values({ kind: "telegram_channel", handle, tags: request.body.tags, market: request.body.market })
        .onConflictDoNothing()
        .returning();
      if (!row) throw badRequest("This channel is already added");
      await recordEvent({
        userId: currentUser(request).id,
        actor: "admin",
        type: "admin.source_added",
        entityType: "source",
        entityId: row.id,
        data: { handle },
      });
      await enqueue("collect-source", { sourceId: row.id });
      return reply.status(201).send({ source: sourceOut(row) });
    },
  );

  app.patch(
    "/sources/:id",
    {
      schema: {
        tags: ["admin"],
        params: z.object({ id: z.uuid() }),
        body: z.object({ enabled: z.boolean().optional(), tags: z.array(z.string().max(30)).max(10).optional() }),
        response: { 200: z.object({ source: SourceOut }) },
      },
    },
    async (request) => {
      const [row] = await db.update(sources).set(request.body).where(eq(sources.id, request.params.id)).returning();
      if (!row) throw notFound("Source");
      await recordEvent({
        userId: currentUser(request).id,
        actor: "admin",
        type: "admin.source_updated",
        entityType: "source",
        entityId: row.id,
        data: request.body,
      });
      return { source: sourceOut(row) };
    },
  );

  app.post(
    "/sources/:id/collect",
    { schema: { tags: ["admin"], params: z.object({ id: z.uuid() }), response: { 202: z.void() } } },
    async (request, reply) => {
      const [row] = await db.select({ id: sources.id, handle: sources.handle }).from(sources).where(eq(sources.id, request.params.id));
      if (!row) throw notFound("Source");
      await enqueue("collect-source", { sourceId: row.id });
      await recordEvent({
        userId: currentUser(request).id,
        actor: "admin",
        type: "admin.source_collect",
        entityType: "source",
        entityId: row.id,
        data: { handle: row.handle },
      });
      return reply.status(202).send();
    },
  );

  app.get(
    "/listings",
    {
      schema: {
        tags: ["admin"],
        querystring: z.object({
          status: z.enum(["new", "failed", "not_vacancy", "extracted", "deferred"]).default("failed"),
          limit: z.coerce.number().int().min(1).max(100).default(50),
        }),
        response: { 200: z.object({ items: z.array(ListingOut) }) },
      },
    },
    async (request) => {
      const rows = await db
        .select({
          id: listings.id,
          url: listings.url,
          status: listings.status,
          error: listings.error,
          attempts: listings.attempts,
          processingReason: listings.processingReason,
          retryAfter: listings.retryAfter,
          collectedAt: listings.collectedAt,
          source: sources.handle,
          preview: sql<string>`left(${listings.rawText}, 300)`,
        })
        .from(listings)
        .innerJoin(sources, eq(sources.id, listings.sourceId))
        .where(eq(listings.status, request.query.status))
        .orderBy(desc(listings.collectedAt))
        .limit(request.query.limit);
      return {
        items: rows.map((r) => ({
          ...r,
          retryAfter: r.retryAfter ? r.retryAfter.toISOString() : null,
          collectedAt: r.collectedAt.toISOString(),
        })),
      };
    },
  );

  app.post(
    "/listings/:id/retry",
    { schema: { tags: ["admin"], params: z.object({ id: z.uuid() }), response: { 202: z.void() } } },
    async (request, reply) => {
      const [row] = await db
        .update(listings)
        .set({ status: "new", error: null })
        .where(eq(listings.id, request.params.id))
        .returning({ id: listings.id });
      if (!row) throw notFound("Listing");
      await enqueue("process-listing", { listingId: row.id, force: true });
      await recordEvent({
        userId: currentUser(request).id,
        actor: "admin",
        type: "admin.listing_retried",
        entityType: "listing",
        entityId: row.id,
      });
      return reply.status(202).send();
    },
  );

  app.get(
    "/users",
    {
      schema: {
        tags: ["admin"],
        description: "Support lookup by email or Telegram username.",
        querystring: z.object({ q: z.string().trim().min(2).max(100) }),
      },
    },
    async (request) => {
      const q = `%${request.query.q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
      const rows = await db
        .select({
          id: users.id,
          email: users.email,
          telegramUsername: users.telegramUsername,
          displayName: users.displayName,
          onboardingStep: users.onboardingStep,
          paused: users.paused,
          status: users.status,
          createdAt: users.createdAt,
        })
        .from(users)
        .where(or(ilike(users.email, q), ilike(users.telegramUsername, q), ilike(users.displayName, q)))
        .limit(20);
      await recordEvent({ userId: currentUser(request).id, actor: "admin", type: "admin.user_lookup", data: { results: rows.length } });
      return { items: rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })) };
    },
  );

  app.get(
    "/ai-usage",
    { schema: { tags: ["admin"], querystring: z.object({ days: z.coerce.number().int().min(1).max(90).default(7) }) } },
    async (request) => {
      const since = new Date(Date.now() - request.query.days * 86_400_000);
      const rows = await db
        .select({
          task: aiUsage.task,
          provider: aiUsage.provider,
          model: aiUsage.model,
          calls: sql<number>`count(*)::int`,
          failures: sql<number>`count(*) filter (where not ${aiUsage.ok})::int`,
          inputTokens: sql<number>`coalesce(sum(${aiUsage.inputTokens}),0)::int`,
          outputTokens: sql<number>`coalesce(sum(${aiUsage.outputTokens}),0)::int`,
          candidates: sql<number>`count(distinct ${aiUsage.userId})::int`,
        })
        .from(aiUsage)
        .where(and(gt(aiUsage.createdAt, since)))
        .groupBy(aiUsage.task, aiUsage.provider, aiUsage.model);
      // Estimated at today's price; null when the model's price is not in src/ai/pricing.ts.
      const items = rows.map((r) => ({ ...r, estimatedCostUsd: estimateCostUsd(r.model, r.inputTokens, r.outputTokens) }));
      const known = items.filter((i) => i.estimatedCostUsd !== null);
      return {
        items,
        totalEstimatedCostUsd: known.reduce((sum, i) => sum + i.estimatedCostUsd!, 0),
        unpricedModels: [...new Set(items.filter((i) => i.estimatedCostUsd === null).map((i) => i.model))],
      };
    },
  );

  app.get(
    "/channels",
    {
      schema: {
        tags: ["admin"],
        description: "Health of automatic sending channels. A degraded channel is at Prepare for everyone until degradedUntil.",
        response: { 200: z.object({ items: z.array(ChannelOut) }) },
      },
    },
    async () => {
      const rows = await listChannelHealth();
      return {
        items: rows.map((r) => ({
          channel: r.channel,
          consecutiveFailures: r.consecutiveFailures,
          degradedUntil: r.degradedUntil?.toISOString() ?? null,
          lastError: r.lastError,
          lastFailureAt: r.lastFailureAt?.toISOString() ?? null,
          lastSuccessAt: r.lastSuccessAt?.toISOString() ?? null,
        })),
      };
    },
  );

  app.post(
    "/channels/:channel/reset",
    {
      schema: {
        tags: ["admin"],
        description: "Brings a degraded channel back to automatic sending (after the cause is fixed).",
        params: z.object({ channel: z.enum(["platform", "email", "hh", "telegram", "form", "url", "phone"]) }),
        response: { 204: z.void() },
      },
    },
    async (request, reply) => {
      await resetChannel(request.params.channel);
      await recordEvent({
        userId: currentUser(request).id,
        actor: "admin",
        type: "admin.channel_reset",
        data: { channel: request.params.channel },
      });
      return reply.status(204).send();
    },
  );
};
