import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { config } from "../src/config.js";
import { db, sqlClient } from "../src/db/client.js";
import {
  aiBudgetDays,
  aiUsage,
  applications,
  connectedAccounts,
  documents,
  events,
  facts,
  interviews,
  listings,
  matches,
  pageViews,
  preferences,
  serviceCredentials,
  sessions,
  sources,
  usageMeters,
  users,
  vacancies,
  vacancyListings,
} from "../src/db/schema.js";
import type { App } from "../src/http/server.js";
import { stopQueue } from "../src/jobs/queue.js";
import { setSmsProvider, SmsError } from "../src/lib/sms.js";
import { buildAiReport, safeErrorKind } from "../src/modules/admin/ai-report.js";
import { sanitizeAuditDetails } from "../src/modules/admin/audit.js";
import { prorateCostItems } from "../src/modules/admin/cost-items.js";
import { buildCostsReport } from "../src/modules/admin/costs-report.js";
import { buildGrowthReport } from "../src/modules/admin/growth.js";
import { buildMarketplaceReport } from "../src/modules/admin/marketplace.js";
import { maskPhone } from "../src/modules/admin/user-detail.js";
import { startPhoneCode } from "../src/modules/auth/phone.js";
import { Client, newApp, ORIGIN, resetDb } from "./helpers.js";

let app: App;
beforeAll(async () => {
  app = await newApp();
});
beforeEach(async () => {
  await resetDb();
  await sqlClient`update analytics_meta set created_at = now() where key = 'traffic'`;
  setSmsProvider(undefined);
});
afterAll(async () => {
  setSmsProvider(undefined);
  await app.close();
  await stopQueue();
  await sqlClient.end();
});

async function account(role: "admin" | "candidate" = "candidate") {
  const client = new Client(app);
  const email = `${randomUUID()}@example.com`;
  const res = await client.req("POST", "/api/v1/auth/register", { email, password: "Admin-insights-test-42!", locale: "en" });
  expect(res.status).toBe(201);
  const [user] = await db.update(users).set({ role }).where(eq(users.email, email)).returning();
  return { client, user: user! };
}

const FORBIDDEN_KEYS = new Set([
  "passwordHash",
  "password_hash",
  "tokenHash",
  "token_hash",
  "refreshToken",
  "refresh_token",
  "accessToken",
  "access_token",
  "secret",
  "textContent",
  "text_content",
  "userAgent",
  "user_agent",
  "codeHash",
  "code_hash",
]);

function collectObjectKeys(value: unknown, keys = new Set<string>()): Set<string> {
  if (Array.isArray(value)) {
    for (const item of value) collectObjectKeys(item, keys);
  } else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      keys.add(k);
      collectObjectKeys(v, keys);
    }
  }
  return keys;
}

describe("admin insights pure math and helpers", () => {
  it("prorates monthly, yearly, one-time, endsOn and UZS items cleanly across boundaries", () => {
    const rate = 12_500;
    const result = prorateCostItems(
      [
        // Crosses Jan (31 days -> $10/day) and Feb 2024 leap year (29 days -> 310/29/day)
        {
          category: "hosting",
          amountMicros: 310_000_000,
          currency: "USD",
          period: "monthly",
          startsOn: "2024-01-30",
          endsOn: "2024-02-01",
        },
        // Yearly leap year 2024 (366 days)
        {
          category: "domain",
          amountMicros: 366_000_000,
          currency: "USD",
          period: "yearly",
          startsOn: "2024-01-01",
          endsOn: null,
        },
        // One-time UZS on Feb 2 only: 125,000 UZS / 12,500 = $10
        {
          category: "tools",
          amountMicros: 125_000_000_000,
          currency: "UZS",
          period: "one_time",
          startsOn: "2024-02-02",
          endsOn: null,
        },
      ],
      ["2024-01-31", "2024-02-01", "2024-02-02"],
      rate,
    );

    expect(result.daily.get("2024-01-31")).toBeCloseTo(10 + 1, 6);
    expect(result.daily.get("2024-02-01")).toBeCloseTo(310 / 29 + 1, 6);
    // Feb 02 is after endsOn for monthly item, plus one-time UZS = $10 + $1 yearly
    expect(result.daily.get("2024-02-02")).toBeCloseTo(1 + 10, 6);
    expect(result.byCategory.get("hosting")).toBeCloseTo(10 + 310 / 29, 6);
    expect(result.byCategory.get("domain")).toBeCloseTo(3, 6);
    expect(result.byCategory.get("tools")).toBeCloseTo(10, 6);
  });

  it("masks phone numbers, sanitizes AI error kinds and whitelists audit details", () => {
    expect(maskPhone("+998901231234")).toBe("+998 ** *** 12 34");
    expect(maskPhone(null)).toBeNull();
    expect(safeErrorKind("rate_limited: full secret trace https://x")).toBe("rate_limited");
    expect(safeErrorKind("weird message with spaces")).toBe("other");
    expect(safeErrorKind(null)).toBe("unknown");
    expect(sanitizeAuditDetails({ handle: "devjobs", secret: "nope", token: "nope", enabled: true })).toEqual({
      handle: "devjobs",
      enabled: true,
    });
  });
});

