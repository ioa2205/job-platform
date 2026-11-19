import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { config } from "../src/config.js";
import { db, sqlClient as sql } from "../src/db/client.js";
import { aiUsage, listings, sources, users, vacancies, matches, preferences } from "../src/db/schema.js";
import { matchUser } from "../src/modules/matching/service.js";
import { costControls } from "../src/modules/admin/costs.js";
import { AiError, createProvider, setAiProvider } from "../src/ai/index.js";
import type { AiProvider, GenerateObjectRequest, ModelTier } from "../src/ai/types.js";
import { reserveCost, settleCost } from "../src/ai/budget.js";
import { processListing } from "../src/modules/vacancies/pipeline.js";
import { extractionKey } from "../src/modules/vacancies/cache.js";
import { explicitOfficeFormat } from "../src/modules/vacancies/extract.js";
import { obviousSeeker, staleAutomaticPost } from "../src/modules/vacancies/policy.js";
import { resetDb } from "./helpers.js";
import { collectDueSources } from "../src/modules/sources/collector.js";
import { enqueue } from "../src/jobs/queue.js";

vi.mock("../src/jobs/queue.js", () => ({ enqueue: vi.fn().mockResolvedValue("test-job") }));

const TEXT = "Xodim kerak!\nLavozim: Buxgalter\nKompaniya: Anor\nMaosh: 5-7 mln so'm\nManzil: Toshkent\nRezyume: hr@anor.example";
const UNSTRUCTURED_TEXT =
  "Anor jamoasi Toshkentdagi bo'limiga tajribali buxgalterni qidirmoqda. 5-7 mln so'm maosh taklif qilinadi, rezyumeni hr@anor.example manziliga yuboring.";
const vacancy = {
  title: "Buxgalter",
  company: "Anor",
  salary_text: "5-7 mln so'm",
  salary_min: 5000000,
  salary_max: 7000000,
  salary_currency: "UZS",
  salary_period: "month",
  salary_gross: null,
  salary_negotiable: false,
  city: "Tashkent",
  location_text: null,
  work_format: null,
  schedule: null,
  experience_years_min: null,
  requirements: [],
  responsibilities: [],
  benefits: [],
  skills: [],
  languages_required: [],
  apply_methods: [{ type: "email", value: "hr@anor.example" }],
  deadline: null,
  red_flags: [],
};

class Provider implements AiProvider {
  name = "gemini" as const;
  supportsImages = true;
  supportsPdf = true;
  tiers: ModelTier[] = [];
  badFast = false;
  badAll = false;
  failTransport = false;
  modelFor(tier: ModelTier) {
    return tier === "fast" ? "gemini-3.1-flash-lite" : "gemini-3.8-flash";
  }
  async generateObject<T>(req: GenerateObjectRequest<T>) {
    this.tiers.push(req.tier);
    if (this.failTransport) throw new AiError("rate_limited", "Try later", true);
    if (this.badAll || (this.badFast && req.tier === "fast")) {
      const err = new AiError("invalid_output", "Invalid JSON", true);
      err.usage = { inputTokens: 100, outputTokens: 50, thinkingTokens: 20, visibleOutputTokens: 30 };
      throw err;
    }
    return {
      data: req.schema.parse({ kind: "vacancy", vacancies: [vacancy] }),
      model: this.modelFor(req.tier),
      usage: { inputTokens: 100, outputTokens: 200, thinkingTokens: 80, visibleOutputTokens: 120 },
    };
  }
}
let provider: Provider;
const original = { ...config };
beforeEach(async () => {
  await resetDb();
  vi.clearAllMocks();
  provider = new Provider();
  setAiProvider(provider);
  config.AI_BUDGET_ENFORCED = false;
});
afterEach(() => {
  Object.assign(config, original);
  setAiProvider(null);
});
async function listing(id: string, text = UNSTRUCTURED_TEXT, postedAt: Date | null = new Date()) {
  const [s] = await db.insert(sources).values({ kind: "telegram_channel", handle: "cost_test" }).onConflictDoNothing().returning();
  const sourceId = s?.id ?? (await db.query.sources.findFirst({ where: eq(sources.handle, "cost_test") }))!.id;
  return (
    await db
      .insert(listings)
      .values({ sourceId, externalId: id, url: `https://t.me/cost_test/${id}`, rawText: text, postedAt })
      .returning()
  )[0]!;
}

