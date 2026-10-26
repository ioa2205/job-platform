import { randomUUID } from "node:crypto";
import type * as QueueModule from "../src/jobs/queue.js";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("../src/jobs/queue.js", async (load) => ({
  ...(await load<typeof QueueModule>()),
  enqueue: vi.fn(async () => "generated-job"),
}));
import { eq, sql } from "drizzle-orm";
import { config } from "../src/config.js";
import { db, sqlClient } from "../src/db/client.js";
import { aiUsage, catalogueRefreshes, matches, preferences, users, vacancies } from "../src/db/schema.js";
import { enqueue, stopQueue } from "../src/jobs/queue.js";
import {
  dispatchPendingCatalogues,
  flushCatalogueDispatches,
  matchingInputVersion,
  refreshCatalogue,
  requestCatalogueRefresh,
} from "../src/modules/matching/catalogue.js";
import * as matching from "../src/modules/matching/service.js";
import { Client, newApp, resetDb } from "./helpers.js";
import { signedIn } from "./fixtures.js";
let app: Awaited<ReturnType<typeof newApp>>;
beforeAll(async () => {
  app = await newApp();
});
beforeEach(async () => {
  vi.restoreAllMocks();
  vi.mocked(enqueue).mockReset().mockResolvedValue("generated-job");
  config.CANDIDATE_ASSESSMENT_MODE = "enabled";
  await flushCatalogueDispatches();
  await resetDb();
});
afterAll(async () => {
  await app.close();
  await stopQueue();
  await sqlClient.end();
});
async function account(email = "refresh@example.com") {
  const c = await signedIn(app, email);
  const id = (await c.req("GET", "/api/v1/auth/me")).body.user.id as string;
  await db.insert(preferences).values({ userId: id, targetRoles: ["Frontend developer"], hardRules: {}, instantAlerts: false });
  await db.update(users).set({ discoveryReady: true }).where(eq(users.id, id));
  return { c, id };
}
async function jobs(count: number, prefix = "public", ownerUserId: string | null = null) {
  return db
    .insert(vacancies)
    .values(
      Array.from({ length: count }, (_, i) => ({
        title: "Frontend developer",
        company: `${prefix} ${i}`,
        description: "Build user interfaces with React",
        skills: ["React"],
        fingerprint: `${prefix}-${i}`,
        searchText: "frontend developer react",
        discoveryText: "frontend developer react",
        applyMethods: [{ type: "email" as const, value: "generated@example.com" }],
        ownerUserId,
      })),
    )
    .returning();
}
function latch() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