describe("admin insights access control, CSRF and sensitive-data scan", () => {
  it("enforces auth, live admin role and CSRF headers across all new endpoints", async () => {
    const guest = new Client(app);
    const candidate = await account("candidate");
    const admin = await account("admin");

    const endpoints = [
      "/api/v1/admin/costs",
      "/api/v1/admin/cost-items",
      "/api/v1/admin/ai",
      "/api/v1/admin/growth",
      "/api/v1/admin/marketplace",
      "/api/v1/admin/system",
      "/api/v1/admin/audit",
      `/api/v1/admin/users/${candidate.user.id}/detail`,
    ];

    for (const url of endpoints) {
      expect((await guest.req("GET", url)).status, `guest ${url}`).toBe(401);
      expect((await candidate.client.req("GET", url)).status, `candidate ${url}`).toBe(403);
      const ok = await admin.client.req("GET", url);
      expect(ok.status, `admin ${url}: ${JSON.stringify(ok.body)}`).toBe(200);
      expect(ok.headers["cache-control"]).toBe("no-store");
    }

    // Write endpoints must reject requests missing x-requested-with CSRF header
    const noCsrf = await app.inject({
      method: "POST",
      url: "/api/v1/admin/cost-items",
      headers: { origin: ORIGIN, cookie: admin.client.cookie, "content-type": "application/json" },
      payload: JSON.stringify({
        name: "No CSRF",
        category: "hosting",
        amount: 5,
        currency: "USD",
        period: "monthly",
        startsOn: "2026-09-01",
      }),
    });
    expect(noCsrf.statusCode).toBe(403);
  });

  it("never exposes planted secrets, raw UAs, CV/fact/material text, raw AI errors or full phones", async () => {
    const admin = await account("admin");
    const { user: target } = await account("candidate");
    const plantedPhone = "+998901234567";
    await db
      .update(users)
      .set({
        phone: plantedPhone,
        passwordHash: "secret_pw_hash_value_999",
        googleSub: "secret_google_sub_value_999",
      })
      .where(eq(users.id, target.id));

    await db.insert(sessions).values({
      userId: target.id,
      tokenHash: "secret_token_hash_value_999",
      method: "password",
      userAgent: "Mozilla/5.0 CustomRawAgent/9.9 (SecretBuild)",
      expiresAt: new Date(Date.now() + 86_400_000),
    });

    await db.insert(connectedAccounts).values({
      userId: target.id,
      provider: "google",
      accountEmail: "gmail-target@example.com",
      scopes: ["https://www.googleapis.com/auth/gmail.send"],
      refreshToken: "secret_oauth_refresh_999",
      accessToken: "secret_oauth_access_999",
      status: "active",
    });

    await db.insert(serviceCredentials).values({
      name: "hh_test_cred",
      secret: "secret_hh_credential_999",
    });

    const [doc] = await db
      .insert(documents)
      .values({
        userId: target.id,
        kind: "cv_original",
        filename: "cv.pdf",
        mimeType: "application/pdf",
        sizeBytes: 2048,
        storageKey: "secret/storage/key",
        textContent: "SUPER_PRIVATE_CV_TEXT_999",
        status: "processed",
      })
      .returning();

    await db.insert(facts).values({
      userId: target.id,
      kind: "skill",
      text: "SUPER_PRIVATE_FACT_TEXT_999",
      source: "cv",
      status: "confirmed",
      documentId: doc!.id,
    });

    const [src] = await db.insert(sources).values({ kind: "telegram_channel", handle: "safe_channel" }).returning();
    const [vac] = await db
      .insert(vacancies)
      .values({
        title: "Engineer",
        fingerprint: `fp-${randomUUID()}`,
        searchText: "engineer",
      })
      .returning();

    await db.insert(applications).values({
      userId: target.id,
      vacancyId: vac!.id,
      channel: "email",
      target: "hr@example.com",
      status: "prepared",
      language: "en",
      materials: {
        cv: {
          fullName: "Candidate",
          headline: null,
          contacts: [],
          summary: null,
          experience: [],
          education: [],
          skills: [],
          languages: [],
          certificates: [],
        },
        message: { subject: "Hi", body: "SUPER_PRIVATE_COVER_LETTER_999" },
        answers: [],
        editedByCandidate: false,
      },
    });

    await db.insert(aiUsage).values({
      userId: target.id,
      task: "extract",
      scope: "candidate",
      provider: "gemini",
      model: "gemini-2.5-flash",
      ok: false,
      error: "provider_timeout: SUPER_PRIVATE_AI_ERROR_999",
      latencyMs: 500,
    });

    await db.insert(events).values({
      userId: admin.user.id,
      actor: "admin",
      type: "admin.source_added",
      entityType: "source",
      entityId: src!.id,
      data: { handle: "safe_channel", rawSecretLeak: "SUPER_PRIVATE_EVENT_PAYLOAD_999" },
    });

    const urls = [
      "/api/v1/admin/overview",
      "/api/v1/admin/analytics",
      "/api/v1/admin/costs",
      "/api/v1/admin/cost-items",
      "/api/v1/admin/ai",
      "/api/v1/admin/growth",
      "/api/v1/admin/marketplace",
      "/api/v1/admin/system",
      "/api/v1/admin/audit",
      "/api/v1/admin/directory",
      `/api/v1/admin/users/${target.id}/detail`,
      "/api/v1/admin/sources",
      "/api/v1/admin/listings",
      "/api/v1/admin/channels",
    ];

    const plantedValues = [
      "secret_pw_hash_value_999",
      "secret_google_sub_value_999",
      "secret_token_hash_value_999",
      "CustomRawAgent",
      "SecretBuild",
      "secret_oauth_refresh_999",
      "secret_oauth_access_999",
      "secret_hh_credential_999",
      "SUPER_PRIVATE_CV_TEXT_999",
      "SUPER_PRIVATE_FACT_TEXT_999",
      "SUPER_PRIVATE_COVER_LETTER_999",
      "SUPER_PRIVATE_AI_ERROR_999",
      "SUPER_PRIVATE_EVENT_PAYLOAD_999",
      plantedPhone,
      "901234567",
    ];

    let detailBody: Record<string, any> = {};
    for (const url of urls) {
      const res = await admin.client.req("GET", url);
      expect(res.status, `GET ${url}`).toBe(200);
      const serialized = JSON.stringify(res.body);
      for (const secretVal of plantedValues) {
        expect(serialized, `secret ${secretVal} leaked in ${url}`).not.toContain(secretVal);
      }
      const keys = collectObjectKeys(res.body);
      for (const badKey of FORBIDDEN_KEYS) {
        expect(keys.has(badKey), `forbidden key ${badKey} present in ${url}`).toBe(false);
      }
      if (url.endsWith("/detail")) detailBody = res.body;
    }

    // Verify expected safe masked/sanitized data & audit event
    expect(detailBody.account.phoneMasked).toBe("+998 ** *** 45 67");
    expect(detailBody.profile.documents.total).toBe(1);
    expect(detailBody.profile.documents.bytes).toBe(2048);

    const aiRes = await admin.client.req("GET", "/api/v1/admin/ai");
    expect(aiRes.body.errorKinds).toEqual([{ kind: "provider_timeout", count: 1 }]);

    const auditRes = await admin.client.req("GET", "/api/v1/admin/audit");
    const viewed = auditRes.body.items.find((e: any) => e.type === "admin.user_viewed");
    expect(viewed).toBeTruthy();
    expect(viewed.entityId).toBe(target.id);
    const added = auditRes.body.items.find((e: any) => e.type === "admin.source_added");
    expect(added.details).toEqual({ handle: "safe_channel" });
  });
});