describe("budget ledger", () => {
  it("reserves atomically under concurrent workers and settles once", async () => {
    const requests = await Promise.allSettled(Array.from({ length: 8 }, () => reserveCost(5000, [{ scope: "ingestion", usd: 0.01 }])));
    const allowed = requests.filter((r): r is PromiseFulfilledResult<string> => r.status === "fulfilled");
    expect(allowed).toHaveLength(2);
    await Promise.all([settleCost(allowed[0]!.value, 0.002), settleCost(allowed[0]!.value, 0.002)]);
    await reserveCost(3000, [{ scope: "ingestion", usd: 0.01 }]);
    await expect(reserveCost(1, [{ scope: "ingestion", usd: 0.01 }])).rejects.toMatchObject({ kind: "budget_exceeded" });
    const [day] = await sql`select reserved_micros,charged_micros from ai_budget_days`;
    expect(Number(day!.reserved_micros) + Number(day!.charged_micros)).toBe(10000);
  });
  it("rolls back global allowance if the account cap is exhausted; separates days and scopes", async () => {
    const now = new Date("2026-09-30T23:59:00Z");
    await reserveCost(5000, [{ scope: "user:a", usd: 0.005 }], now);
    await expect(
      reserveCost(
        1000,
        [
          { scope: "candidate", usd: 1 },
          { scope: "user:a", usd: 0.005 },
        ],
        now,
      ),
    ).rejects.toThrow();
    expect(await sql`select * from ai_budget_days where scope='candidate'`).toHaveLength(0);
    await reserveCost(5000, [{ scope: "ingestion", usd: 0.005 }], now);
    await reserveCost(5000, [{ scope: "user:a", usd: 0.005 }], new Date("2026-10-01T00:00:01Z"));
  });
  it("retains the full reservation when actual usage is unknown", async () => {
    const id = await reserveCost(5000, [{ scope: "ingestion", usd: 0.005 }]);
    await settleCost(id, null);
    await expect(reserveCost(1, [{ scope: "ingestion", usd: 0.005 }])).rejects.toThrow();
  });
});

