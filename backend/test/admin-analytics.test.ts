import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, sqlClient } from "../src/db/client.js";
import { aiUsage, pageViews, users } from "../src/db/schema.js";
import type { App } from "../src/http/server.js";
import { analytics } from "../src/modules/admin/analytics.js";
import { purgeOldTraffic } from "../src/modules/admin/traffic.js";
import { stopQueue } from "../src/jobs/queue.js";
import { Client, newApp, resetDb } from "./helpers.js";

let app: App;
beforeAll(async () => {
  app = await newApp();
});
beforeEach(async () => {
  await resetDb();
  await sqlClient`update analytics_meta set created_at=now() where key='traffic'`;
});
afterAll(async () => {
  await app.close();
  await stopQueue();
  await sqlClient.end();
});

async function account(role: "admin" | "candidate" = "candidate") {
  const client = new Client(app);
  const email = `${randomUUID()}@example.com`;
  const response = await client.req("POST", "/api/v1/auth/register", { email, password: "Admin-analytics-test-42!", locale: "en" });
  expect(response.status).toBe(201);
  const [user] = await db.update(users).set({ role }).where(eq(users.email, email)).returning();
  return { client, user: user! };
}

describe("admin analytics access and directory", () => {
  it("requires a live admin role on every report", async () => {
    const guest = new Client(app);
    const candidate = await account();
    const admin = await account("admin");
    for (const endpoint of ["analytics", "directory", "sources"]) {
      expect((await guest.req("GET", `/api/v1/admin/${endpoint}`)).status).toBe(401);
      expect((await candidate.client.req("GET", `/api/v1/admin/${endpoint}`)).status).toBe(403);
      expect((await admin.client.req("GET", `/api/v1/admin/${endpoint}`)).status).toBe(200);
    }
    await db.update(users).set({ role: "candidate" }).where(eq(users.id, admin.user.id));
    expect((await admin.client.req("GET", "/api/v1/admin/analytics")).status).toBe(403);
  });

  it("validates report windows and escapes directory wildcards without exposing secrets", async () => {
    const { client } = await account("admin");
    const { user } = await account();
    await db.update(users).set({ displayName: "A%_person" }).where(eq(users.id, user.id));
    for (const days of [0, 2, 91, "bad"]) expect((await client.req("GET", `/api/v1/admin/analytics?days=${days}`)).status).toBe(400);
    expect((await client.req("GET", "/api/v1/admin/analytics?days=1")).status).toBe(200);
    const report = await client.req("GET", "/api/v1/admin/analytics?days=7");
    expect(report.body.daily).toHaveLength(7);
    const directory = await client.req("GET", "/api/v1/admin/directory?q=%25_");
    expect(directory.status).toBe(200);
    expect(directory.body.total).toBe(1);
    expect(directory.body.items[0].id).toBe(user.id);
    expect(Object.keys(directory.body.items[0]).sort()).toEqual(
      [
        "id",
        "email",
        "displayName",
        "telegramUsername",
        "locale",
        "role",
        "onboardingStep",
        "paused",
        "createdAt",
        "lastSeenAt",
        "tokens",
        "costUsd",
        "applications",
        "matches",
        "methods",
      ].sort(),
    );
    expect((await client.req("GET", "/api/v1/admin/directory?page=0")).status).toBe(400);
  });
});