describe("cost items CRUD, SMS ledger and costs report", () => {
  it("records SMS usage without phone/code, respects SMS_PRICE_UZS and manages cost items with audit", async () => {
    const admin = await account("admin");
    const prevPrice = config.SMS_PRICE_UZS;
    try {
      // Unpriced SMS send + failed SMS send
      config.SMS_PRICE_UZS = 0;
      setSmsProvider({
        name: "test-sms",
        async send() {},
      });
      await startPhoneCode("+998901112233", "login", null, new Date("2026-09-30T08:00:00Z"));

      setSmsProvider({
        name: "test-sms",
        async send() {
          throw new SmsError("gateway down");
        },
      });
      await expect(startPhoneCode("+998904445566", "login", null, new Date("2026-09-30T08:01:00Z"))).rejects.toThrow();

      const meters = await db.select().from(usageMeters);
      expect(meters).toHaveLength(2);
      expect(meters.map((m) => m.ok).sort()).toEqual([false, true]);
      expect(meters.every((m) => m.unitPriceMicros === null)).toBe(true);
      expect(JSON.stringify(meters)).not.toContain("901112233");

      // Report when unpriced
      const unpricedReport = await buildCostsReport(7, new Date("2026-09-30T09:00:00Z"));
      expect(unpricedReport.sms.sent).toBe(1);
      expect(unpricedReport.sms.failed).toBe(1);
      expect(unpricedReport.sms.unpricedUnits).toBe(1);
      expect(unpricedReport.sms.usd).toBeNull();

      // Now priced SMS send at 126 UZS -> with USD_UZS_RATE 12600 = $0.01
      config.SMS_PRICE_UZS = 126;
      setSmsProvider({
        name: "test-sms",
        async send() {},
      });
      await startPhoneCode("+998907778899", "login", null, new Date("2026-09-30T08:02:00Z"));
      const pricedReport = await buildCostsReport(7, new Date("2026-09-30T09:00:00Z"));
      expect(pricedReport.sms.pricedUnits).toBe(1);
      expect(pricedReport.sms.usd).toBeCloseTo(126 / config.USD_UZS_RATE, 6);
    } finally {
      config.SMS_PRICE_UZS = prevPrice;
    }

    // Cost items CRUD + validation
    expect(
      (
        await admin.client.req("POST", "/api/v1/admin/cost-items", {
          name: "Bad dates",
          category: "hosting",
          amount: 20,
          currency: "USD",
          period: "monthly",
          startsOn: "2026-09-20",
          endsOn: "2026-09-10",
        })
      ).status,
    ).toBe(400);

    expect(
      (
        await admin.client.req("POST", "/api/v1/admin/cost-items", {
          name: "Invalid cal",
          category: "hosting",
          amount: 20,
          currency: "USD",
          period: "monthly",
          startsOn: "2026-02-30",
        })
      ).status,
    ).toBe(400);

    const created = await admin.client.req("POST", "/api/v1/admin/cost-items", {
      name: "Railway Web",
      category: "hosting",
      amount: 30,
      currency: "USD",
      period: "monthly",
      startsOn: "2026-09-01",
    });
    expect(created.status).toBe(201);
    const id = created.body.item.id;

    const updated = await admin.client.req("PATCH", `/api/v1/admin/cost-items/${id}`, {
      amount: 60,
    });
    expect(updated.status).toBe(200);
    expect(updated.body.item.amount).toBe(60);

    const listed = await admin.client.req("GET", "/api/v1/admin/cost-items");
    expect(listed.body.items).toHaveLength(1);

    const del = await admin.client.req("DELETE", `/api/v1/admin/cost-items/${id}`);
    expect(del.status).toBe(204);
    expect((await admin.client.req("GET", "/api/v1/admin/cost-items")).body.items).toHaveLength(0);

    const audit = await admin.client.req("GET", "/api/v1/admin/audit");
    expect(audit.status, JSON.stringify(audit.body)).toBe(200);
    expect(audit.body.items.map((x: any) => x.type)).toEqual(
      expect.arrayContaining(["admin.cost_item_added", "admin.cost_item_updated", "admin.cost_item_deleted"]),
    );
  });
});