describe("durable nonblocking catalogue refresh", () => {
  it("returns stored and filtered jobs during held work and prevents concurrent workers", async () => {
    const { c, id } = await account();
    await jobs(8);
    await matching.matchUser(id);
    const initial = await c.req("GET", "/api/v1/feed?tab=explore");
    expect(initial.body.items).toHaveLength(8);
    expect(initial.body.refresh.state).toBe("queued");
    const entered = latch(),
      gate = latch();
    const original = matching.matchUser;
    const spy = vi.spyOn(matching, "matchUser").mockImplementationOnce(async (...args) => {
      entered.release();
      await gate.promise;
      return original(...args);
    });
    const work = refreshCatalogue(id);
    await entered.promise;
    try {
      const filtered = await c.req("GET", "/api/v1/feed?tab=explore&q=frontend&salaryMin=5000000");
      expect(filtered.status).toBe(200);
      expect(filtered.body.items).toHaveLength(8);
      expect(filtered.body.refresh.state).toBe("running");
      expect(await refreshCatalogue(id)).toBe(0);
      expect(spy).toHaveBeenCalledTimes(1);
      expect((await c.req("GET", "/api/v1/daily-plan")).status).toBe(200);
    } finally {
      gate.release();
      await work;
    }
    expect((await c.req("GET", "/api/v1/feed/refresh")).body.state).toBe("ready");
  });

  it("seeds at most one page then completes all older and private-visible jobs without a cutoff", async () => {
    const a = await account(),
      b = await account("other@example.com");
    await jobs(2003);
    await jobs(1, "private", b.id);
    await db.execute(sql`update vacancies set last_seen_at = '2026-01-01 00:00:00.123456+00'`);
    const first = await a.c.req("GET", "/api/v1/feed?tab=explore");
    expect(first.status).toBe(200);
    expect(first.body.items).toHaveLength(20);
    expect(await db.select().from(matches).where(eq(matches.userId, a.id))).toHaveLength(20);
    expect(first.body.refresh.state).toBe("queued");
    await refreshCatalogue(a.id);
    const complete = await a.c.req("GET", "/api/v1/feed?tab=explore&offset=2000");
    expect(complete.body.total).toBe(2003);
    expect(complete.body.items).toHaveLength(3);
    expect(complete.body.refresh.state).toBe("ready");
    expect(await db.select().from(aiUsage)).toHaveLength(0);
  }, 60000);

  it("retains freshness across a new API instance without requeuing a completed catalogue", async () => {
    const { c, id } = await account();
    await jobs(3);
    await refreshCatalogue(id);
    vi.mocked(enqueue).mockClear();
    const spy = vi.spyOn(matching, "matchUser");
    const otherApp = await newApp();
    const otherClient = new Client(otherApp);
    otherClient.cookie = c.cookie;
    try {
      const result = await otherClient.req("GET", "/api/v1/feed?tab=explore");
      expect(result.body.total).toBe(3);
      expect(result.body.refresh.state).toBe("ready");
      expect(spy).not.toHaveBeenCalled();
      expect(enqueue).not.toHaveBeenCalled();
    } finally {
      await otherApp.close();
    }
  });

  it("matches an incoming job incrementally without invalidating the entire account", async () => {
    const { c, id } = await account();
    await jobs(3);
    await refreshCatalogue(id);
    const version = await matchingInputVersion(id);
    const first = (await c.req("GET", "/api/v1/feed?tab=explore")).body.refresh.revision;
    const [incoming] = await jobs(1, "incoming");
    await matching.matchVacancy(incoming!.id);
    await db.update(vacancies).set({ lastSeenAt: new Date() }).where(eq(vacancies.id, incoming!.id));
    expect(await matchingInputVersion(id)).toBe(version);
    vi.mocked(enqueue).mockClear();
    const spy = vi.spyOn(matching, "matchUser");
    const result = await c.req("GET", "/api/v1/feed?tab=explore");
    expect(result.body.total).toBe(4);
    expect(result.body.refresh.revision).not.toBe(first);
    expect(result.body.refresh.state).toBe("ready");
    expect(spy).not.toHaveBeenCalled();
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("preserves available jobs on failure and supports an authenticated CSRF-protected retry", async () => {
    const { c, id } = await account();
    await jobs(3);
    await matching.matchUser(id);
    vi.spyOn(matching, "matchUser").mockRejectedValueOnce(new Error("generated failure"));
    await expect(refreshCatalogue(id)).rejects.toThrow("generated failure");
    const result = await c.req("GET", "/api/v1/feed?tab=explore");
    expect(result.status).toBe(200);
    expect(result.body.total).toBe(3);
    expect(result.body.refresh.state).toBe("failed");
    const refused = await app.inject({ method: "POST", url: "/api/v1/feed/refresh", headers: { cookie: c.cookie } });
    expect(refused.statusCode).toBe(403);
    expect((await c.req("POST", "/api/v1/feed/refresh")).body.state).toBe("queued");
    await refreshCatalogue(id);
    expect((await c.req("GET", "/api/v1/feed/refresh")).body.state).toBe("ready");
  });

  it("reconciles profile changes made during a running refresh", async () => {
    const { c, id } = await account();
    await jobs(2);
    const entered = latch(),
      gate = latch();
    const original = matching.matchUser;
    const spy = vi.spyOn(matching, "matchUser").mockImplementationOnce(async (...args) => {
      entered.release();
      await gate.promise;
      return original(...args);
    });
    const work = refreshCatalogue(id);
    await entered.promise;
    await db
      .update(preferences)
      .set({ targetRoles: ["React developer"] })
      .where(eq(preferences.userId, id));
    await requestCatalogueRefresh(id);
    gate.release();
    await work;
    const row = await db.query.catalogueRefreshes.findFirst({ where: eq(catalogueRefreshes.userId, id) });
    expect(spy).toHaveBeenCalledTimes(2);
    expect(row?.state).toBe("ready");
    expect(row?.completedVersion).toBe(await matchingInputVersion(id));
    expect(row?.requestedVersion).toBe(row?.completedVersion);
    expect((await c.req("GET", "/api/v1/feed?tab=explore")).body.total).toBe(2);
  });

  it("recovers an expired lease and a durable request whose original dispatch failed", async () => {
    const { c, id } = await account();
    await jobs(2);
    await matching.matchUser(id);
    vi.mocked(enqueue).mockRejectedValueOnce(new Error("queue unavailable"));
    await requestCatalogueRefresh(id);
    await flushCatalogueDispatches();
    expect((await c.req("GET", "/api/v1/feed/refresh")).body.state).toBe("failed");
    vi.mocked(enqueue).mockClear();
    expect((await c.req("POST", "/api/v1/feed/refresh")).body.state).toBe("queued");
    await flushCatalogueDispatches();
    expect(enqueue).toHaveBeenCalledTimes(1);
    await db
      .update(catalogueRefreshes)
      .set({ enqueuedAt: new Date(0), state: "running", leaseToken: randomUUID(), leaseUntil: new Date(0) })
      .where(eq(catalogueRefreshes.userId, id));
    expect(await dispatchPendingCatalogues()).toBe(1);
    await flushCatalogueDispatches();
    await refreshCatalogue(id);
    expect((await c.req("GET", "/api/v1/feed/refresh")).body.state).toBe("ready");
  });

  it("keeps refresh status private and preserves saved decisions", async () => {
    const a = await account(),
      b = await account("private-status@example.com");
    await jobs(2);
    await refreshCatalogue(a.id);
    const [match] = await db.select().from(matches).where(eq(matches.userId, a.id));
    const version = await matchingInputVersion(a.id);
    await a.c.req("POST", `/api/v1/matches/${match!.id}/decision`, { decision: "save" });
    expect(await matchingInputVersion(a.id)).toBe(version);
    expect((await b.c.req("GET", `/api/v1/feed/refresh?userId=${a.id}`)).body.revision).toBeNull();
    expect((await new Client(app).req("GET", "/api/v1/feed/refresh")).status).toBe(401);
    await refreshCatalogue(a.id);
    expect((await a.c.req("GET", "/api/v1/feed?tab=saved")).body.items[0].match.id).toBe(match!.id);
  });

  it("fences a superseded worker before it can overwrite newer stored results", async () => {
    const { id } = await account();
    await jobs(2);
    const entered = latch(),
      gate = latch();
    const original = matching.matchUser;
    vi.spyOn(matching, "matchUser").mockImplementationOnce((userId, days, options) =>
      original(userId, days, {
        ...options,
        writeBatch: async (persist, count) => {
          entered.release();
          await gate.promise;
          await options!.writeBatch!(persist, count);
        },
      }),
    );
    const older = refreshCatalogue(id);
    // Attach the rejection handler before releasing the suspended worker.
    const rejected = expect(older).rejects.toThrow("Catalogue refresh lease lost");
    await entered.promise;
    await db
      .update(catalogueRefreshes)
      .set({ leaseUntil: new Date(0) })
      .where(eq(catalogueRefreshes.userId, id));
    try {
      await refreshCatalogue(id);
      const current = await db.select().from(matches).where(eq(matches.userId, id));
      expect(current).toHaveLength(2);
      gate.release();
      await rejected;
      expect(await db.select().from(matches).where(eq(matches.userId, id))).toEqual(current);
      expect((await db.query.catalogueRefreshes.findFirst({ where: eq(catalogueRefreshes.userId, id) }))?.state).toBe("ready");
    } finally {
      gate.release();
      await older.catch(() => undefined);
    }
  });

  it("includes active jobs whose importer timestamp is ahead of the database clock", async () => {
    const { c, id } = await account();
    await jobs(2);
    await db.execute(sql`update vacancies set last_seen_at = '2099-01-01 00:00:00.123456+00'`);
    const seeded = await c.req("GET", "/api/v1/feed?tab=explore");
    expect(seeded.body.items).toHaveLength(2);
    await refreshCatalogue(id);
    const complete = await c.req("GET", "/api/v1/feed?tab=explore");
    expect(complete.body.total).toBe(2);
    expect(complete.body.refresh.state).toBe("ready");
  });
});