describe("vacancy processing cost controls", () => {
  it("requeues due budget work without reopening stale imports or future retries", async () => {
    const due = await listing("due");
    const stale = await listing("stale");
    const future = await listing("future");
    await db.update(sources).set({ enabled: false });
    await db
      .update(listings)
      .set({ status: "deferred", retryAfter: new Date(0) })
      .where(eq(listings.id, due.id));
    await db.update(listings).set({ status: "deferred", processingReason: "stale_post" }).where(eq(listings.id, stale.id));
    await db
      .update(listings)
      .set({ status: "deferred", retryAfter: new Date(Date.now() + 86400000) })
      .where(eq(listings.id, future.id));
    await collectDueSources();
    expect(enqueue).toHaveBeenCalledExactlyOnceWith(
      "process-listing",
      { listingId: due.id },
      { singletonKey: due.id, singletonSeconds: 60 },
    );
  });
  it("preserves explicit office formats across scripts without inferring them from a job title", () => {
    for (const text of ["Ish formati: ofis", "Иш формати: офис", "Формат работы: офис", "Work format: office", "Работа в офисе"])
      expect(explicitOfficeFormat(text, "Buxgalter")).toBe(true);
    expect(explicitOfficeFormat("Office Manager\nCompany office: Tashkent", "Office Manager")).toBe(false);
  });
  it("defaults Gemini extraction to Lite while retaining the main model", () => {
    const p = createProvider({
      ...config,
      AI_PROVIDER: "gemini",
      GEMINI_API_KEY: "test",
      AI_MODEL: "gemini-3.8-flash",
      AI_MODEL_FAST: "",
    })!;
    expect(p.modelFor("fast")).toBe("gemini-3.1-flash-lite");
    expect(p.modelFor("main")).toBe("gemini-3.8-flash");
  });
  it("reuses paid extraction across reposts and when a listing is opened again", async () => {
    const a = await listing("1");
    const b = await listing("2");
    const first = await processListing(a.id);
    const second = await processListing(b.id);
    await processListing(a.id);
    expect(provider.tiers).toEqual(["fast"]);
    expect(second.vacancyIds).toEqual(first.vacancyIds);
    expect((await db.query.listings.findFirst({ where: eq(listings.id, b.id) }))!.processingReason).toBe("cache_hit");
    const usage = await db.select().from(aiUsage);
    expect(usage).toHaveLength(1);
    expect(usage[0]).toMatchObject({ scope: "ingestion", listingId: a.id, sourceId: a.sourceId, thinkingTokens: 80, usageKnown: true });
  });
  it("prevents simultaneous identical posts from issuing duplicate AI calls", async () => {
    const a = await listing("1");
    const b = await listing("2");
    await Promise.all([processListing(a.id), processListing(b.id)]);
    expect(provider.tiers).toHaveLength(1);
    await db
      .update(listings)
      .set({ retryAfter: new Date(0) })
      .where(eq(listings.status, "deferred"));
    await processListing(a.id);
    await processListing(b.id);
    expect(provider.tiers).toHaveLength(1);
  });
  it("handles unreadable unstructured jobs cleanly on gemini-3.1-flash-lite without escalating to main", async () => {
    provider.badFast = true;
    const a = await listing("1");
    expect((await processListing(a.id)).status).toBe("failed");
    expect(provider.tiers).toEqual(["fast"]);
    const usage = await db.select().from(aiUsage);
    expect(usage).toHaveLength(1);
    expect(usage[0]).toMatchObject({ ok: false, model: "gemini-3.1-flash-lite", inputTokens: 100, outputTokens: 50, usageKnown: true });
    provider.badFast = false;
    expect((await processListing(a.id, { force: true })).status).toBe("extracted");
    expect(provider.tiers).toEqual(["fast", "fast"]);
  });
  it("retains permanently bad unstructured jobs for review without repeated retries", async () => {
    provider.badAll = true;
    const a = await listing("1");
    expect((await processListing(a.id)).status).toBe("failed");
    await processListing(a.id);
    expect(provider.tiers).toEqual(["fast"]);
  });
  it("extracts structured channel templates and filters non-job posts without AI calls", async () => {
    const kv = await listing("kv", TEXT);
    const nonJob = await listing("rubric", "#kayfiyat\n\nHaliyam oylik tashamagan buxgalterlarga jo'natib qo'yamiz.\n\n👉 @Toshkent_ish");
    const seeker = await listing(
      "shogird",
      "Shogird kerak:\n\n🎓 Ustoz: Aziz\n📚 Texnologiya: React, TypeScript\n🇺🇿 Telegram: @mentor_uz\n🌐 Hudud: Toshkent sh\n💰 Narxi: 500 ming",
    );
    const unstructured = await listing("prose");

    expect(await processListing(kv.id)).toMatchObject({ status: "extracted" });
    expect(await processListing(nonJob.id)).toMatchObject({ status: "not_vacancy" });
    expect(await processListing(seeker.id)).toMatchObject({ status: "not_vacancy" });
    expect(await processListing(unstructured.id)).toMatchObject({ status: "extracted" });

    expect((await db.query.listings.findFirst({ where: eq(listings.id, kv.id) }))!.processingReason).toBe("rules");
    expect((await db.query.listings.findFirst({ where: eq(listings.id, nonJob.id) }))!.processingReason).toBe("rules");
    expect((await db.query.listings.findFirst({ where: eq(listings.id, seeker.id) }))!.processingReason).toBe("rules");
    expect((await db.query.listings.findFirst({ where: eq(listings.id, unstructured.id) }))!.processingReason).toBe("ai_extracted");

    expect(provider.tiers).toEqual(["fast"]);
    const usage = await db.select().from(aiUsage);
    expect(usage).toHaveLength(1);
    expect(usage[0]).toMatchObject({ model: "gemini-3.1-flash-lite", listingId: unstructured.id });
  });
  it("does not escalate transport failures to a more expensive model", async () => {
    provider.failTransport = true;
    const a = await listing("1");
    await expect(processListing(a.id)).rejects.toMatchObject({ kind: "rate_limited" });
    expect(provider.tiers).toEqual(["fast"]);
  });
  it("defers old automatic imports, preserves raw text, and allows explicit review", async () => {
    const a = await listing("1", UNSTRUCTURED_TEXT, new Date(Date.now() - 45 * 86400000));
    expect((await processListing(a.id)).status).toBe("deferred");
    expect(provider.tiers).toHaveLength(0);
    expect((await db.query.listings.findFirst({ where: eq(listings.id, a.id) }))!.rawText).toBe(UNSTRUCTURED_TEXT);
    expect((await processListing(a.id, { force: true })).status).toBe("extracted");
  });
  it("keeps budget-deferred work for the next day and never sends the paid request", async () => {
    config.AI_BUDGET_ENFORCED = true;
    config.AI_INGESTION_DAILY_USD = 0.000001;
    const a = await listing("1");
    expect((await processListing(a.id)).status).toBe("deferred");
    expect(provider.tiers).toHaveLength(0);
    const row = (await db.query.listings.findFirst({ where: eq(listings.id, a.id) }))!;
    expect(row.processingReason).toBe("budget_exceeded");
    expect(row.retryAfter!.getTime()).toBeGreaterThan(Date.now());
  });
  it("keeps unknown dates and deadline signals; rejects only narrow seeker templates", () => {
    const post = { postedAt: new Date(0), rawText: TEXT, addedByUserId: null };
    expect(staleAutomaticPost({ ...post, rawText: TEXT + "\nDeadline: 2027-01-01" })).toBe(false);
    expect(staleAutomaticPost({ ...post, rawText: TEXT + "\nҚабул муддати: октябр охиригача" })).toBe(false);
    expect(staleAutomaticPost({ ...post, postedAt: null })).toBe(false);
    expect(staleAutomaticPost({ ...post, addedByUserId: "a" })).toBe(false);
    expect(obviousSeeker("Ish joyi kerak:\nPython dasturchi", false)).toBe(true);
    expect(obviousSeeker("Ish joyi kerak:\nPython dasturchi", true)).toBe(false);
    expect(obviousSeeker("Ish joyi kerak:\nWe are hiring!", false)).toBe(false);
  });
  it("cache keys preserve material changes, image identity and line structure", () => {
    const input = { text: TEXT, url: null, images: [] };
    expect(extractionKey(input)).toBe(extractionKey({ ...input, url: "https://t.me/other/1" }));
    expect(extractionKey(input)).not.toBe(extractionKey({ ...input, text: TEXT.replace("5-7", "7-9") }));
    expect(extractionKey(input)).not.toBe(extractionKey({ ...input, images: [{ type: "image", mediaType: "image/png", data: "a" }] }));
  });
  it("sends image-dependent posts to gemini-3.1-flash-lite with structured output", async () => {
    const a = await listing("1", "Xodim kerak!");
    expect((await processListing(a.id, { extraImages: [{ type: "image", mediaType: "image/png", data: "fixture" }] })).status).toBe(
      "extracted",
    );
    expect(provider.tiers).toEqual(["fast"]);
    const usage = await db.select().from(aiUsage);
    expect(usage[0]).toMatchObject({ model: "gemini-3.1-flash-lite", reason: "image_fallback" });
  });
  it("returns source attribution and separate budgets in admin analytics", async () => {
    const a = await listing("1");
    await processListing(a.id);
    const b = await listing("2");
    await processListing(b.id);
    const report = await costControls(new Date(Date.now() - 60000).toISOString(), new Date().toISOString());
    expect(report.scopes[0]).toMatchObject({ scope: "ingestion", calls: 1, unknownUsage: 0 });
    expect(report.cacheHits).toBe(1);
    expect(report.sources[0]).toMatchObject({ posts: 2, extracted: 2, cacheHits: 1 });
    expect(report.budgets.map((b) => b.scope)).toEqual(["ingestion", "candidate", "evaluation", "employer"]);
  });
  it("retains matches beyond 2,000 jobs and pages correctly across tied timestamps", async () => {
    const [user] = await db.insert(users).values({ email: "paging@example.com", onboardingStep: "done" }).returning();
    await db.insert(preferences).values({ userId: user!.id, targetRoles: ["Accountant"] });
    const at = new Date(Date.now() - 60000);
    await db.insert(vacancies).values(
      Array.from({ length: 2001 }, (_, i) => ({
        title: "Buxgalter",
        fingerprint: `paging-${i}`,
        searchText: `paging-${i}`,
        lastSeenAt: at,
      })),
    );
    await sql`update vacancies set last_seen_at=last_seen_at + ((abs(hashtext(id::text)::bigint)%999+1)::text || ' microseconds')::interval`;
    expect(await matchUser(user!.id)).toBe(2001);
    expect(await db.select({ id: matches.id }).from(matches)).toHaveLength(2001);
  }, 180000);
});
