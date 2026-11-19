/**
 * Hiring side v2, milestone H0 (HIRING_PLAN.md): per-company limits in one place, the employer AI budget scope with a
 * per-company cap, the EMPLOYER_AI switch and the company's working language. The assistant's text helpers are in
 * employer-assistant.test.ts; private notes leaving with the CV are in employer-submissions.test.ts.
 */
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { budgetLimits } from "../src/ai/budget.js";
import { AiError, generateObject, setAiProvider, type AiProvider } from "../src/ai/index.js";
import type { GenerateObjectRequest } from "../src/ai/types.js";
import { config } from "../src/config.js";
import { db, sqlClient } from "../src/db/client.js";
import { aiBudgetDays, aiUsage, companies, companyMembers, events, users } from "../src/db/schema.js";
import type { App } from "../src/http/server.js";
import { stopQueue } from "../src/jobs/queue.js";
import { employerAiAvailable, generateForCompany } from "../src/modules/employers/assistant/ai.js";
import { defaultLimits, limitsFor, mergeOverrides, overridesOf } from "../src/modules/employers/limits.js";
import { Client, newApp, resetDb } from "./helpers.js";

let app: App;
const saved = {
  enforced: config.AI_BUDGET_ENFORCED,
  employerAi: config.EMPLOYER_AI,
  employerDaily: config.AI_EMPLOYER_DAILY_USD,
  companyDaily: config.AI_COMPANY_DAILY_USD,
  added: config.EMPLOYER_ADDED_PER_DAY,
  unverified: config.EMPLOYER_MAX_ACTIVE_UNVERIFIED,
  verified: config.EMPLOYER_MAX_ACTIVE_VERIFIED,
  review: config.EMPLOYER_REVIEW_UNVERIFIED,
};
beforeAll(async () => {
  app = await newApp();
});
beforeEach(async () => {
  config.EMPLOYER_SIDE = "on";
  config.EMPLOYER_REVIEW_UNVERIFIED = true;
  config.EMPLOYER_MAX_ACTIVE_UNVERIFIED = 3;
  config.EMPLOYER_MAX_ACTIVE_VERIFIED = 20;
  config.AI_EMPLOYER_DAILY_USD = 5;
  config.AI_COMPANY_DAILY_USD = 1;
  config.EMPLOYER_ADDED_PER_DAY = 50;
  setAiProvider(null);
  await resetDb();
});
afterEach(() => {
  config.AI_BUDGET_ENFORCED = saved.enforced;
  config.EMPLOYER_AI = saved.employerAi;
  setAiProvider(null);
});
afterAll(async () => {
  config.EMPLOYER_SIDE = "off";
  Object.assign(config, {
    AI_EMPLOYER_DAILY_USD: saved.employerDaily,
    AI_COMPANY_DAILY_USD: saved.companyDaily,
    EMPLOYER_ADDED_PER_DAY: saved.added,
    EMPLOYER_MAX_ACTIVE_UNVERIFIED: saved.unverified,
    EMPLOYER_MAX_ACTIVE_VERIFIED: saved.verified,
    EMPLOYER_REVIEW_UNVERIFIED: saved.review,
  });
  await app.close();
  await stopQueue();
  await sqlClient.end();
});

const E = "/api/v1/employer";
const A = "/api/v1/admin";
const PASSWORD = "Hiring-foundations-test-42!";

const CONTENT = {
  title: "Buxgalter",
  description: "Oila Market do‘konlar tarmog‘iga tajribali buxgalter kerak. Birlamchi hujjatlar, 1C da hisob yuritish va oylik hisobotlar.",
  responsibilities: ["1C da hisob yuritish", "Oylik hisobotlarni tayyorlash"],
  requirements: ["2 yil tajriba", "1C va Excel"],
  skills: ["1C", "Excel"],
  salaryMin: 7_000_000,
  salaryMax: 9_000_000,
  salaryCurrency: "UZS",
  salaryPeriod: "month",
  city: "Toshkent",
  workFormat: "office",
  extraContacts: [{ type: "phone", value: "+998 90 123 45 67" }],
};

async function account(locale: "uz" | "ru" | "en" = "en", role: "candidate" | "admin" = "candidate") {
  const client = new Client(app);
  const email = `${randomUUID()}@example.com`;
  const res = await client.req("POST", "/api/v1/auth/register", { email, password: PASSWORD, locale });
  expect(res.status).toBe(201);
  const [user] = await db.update(users).set({ role }).where(eq(users.email, email)).returning();
  return { client, user: user! };
}