describe("AI, growth, marketplace, system and directory reports", () => {
  it("computes AI latency percentiles, token splits, budget history and error kinds", async () => {
    const now = new Date("2026-09-30T10:00:00Z");
    const { user } = await account("candidate");
    await db.insert(aiUsage).values([
      {
        userId: user.id,
        task: "extract",
        scope: "ingestion",
        provider: "gemini",
        model: "gemini-2.5-flash",
        inputTokens: 1000,
        cachedInputTokens: 400,
        visibleOutputTokens: 100,
        thinkingTokens: 50,
        outputTokens: 150,
        usageKnown: true,
        latencyMs: 100,
        reason: "initial",
        version: "v2",
        ok: true,
        createdAt: new Date("2026-09-29T10:00:00Z"),
      },
      {
        userId: user.id,
        task: "extract",
        scope: "ingestion",
        provider: "gemini",
        model: "gemini-2.5-flash",
        inputTokens: 500,
        outputTokens: 50,
        usageKnown: true,
        latencyMs: 300,
        ok: true,
        createdAt: new Date("2026-09-29T11:00:00Z"),
      },
      {
        userId: user.id,
        task: "cover_letter",
        scope: "candidate",
        provider: "gemini",
        model: "gemini-2.5-flash",
        inputTokens: 200,
        outputTokens: 100,
        usageKnown: false,
        latencyMs: 200,
        ok: false,
        error: "budget_exceeded: secret quota note",
        createdAt: new Date("2026-09-30T08:00:00Z"),
      },
    ]);
    await db.insert(aiBudgetDays).values({
      key: "ingestion:2026-09-29",
      day: "2026-09-29",
      scope: "ingestion",
      chargedMicros: 500_000,
      reservedMicros: 0,
    });

    const ai = await buildAiReport(7, now);
    expect(ai.summary.calls).toBe(3);
    expect(ai.summary.failures).toBe(1);
    expect(ai.summary.cachedInputTokens).toBe(400);
    expect(ai.summary.visibleOutputTokens).toBe(100);
    expect(ai.summary.thinkingTokens).toBe(50);
    expect(ai.summary.unknownUsage).toBe(1);
    expect(ai.summary.p50LatencyMs).toBe(200);
    expect("maxLatencyMs" in ai.summary).toBe(false);
    expect(ai.byTaskModel.find((r) => r.task === "extract")?.maxLatencyMs).toBe(300);
    expect(ai.errorKinds).toEqual([{ kind: "budget_exceeded", count: 1 }]);
    expect(JSON.stringify(ai)).not.toContain("secret quota note");

    const costs = await buildCostsReport(7, now);
    expect(costs.budgetHits.budgetExceededErrors).toBe(1);
    expect(costs.budgetHistory).toEqual(
      expect.arrayContaining([expect.objectContaining({ day: "2026-09-29", scope: "ingestion", chargedUsd: 0.5 })]),
    );
    expect(costs.topCandidates[0]?.userId).toBe(user.id);
  });

  it("computes cohort funnel, signup mix, DAU/MAU and retention in Tashkent TZ", async () => {
    const now = new Date("2026-09-30T10:00:00Z"); // Wed Sept 30 2026 (15:00 Tashkent)
    const week0 = new Date("2026-09-14T05:00:00Z"); // Mon Sept 14 2026
    const week1 = new Date("2026-09-21T05:00:00Z"); // Mon Sept 21 2026
    await sqlClient`update analytics_meta set created_at = ${week0.toISOString()}::timestamptz where key = 'traffic'`;

    const [u1, u2] = await db
      .insert(users)
      .values([
        { displayName: "Funnel One", onboardingStep: "done", locale: "uz", createdAt: new Date("2026-09-29T05:00:00Z") },
        { displayName: "Ret Cohort", onboardingStep: "cv", locale: "ru", createdAt: week0 },
      ])
      .returning();

    const [doc] = await db
      .insert(documents)
      .values({
        userId: u1!.id,
        kind: "cv_original",
        filename: "r.pdf",
        mimeType: "application/pdf",
        sizeBytes: 100,
        storageKey: "k",
        status: "processed",
      })
      .returning();
    await db.insert(facts).values({ userId: u1!.id, kind: "skill", text: "TS", source: "cv", status: "confirmed", documentId: doc!.id });
    await db.insert(preferences).values({ userId: u1!.id, targetRoles: ["Dev"] });
    const [vac] = await db
      .insert(vacancies)
      .values({ title: "Dev", fingerprint: `fp-${randomUUID()}`, searchText: "dev" })
      .returning();
    const [m] = await db
      .insert(matches)
      .values({ userId: u1!.id, vacancyId: vac!.id, score: 85, level: "strong", decision: "apply" })
      .returning();
    await db.insert(applications).values({
      userId: u1!.id,
      vacancyId: vac!.id,
      matchId: m!.id,
      channel: "email",
      target: "hr@co.uz",
      status: "submitted",
      submittedAt: now,
      language: "en",
    });
    await db.insert(interviews).values({
      userId: u1!.id,
      vacancyId: vac!.id,
      title: "Tech",
      startsAt: now,
      status: "done",
      outcome: "offer",
    });
    await db.insert(events).values([
      {
        userId: u1!.id,
        actor: "candidate",
        type: "account.created",
        data: { method: "telegram" },
        createdAt: new Date("2026-09-29T05:00:00Z"),
      },
      { userId: u1!.id, actor: "candidate", type: "auth.login", data: { method: "phone" }, createdAt: new Date(now.getTime() - 1000) },
      { userId: u2!.id, actor: "candidate", type: "account.created", data: { method: "email" }, createdAt: week0 },
      { userId: u2!.id, actor: "candidate", type: "auth.login", data: { method: "password" }, createdAt: week1 },
    ]);
    await db
      .insert(pageViews)
      .values([{ id: randomUUID(), sessionId: randomUUID(), userId: u1!.id, page: "jobs", createdAt: new Date(now.getTime() - 1000) }]);

    const g = await buildGrowthReport(7, now);
    const stepMap = Object.fromEntries(g.funnel.map((s) => [s.step, s.count]));
    expect(stepMap).toMatchObject({
      registered: 1,
      uploaded_cv: 1,
      confirmed_facts: 1,
      set_preferences: 1,
      onboarding_done: 1,
      first_decision: 1,
      application_started: 1,
      application_submitted: 1,
      interview: 1,
      offer: 1,
    });
    expect(g.signupMethods).toEqual([{ name: "telegram", count: 1 }]);
    expect(g.loginMethods).toEqual([{ name: "phone", count: 1 }]);
    expect(g.activeSeries.at(-1)).toMatchObject({ dau: 1, mau: 2 });
    const week0Cohort = g.retention.find((r) => r.cohortWeek === "2026-09-14");
    expect(week0Cohort).toBeTruthy();
    expect(week0Cohort!.weeks[0]).toBe(100);
    expect(week0Cohort!.weeks[1]).toBe(100);
    expect(week0Cohort!.weeks[2]).toBe(0);
  });

  it("computes marketplace breakdowns and directory filters/sort", async () => {
    const admin = await account("admin");
    const { user: uLow } = await account("candidate");
    const { user: uHigh } = await account("candidate");
    await db.update(users).set({ onboardingStep: "done", paused: true, locale: "ru" }).where(eq(users.id, uHigh.id));
    await db.insert(connectedAccounts).values({
      userId: uHigh.id,
      provider: "google",
      accountEmail: "g@example.com",
      refreshToken: "r",
      status: "needs_reconnect",
    });

    await db.insert(aiUsage).values({
      userId: uHigh.id,
      task: "cover_letter",
      provider: "gemini",
      model: "gemini-2.5-flash",
      inputTokens: 1000,
      outputTokens: 500,
      ok: true,
    });

    const [srcHh] = await db.insert(sources).values({ kind: "hh", handle: "hh_uz" }).returning();
    const [l1, l2] = await db
      .insert(listings)
      .values([
        { sourceId: srcHh!.id, externalId: "1", status: "extracted" },
        { sourceId: srcHh!.id, externalId: "2", status: "extracted" },
      ])
      .returning();
    const [vac] = await db
      .insert(vacancies)
      .values({
        market: "uz",
        title: "Backend Dev",
        city: "Tashkent",
        salaryMin: 1000,
        salaryCurrency: "USD",
        workFormat: "remote",
        schedule: "full_time",
        postLanguage: "en",
        extractedBy: "gemini",
        fingerprint: `fp-${randomUUID()}`,
        searchText: "backend",
      })
      .returning();
    await db.insert(vacancyListings).values([
      { vacancyId: vac!.id, listingId: l1!.id, createdAt: new Date(Date.now() - 60_000) },
      { vacancyId: vac!.id, listingId: l2!.id, createdAt: new Date() },
    ]);

    const mkt = await buildMarketplaceReport(7);
    expect(mkt.vacancies.salaryDisclosedPct).toBe(100);
    expect(mkt.vacancies.merged).toBe(1);
    expect(mkt.vacancies.newDaily.reduce((s, d) => s + d.hh, 0)).toBe(1);

    // Directory filter + cost sort
    const filtered = await admin.client.req("GET", "/api/v1/admin/directory?step=done&gmail=needs_reconnect&paused=paused&sort=cost");
    expect(filtered.status).toBe(200);
    expect(filtered.body.total).toBe(1);
    expect(filtered.body.items[0].id).toBe(uHigh.id);
    expect(filtered.body.items[0].costUsd).toBeGreaterThan(0);

    const sys = await admin.client.req("GET", "/api/v1/admin/system");
    expect(sys.status).toBe(200);
    expect(sys.body.http.length).toBeGreaterThan(0);
    expect(uLow.id).not.toBe(uHigh.id);
  });
});