describe("first-party traffic", () => {
  it("deduplicates event IDs and trusts only the authenticated account", async () => {
    const { client, user } = await account();
    const body = { id: randomUUID(), sessionId: randomUUID(), page: "jobs" };
    for (let i = 0; i < 2; i++) expect((await client.req("POST", "/api/v1/analytics/page-view", body)).status).toBe(202);
    const rows = await db.select().from(pageViews);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.userId).toBe(user.id);
    expect((await client.req("POST", "/api/v1/analytics/page-view", { ...body, id: randomUUID(), userId: randomUUID() })).status).toBe(400);
    expect((await client.req("POST", "/api/v1/analytics/page-view", { ...body, page: "/jobs/secret?token=secret" })).status).toBe(400);
  });

  it("excludes admins, known bots and browser privacy signals", async () => {
    const admin = await account("admin");
    const guest = new Client(app);
    const body = () => ({ id: randomUUID(), sessionId: randomUUID(), page: "home" });
    expect((await admin.client.req("POST", "/api/v1/analytics/page-view", body())).body.accepted).toBe(false);
    const privacyHeaders: Record<string, string>[] = [{ dnt: "1" }, { "sec-gpc": "1" }, { "user-agent": "Googlebot" }];
    for (const headers of privacyHeaders) {
      expect((await guest.req("POST", "/api/v1/analytics/page-view", body(), headers)).body.accepted).toBe(false);
    }
    expect(await db.select().from(pageViews)).toHaveLength(0);
    const crossOrigin = await app.inject({
      method: "POST",
      url: "/api/v1/analytics/page-view",
      headers: { origin: "https://untrusted.example", "content-type": "application/json" },
      payload: body(),
    });
    expect(crossOrigin.statusCode).toBe(403);
  });

  it("deletes raw traffic older than 90 days", async () => {
    await db.insert(pageViews).values([
      { id: randomUUID(), sessionId: randomUUID(), page: "home", createdAt: new Date(Date.now() - 91 * 86400000) },
      { id: randomUUID(), sessionId: randomUUID(), page: "home" },
    ]);
    await purgeOldTraffic();
    expect(await db.select().from(pageViews)).toHaveLength(1);
  });
});

describe("report math", () => {
  it("marks traffic before collection as unavailable rather than zero", async () => {
    const report = await analytics(7);
    expect(report.daily[0]?.visits).toBeNull();
    expect(report.daily[0]?.pageViews).toBeNull();
    expect(report.daily.at(-1)?.visits).toBe(0);
    expect(report.daily[0]?.registrations).toBe(0);
  });
  it("uses Tashkent calendar boundaries, fills missing days and keeps unknown costs explicit", async () => {
    const now = new Date("2026-09-30T08:00:00Z");
    const start = new Date("2026-09-23T19:00:00Z");
    await sqlClient`update analytics_meta set created_at=${start.toISOString()}::timestamptz where key='traffic'`;
    const [candidate, admin, old] = await db
      .insert(users)
      .values([
        { displayName: "Candidate", createdAt: start, onboardingStep: "done" },
        { displayName: "Admin", role: "admin", createdAt: start },
        { displayName: "Earlier", createdAt: new Date(start.getTime() - 1) },
      ])
      .returning();
    const sessionId = randomUUID();
    await db.insert(pageViews).values([
      { id: randomUUID(), sessionId, userId: candidate!.id, page: "home", createdAt: start },
      { id: randomUUID(), sessionId, userId: candidate!.id, page: "jobs", createdAt: new Date("2026-09-24T19:00:00Z") },
      { id: randomUUID(), sessionId: randomUUID(), userId: admin!.id, page: "today", createdAt: start },
      { id: randomUUID(), sessionId: randomUUID(), userId: old!.id, page: "home", createdAt: new Date(start.getTime() - 1) },
      { id: randomUUID(), sessionId: randomUUID(), page: "home", createdAt: now },
    ]);
    await db.insert(aiUsage).values([
      { task: "extract", provider: "gemini", model: "gemini-2.5-flash", inputTokens: 1000, outputTokens: 100, ok: true, createdAt: start },
      { task: "extract", provider: "custom", model: "unknown-model", inputTokens: 7, outputTokens: 3, ok: true, createdAt: start },
      { task: "extract", provider: "gemini", model: "gemini-2.5-flash", ok: false, error: "private error", createdAt: start },
    ]);
    const result = await analytics(7, now);
    expect(result.from).toBe(start.toISOString());
    expect(result.current.users).toBe(2);
    expect(result.period).toMatchObject({ visits: 1, pageViews: 2, activeAccounts: 1, registrations: 1, cohortComplete: 1 });
    expect(result.daily).toHaveLength(7);
    expect(result.daily[0]).toMatchObject({
      date: "2026-09-24",
      visits: 1,
      registrations: 1,
      calls: 3,
      failures: 1,
      inputTokens: 1007,
      outputTokens: 103,
    });
    expect(result.daily[1]?.visits).toBe(1);
    expect(result.daily[2]?.visits).toBe(0);
    expect(result.estimatedCostUsd).toBeCloseTo(0.00055);
    expect(result.unpricedModels).toEqual(["unknown-model"]);
    expect(JSON.stringify(result)).not.toContain("private error");
  });
});