async function companyOf(locale: "uz" | "ru" | "en" = "en", extra: Record<string, unknown> = {}) {
  const owner = await account(locale);
  const r = await owner.client.req("POST", `${E}/companies`, { name: "Oila Market", kind: "company", ...extra });
  expect(r.status).toBe(201);
  const companyId = r.body.company.id as string;
  return { ...owner, companyId, base: `${E}/companies/${companyId}`, created: r.body.company };
}

async function companyRow(id: string) {
  return (await db.query.companies.findFirst({ where: eq(companies.id, id) }))!;
}

/** A fake provider that counts calls and answers `{ ok: true }`. Priced like Flash-Lite so budgets can be enforced. */
function fakeProvider() {
  const state = { calls: 0 };
  const provider: AiProvider = {
    name: "gemini",
    supportsImages: false,
    supportsPdf: false,
    modelFor: () => "gemini-3.1-flash-lite",
    async generateObject<T>(req: GenerateObjectRequest<T>) {
      state.calls++;
      return { data: req.schema.parse({ ok: true }), model: "gemini-3.1-flash-lite", usage: { inputTokens: 100, outputTokens: 20 } };
    },
  };
  return { provider, state };
}

const REQUEST: GenerateObjectRequest<{ ok: boolean }> = {
  schema: z.object({ ok: z.boolean() }),
  schemaName: "test",
  system: "Answer ok.",
  parts: [{ type: "text", text: "Hello" }],
  tier: "fast",
  maxOutputTokens: 1000,
};

describe("company limits", () => {
  it("merges an admin's overrides over the configured defaults", () => {
    expect(limitsFor({ verification: "unverified", limits: {} })).toEqual({ livePostings: 3, aiDailyUsd: 1, addedPerDay: 50 });
    expect(limitsFor({ verification: "verified", limits: {} })).toEqual({ livePostings: 20, aiDailyUsd: 1, addedPerDay: 50 });
    expect(limitsFor({ verification: "verified", limits: { aiDailyUsd: 2.5, addedPerDay: 0 } })).toEqual({
      livePostings: 20,
      aiDailyUsd: 2.5,
      addedPerDay: 0,
    });
    // An override applies whatever the verification state.
    expect(limitsFor({ verification: "unverified", limits: { livePostings: 10 } }).livePostings).toBe(10);
    // Malformed stored values fall back to the default, never to "unlimited".
    const broken = { livePostings: -1, aiDailyUsd: "lots", addedPerDay: 1.5, other: 9 } as never;
    expect(overridesOf({ limits: broken })).toEqual({});
    expect(limitsFor({ verification: "unverified", limits: broken })).toEqual(defaultLimits({ verification: "unverified" }));
    // Defaults follow the configuration.
    config.AI_COMPANY_DAILY_USD = 0.75;
    expect(limitsFor({ verification: "unverified", limits: {} }).aiDailyUsd).toBe(0.75);
  });

  it("sets, keeps and clears overrides", () => {
    expect(mergeOverrides({ livePostings: 5 }, { aiDailyUsd: 2 })).toEqual({
      overrides: { livePostings: 5, aiDailyUsd: 2 },
      changed: ["aiDailyUsd"],
    });
    expect(mergeOverrides({ livePostings: 5 }, { livePostings: null })).toEqual({ overrides: {}, changed: ["livePostings"] });
    expect(mergeOverrides({ livePostings: 5 }, { livePostings: 5, addedPerDay: null })).toEqual({
      overrides: { livePostings: 5 },
      changed: [],
    });
  });

  it("applies an override to the live-posting limit", async () => {
    const admin = await account("en", "admin");
    const c = await companyOf();
    const publish = async () => {
      const d = await c.client.req("POST", `${c.base}/postings`, { content: CONTENT });
      expect(d.status).toBe(201);
      return c.client.req("POST", `${c.base}/postings/${d.body.posting.id}/publish`);
    };
    expect((await admin.client.req("PATCH", `${A}/employers/${c.companyId}/limits`, { livePostings: 1 })).status).toBe(200);
    expect((await publish()).body.outcome).toBe("pending_review");
    const refused = await publish();
    expect(refused.status).toBe(409);
    expect(refused.body.error).toMatchObject({ code: "posting_limit", details: { limit: 1 } });
    // Back to the default (3 for an unverified company).
    expect((await admin.client.req("PATCH", `${A}/employers/${c.companyId}/limits`, { livePostings: null })).status).toBe(200);
    expect((await publish()).body.outcome).toBe("pending_review");
  });

  it("lets only admins read and change limits, validates them and records the change", async () => {
    const admin = await account("en", "admin");
    const c = await companyOf();
    const url = `${A}/employers/${c.companyId}/limits`;
    expect((await c.client.req("PATCH", url, { aiDailyUsd: 50 })).status).toBe(403);
    expect((await c.client.req("GET", url)).status).toBe(403);
    expect((await new Client(app).req("GET", url)).status).toBe(401);
    expect((await admin.client.req("PATCH", url, { aiDailyUsd: 2 }, { "x-requested-with": "" })).status).toBe(403);
    expect((await admin.client.req("PATCH", `${A}/employers/${randomUUID()}/limits`, { aiDailyUsd: 2 })).status).toBe(404);
    for (const bad of [{ aiDailyUsd: -1 }, { livePostings: 2.5 }, { addedPerDay: 100000 }, { unlimited: true }, { aiDailyUsd: "2" }]) {
      expect((await admin.client.req("PATCH", url, bad)).status, JSON.stringify(bad)).toBe(400);
    }

    const before = await admin.client.req("GET", url);
    expect(before.body.limits).toEqual({
      effective: { livePostings: 3, aiDailyUsd: 1, addedPerDay: 50 },
      defaults: { livePostings: 3, aiDailyUsd: 1, addedPerDay: 50 },
      overrides: {},
    });
    const changed = await admin.client.req("PATCH", url, { aiDailyUsd: 2.5, addedPerDay: 10 });
    expect(changed.status).toBe(200);
    expect(changed.body.limits).toMatchObject({
      effective: { livePostings: 3, aiDailyUsd: 2.5, addedPerDay: 10 },
      overrides: { aiDailyUsd: 2.5, addedPerDay: 10 },
    });
    expect((await companyRow(c.companyId)).limits).toEqual({ aiDailyUsd: 2.5, addedPerDay: 10 });
    // Saving the same values again changes nothing and records nothing.
    expect((await admin.client.req("PATCH", url, { aiDailyUsd: 2.5 })).status).toBe(200);
    expect((await admin.client.req("PATCH", url, { addedPerDay: null })).body.limits.overrides).toEqual({ aiDailyUsd: 2.5 });

    const recorded = await db
      .select()
      .from(events)
      .where(and(eq(events.type, "company.limits_changed"), eq(events.entityId, c.companyId)))
      .orderBy(events.createdAt);
    expect(recorded.map((e) => [e.actor, e.userId, e.data])).toEqual([
      ["admin", admin.user.id, { fields: ["aiDailyUsd", "addedPerDay"], aiDailyUsd: 2.5, addedPerDay: 10 }],
      ["admin", admin.user.id, { fields: ["addedPerDay"], aiDailyUsd: 2.5 }],
    ]);
    const audit = await admin.client.req("GET", `${A}/audit`);
    expect(audit.body.items.filter((i: { type: string }) => i.type === "company.limits_changed")[0]).toMatchObject({
      entityId: c.companyId,
      details: { fields: ["addedPerDay"], aiDailyUsd: 2.5 },
    });
  });
});

describe("employer AI budget", () => {
  it("reserves the employer budget and the company's cap, never the person's candidate allowance", () => {
    expect(budgetLimits("employer", "u1", { id: "c1", dailyUsd: 0.4 })).toEqual([
      { scope: "employer", usd: 5 },
      { scope: "company:c1", usd: 0.4 },
    ]);
    expect(budgetLimits("candidate", "u1")).toEqual([
      { scope: "candidate", usd: config.AI_CANDIDATE_DAILY_USD },
      { scope: "user:u1", usd: config.AI_USER_DAILY_USD },
    ]);
  });

  it("charges both caps on a real call and stores the company on the usage row", async () => {
    const c = await companyOf();
    const { provider, state } = fakeProvider();
    setAiProvider(provider);
    config.AI_BUDGET_ENFORCED = true;
    const outcome = await generateForCompany(
      await companyRow(c.companyId),
      { task: "employer_test", version: "t1", userId: c.user.id },
      REQUEST,
    );
    expect(outcome).toEqual({ ok: true, data: { ok: true }, model: "gemini-3.1-flash-lite" });
    expect(state.calls).toBe(1);
    const scopes = (await db.select().from(aiBudgetDays)).map((d) => d.scope).sort();
    expect(scopes).toEqual(["company:" + c.companyId, "employer"].sort());
    const [usage] = await db.select().from(aiUsage);
    expect(usage).toMatchObject({
      task: "employer_test",
      version: "t1",
      scope: "employer",
      companyId: c.companyId,
      userId: c.user.id,
      ok: true,
    });
  });

  it("stops at the company's cap without calling the provider or touching the global allowance", async () => {
    const c = await companyOf();
    await db
      .update(companies)
      .set({ limits: { aiDailyUsd: 0.0005 } })
      .where(eq(companies.id, c.companyId));
    const { provider, state } = fakeProvider();
    setAiProvider(provider);
    config.AI_BUDGET_ENFORCED = true;
    const outcome = await generateForCompany(
      await companyRow(c.companyId),
      { task: "employer_test", version: "t1", userId: null },
      REQUEST,
    );
    expect(outcome).toEqual({ ok: false, reason: "budget_exceeded", retryable: true });
    expect(state.calls).toBe(0);
    // The reservation is all or nothing: the global employer allowance was not reserved either.
    expect(await db.select().from(aiBudgetDays)).toEqual([]);

    // Another company is unaffected.
    const other = await companyOf();
    expect(
      (await generateForCompany(await companyRow(other.companyId), { task: "employer_test", version: "t1", userId: null }, REQUEST)).ok,
    ).toBe(true);
  });

  it("refuses an employer-scope call that does not name its company", async () => {
    setAiProvider(fakeProvider().provider);
    await expect(generateObject({ task: "employer_test", scope: "employer" }, REQUEST)).rejects.toThrow(/companyId/);
  });

  it("makes no provider call with EMPLOYER_AI=off, without a provider, or with a company cap of 0", async () => {
    const c = await companyOf();
    const call = { task: "employer_test", version: "t1", userId: null };
    const { provider, state } = fakeProvider();

    expect(await generateForCompany(await companyRow(c.companyId), call, REQUEST)).toEqual({
      ok: false,
      reason: "unavailable",
      retryable: false,
    });

    setAiProvider(provider);
    config.EMPLOYER_AI = "off";
    expect(employerAiAvailable(await companyRow(c.companyId))).toBe(false);
    expect(await generateForCompany(await companyRow(c.companyId), call, REQUEST)).toEqual({
      ok: false,
      reason: "unavailable",
      retryable: false,
    });

    config.EMPLOYER_AI = "on";
    await db
      .update(companies)
      .set({ limits: { aiDailyUsd: 0 } })
      .where(eq(companies.id, c.companyId));
    expect(await generateForCompany(await companyRow(c.companyId), call, REQUEST)).toMatchObject({ ok: false, reason: "unavailable" });

    expect(state.calls).toBe(0);
    expect(await db.select().from(aiUsage)).toEqual([]);
  });

  it("turns provider failures into codes", async () => {
    const c = await companyOf();
    setAiProvider({
      ...fakeProvider().provider,
      generateObject: async () => {
        throw new AiError("rate_limited", "Slow down", true);
      },
    });
    expect(
      await generateForCompany(await companyRow(c.companyId), { task: "employer_test", version: "t1", userId: null }, REQUEST),
    ).toEqual({
      ok: false,
      reason: "failed",
      retryable: true,
    });
  });
});

describe("working language", () => {
  it("starts from the creator's language", async () => {
    expect((await companyOf("ru")).created.workingLanguage).toBe("ru");
    expect((await companyOf("en")).created.workingLanguage).toBe("en");
    expect((await companyOf("uz")).created.workingLanguage).toBe("uz_latn");
    expect((await companyOf("uz", { workingLanguage: "uz_cyrl" })).created.workingLanguage).toBe("uz_cyrl");
    const owner = await account();
    expect((await owner.client.req("POST", `${E}/companies`, { name: "Oila", kind: "company", workingLanguage: "uz" })).status).toBe(400);
  });

  it("is changed by owners like the rest of the profile, without touching verification", async () => {
    const c = await companyOf("uz");
    await db.update(companies).set({ verification: "verified", verifiedAt: new Date() }).where(eq(companies.id, c.companyId));
    const changed = await c.client.req("PATCH", c.base, { workingLanguage: "ru" });
    expect(changed.status).toBe(200);
    expect(changed.body.company).toMatchObject({ workingLanguage: "ru", verification: "verified" });
    expect((await c.client.req("GET", c.base)).body.company.workingLanguage).toBe("ru");
    // The same value again is not a change.
    expect((await c.client.req("PATCH", c.base, { workingLanguage: "ru", about: "Do‘konlar tarmog‘i" })).status).toBe(200);
    const recorded = await db
      .select()
      .from(events)
      .where(and(eq(events.type, "company.language_changed"), eq(events.entityId, c.companyId)));
    expect(recorded.map((e) => [e.actor, e.userId, e.data])).toEqual([["employer", c.user.id, { workingLanguage: "ru" }]]);

    expect((await c.client.req("PATCH", c.base, { workingLanguage: "de" })).status).toBe(400);

    const recruiter = await account();
    await db.insert(companyMembers).values({ companyId: c.companyId, userId: recruiter.user.id, role: "recruiter" });
    expect((await recruiter.client.req("GET", c.base)).body.company.workingLanguage).toBe("ru");
    const refused = await recruiter.client.req("PATCH", c.base, { workingLanguage: "en" });
    expect(refused.status).toBe(403);
    expect(refused.body.error.code).toBe("owner_only");
    expect((await companyRow(c.companyId)).workingLanguage).toBe("ru");
  });
});
