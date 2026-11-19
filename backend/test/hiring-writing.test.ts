/**
 * Hiring H2 — writing with the assistant (HIRING_PLAN.md): drafts from notes and photos with nothing invented,
 * suggested lines that block publishing, the assistant's check (once per content version), the pay hint, Post again,
 * paste-to-fill split, the `posting_must_haves` migration and the moderation pre-check. Fake providers only.
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setAiProvider, type AiProvider } from "../src/ai/index.js";
import type { GenerateObjectRequest } from "../src/ai/types.js";
import { config } from "../src/config.js";
import { db, sqlClient } from "../src/db/client.js";
import { aiUsage, companies, postings, users, vacancies, type PostingContent } from "../src/db/schema.js";
import type { App } from "../src/http/server.js";
import { stopQueue } from "../src/jobs/queue.js";
import { precheckPosting } from "../src/modules/employers/assistant/check.js";
import { resetCompanyQuotas } from "../src/modules/employers/company-rate.js";
import { vacancyValues } from "../src/modules/vacancies/pipeline.js";
import type { ExtractedVacancy } from "../src/modules/vacancies/extract.js";
import { Client, newApp, ORIGIN, resetDb } from "./helpers.js";

let app: App;
const saved = { review: config.EMPLOYER_REVIEW_UNVERIFIED, ai: config.EMPLOYER_AI };
beforeAll(async () => {
  app = await newApp();
});
beforeEach(async () => {
  config.EMPLOYER_SIDE = "on";
  config.EMPLOYER_REVIEW_UNVERIFIED = true;
  config.EMPLOYER_AI = "on";
  setAiProvider(null);
  resetCompanyQuotas();
  await resetDb();
});
afterAll(async () => {
  config.EMPLOYER_SIDE = "off";
  config.EMPLOYER_REVIEW_UNVERIFIED = saved.review;
  config.EMPLOYER_AI = saved.ai;
  setAiProvider(null);
  await app.close();
  await stopQueue();
  await sqlClient.end();
});

const E = "/api/v1/employer";
const A = "/api/v1/admin";
const DAY = 86_400_000;

const DESCRIPTION =
  "Oila Market do‘konlar tarmog‘iga tajribali buxgalter kerak. Birlamchi hujjatlar, 1C da hisob yuritish va oylik hisobotlar. " +
  "Jamoamiz do‘stona, ish joyi metro yonida. Har oy o‘z vaqtida maosh, rasmiy ishga joylashish va bepul tushlik bor.";
const CONTENT = {
  title: "Buxgalter",
  description: DESCRIPTION,
  responsibilities: ["1C da hisob yuritish", "Oylik hisobotlarni tayyorlash"],
  mustHaves: ["2 yil tajriba", "1C va Excel"],
  niceToHaves: ["Rus tili"],
  salaryMin: 7_000_000,
  salaryMax: 9_000_000,
  salaryCurrency: "UZS",
  salaryPeriod: "month",
  city: "Toshkent",
  workFormat: "office",
};

async function account(role: "admin" | "candidate" = "candidate") {
  const client = new Client(app);
  const email = `${randomUUID()}@example.com`;
  const res = await client.req("POST", "/api/v1/auth/register", { email, password: "Hiring-writing-test-42!", locale: "en" });
  expect(res.status).toBe(201);
  const [user] = await db.update(users).set({ role }).where(eq(users.email, email)).returning();
  return { client, user: user! };
}

async function company(verification: "unverified" | "verified" = "verified", name = "Oila Market") {
  const owner = await account();
  const r = await owner.client.req("POST", `${E}/companies`, { name, kind: "company", city: "toshkent" });
  expect(r.status).toBe(201);
  const companyId = r.body.company.id as string;
  if (verification === "verified")
    await db.update(companies).set({ verification, verifiedAt: new Date() }).where(eq(companies.id, companyId));
  return { ...owner, companyId, base: `${E}/companies/${companyId}/postings` };
}
type Co = Awaited<ReturnType<typeof company>>;

async function draft(c: Co, content: Record<string, unknown> = CONTENT) {
  const r = await c.client.req("POST", c.base, { content });
  expect(r.status).toBe(201);
  return r.body.posting.id as string;
}

/** A fake provider: answers each task with `answer(task, request)` and records the calls. Never a real provider. */
function fakeProvider(answer: (system: string, req: GenerateObjectRequest<unknown>) => unknown, supportsImages = false) {
  const calls: GenerateObjectRequest<unknown>[] = [];
  const provider: AiProvider = {
    name: "custom",
    supportsImages,
    supportsPdf: false,
    modelFor: (tier) => (tier === "fast" ? "fake-flash-lite" : "fake-flash"),
    async generateObject<T>(req: GenerateObjectRequest<T>) {
      calls.push(req as GenerateObjectRequest<unknown>);
      return {
        data: req.schema.parse(answer(req.system, req as GenerateObjectRequest<unknown>)),
        model: "fake-flash",
        usage: { inputTokens: 100, outputTokens: 100 },
      };
    },
  };
  return { provider, calls };
}

const NONE = {
  salaryMin: null,
  salaryMax: null,
  salaryCurrency: null,
  salaryPeriod: null,
  salaryNegotiable: null,
  schedule: null,
  workFormat: null,
  city: null,
  address: null,
  experienceYearsMin: null,
  benefits: [],
  contacts: [],
};

const NOTES =
  "Chilonzordagi do‘konimizga buxgalter kerak, 1C bilishi shart. Maosh 7-9 mln so'm. Faqat ayollar, 25-35 yosh. Tel 90 123 45 67";

/** The model's draft for NOTES: real facts with their words, invented pay and benefits, proposed lines. */
const DRAFT = {
  transcript: null,
  title: "Buxgalter",
  description: "Chilonzordagi do‘konga buxgalter kerak. Maosh 7-9 mln so'm. Yillik bonus 20 mln.",
  responsibilities: [{ text: "Birlamchi hujjatlarni yuritish", source: null }],
  mustHaves: [
    { text: "1C bilishi", source: "1C bilishi shart" },
    { text: "Buxgalteriya hisobini bilish", source: null },
  ],
  niceToHaves: [{ text: "Excel", source: null }],
  skills: ["1C"],
  languagesRequired: [],
  facts: {
    ...NONE,
    salaryMin: { value: 7_000_000, source: "Maosh 7-9 mln" },
    salaryMax: { value: 12_000_000, source: "Maosh 12 mln" },
    salaryCurrency: { value: "UZS", source: "so'm" },
    salaryPeriod: { value: "month", source: "oyiga" },
    city: { value: "Toshkent", source: "Chilonzordagi" },
    benefits: [
      { text: "Bepul tushlik", source: "bepul tushlik" },
      { text: "Tibbiy sug‘urta", source: "sug‘urta bor" },
    ],
    contacts: [{ type: "phone", value: "+998901234567", source: "Tel 90 123 45 67" }],
  },
  leftOut: ["Faqat ayollar, 25-35 yosh"],
};

/** A small valid PNG (1×1). */
const PNG = Buffer.from(
  "89504e470d0a1a0a0000000d4948445200000001000000010806000000" +
    "1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082",
  "hex",
);

function multipart(fields: Record<string, string>, files: Array<{ name: string; filename: string; type: string; data: Buffer }>) {
  const boundary = `----test${randomUUID()}`;
  const chunks: Buffer[] = [];
  for (const [name, value] of Object.entries(fields)) {
    chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`));
  }
  for (const f of files) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${f.name}"; filename="${f.filename}"\r\nContent-Type: ${f.type}\r\n\r\n`,
      ),
      f.data,
      Buffer.from("\r\n"),
    );
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`));
  return { payload: Buffer.concat(chunks), contentType: `multipart/form-data; boundary=${boundary}` };
}

async function postMultipart(c: Co, url: string, body: ReturnType<typeof multipart>) {
  const res = await app.inject({
    method: "POST",
    url,
    headers: { origin: ORIGIN, "x-requested-with": "fetch", cookie: c.client.cookie, "content-type": body.contentType },
    payload: body.payload,
  });
  return { status: res.statusCode, body: JSON.parse(res.body) };
}

describe("writing from notes", () => {
  it("drafts with nothing invented, marks proposed lines, and says what it left out", async () => {
    const c = await company();
    const { provider, calls } = fakeProvider(() => DRAFT);
    setAiProvider(provider);
    const r = await c.client.req("POST", `${c.base}/draft`, { notes: NOTES });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ drafted: true, reason: null });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.tier).toBe("main");
    expect(calls[0]!.reasoning).toBe("low");
    const p = r.body.posting;
    expect(p.status).toBe("draft");
    // Facts with their words in the notes stay; the invented maximum, period and benefits are cleared.
    expect(p.content).toMatchObject({ title: "Buxgalter", salaryMin: 7_000_000, salaryCurrency: "UZS", city: "Tashkent" });
    expect(p.content.salaryMax).toBeNull();
    expect(p.content.salaryPeriod).toBeNull();
    expect(p.content.benefits).toEqual([]);
    expect(p.content.extraContacts).toEqual([{ type: "phone", value: "+998901234567" }]);
    // The invented bonus sentence is gone; nothing about women or ages is in the vacancy.
    expect(p.content.description).not.toContain("20 mln");
    expect(JSON.stringify(p.content)).not.toMatch(/ayollar|25-35/);
    expect(p.content.requirements).toEqual(["1C bilishi", "Buxgalteriya hisobini bilish", "Excel"]);
    expect(p.assist.suggested).toEqual([
      { field: "responsibilities", index: 0, text: "Birlamchi hujjatlarni yuritish" },
      { field: "mustHaves", index: 1, text: "Buxgalteriya hisobini bilish" },
      { field: "niceToHaves", index: 0, text: "Excel" },
    ]);
    expect(p.assist.leftOut).toEqual([{ code: "exclusionary", text: "Faqat ayollar, 25-35 yosh" }]);
    expect(p.missing).toContain("suggested");
    // Counted in the employer budget, against the company.
    const [usage] = await db.select().from(aiUsage);
    expect(usage).toMatchObject({ scope: "employer", companyId: c.companyId, task: "employer_vacancy_draft", userId: c.user.id });
    expect((await db.query.postings.findFirst({ where: eq(postings.id, p.id) }))!.sourceText).toBe(NOTES);

    // Suggested lines block publishing until each is kept or removed.
    const blocked = await c.client.req("POST", `${c.base}/${p.id}/publish`);
    expect(blocked.status).toBe(422);
    expect(blocked.body.error.code).toBe("posting_incomplete");
    expect(blocked.body.error.details.fields).toContain("suggested");

    const keepOne = await c.client.req("POST", `${c.base}/${p.id}/assist`, { action: "keep", field: "mustHaves", index: 1 });
    expect(keepOne.status).toBe(200);
    expect(keepOne.body.posting.assist.suggested.map((s: { field: string }) => s.field)).toEqual(["responsibilities", "niceToHaves"]);
    const remove = await c.client.req("POST", `${c.base}/${p.id}/assist`, { action: "remove", field: "niceToHaves", index: 0 });
    expect(remove.status).toBe(200);
    expect(remove.body.posting.content.niceToHaves).toEqual([]);
    expect(remove.body.posting.content.requirements).toEqual(["1C bilishi", "Buxgalteriya hisobini bilish"]);
    // A line that is not suggested cannot be removed this way.
    expect((await c.client.req("POST", `${c.base}/${p.id}/assist`, { action: "remove", field: "mustHaves", index: 0 })).status).toBe(404);
    const keepAll = await c.client.req("POST", `${c.base}/${p.id}/assist`, { action: "keep" });
    expect(keepAll.body.posting.assist.suggested).toEqual([]);
    const cleared = await c.client.req("POST", `${c.base}/${p.id}/assist`, { action: "clear_left_out" });
    expect(cleared.body.posting.assist.leftOut).toEqual([]);

    // Complete the rest and publish: the vacancy reads the must-haves through `requirements`.
    const save = await c.client.req("PATCH", `${c.base}/${p.id}`, {
      content: { ...cleared.body.posting.content, description: DESCRIPTION, requirements: ["ignored"] },
    });
    expect(save.status).toBe(200);
    expect(save.body.posting.content.requirements).toEqual(["1C bilishi", "Buxgalteriya hisobini bilish"]);
    const live = await c.client.req("POST", `${c.base}/${p.id}/publish`);
    expect(live.status).toBe(200);
    expect(live.body.outcome).toBe("published");
    const vacancy = (await db.query.vacancies.findFirst({ where: eq(vacancies.id, live.body.posting.vacancyId) }))!;
    expect(vacancy.requirements).toEqual(["1C bilishi", "Buxgalteriya hisobini bilish"]);
  });

  it("rewriting a suggested line makes it the employer's own", async () => {
    const c = await company();
    setAiProvider(fakeProvider(() => DRAFT).provider);
    const p = (await c.client.req("POST", `${c.base}/draft`, { notes: NOTES })).body.posting;
    const content = { ...p.content, mustHaves: ["1C bilishi", "Buxgalteriya hisobini yaxshi bilish"] };
    const saved = await c.client.req("PATCH", `${c.base}/${p.id}`, { content });
    expect(saved.body.posting.assist.suggested.map((s: { field: string }) => s.field)).toEqual(["responsibilities", "niceToHaves"]);
  });

  it("without AI the notes become the description, and nothing is invented or called", async () => {
    const c = await company();
    const r = await c.client.req("POST", `${c.base}/draft`, { notes: NOTES });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ drafted: false, reason: "unavailable" });
    expect(r.body.posting.content.description).toBe(NOTES);
    expect(r.body.posting.content.title).toBeUndefined();
    expect(r.body.posting.assist).toEqual({ suggested: [], leftOut: [], check: null });

    const { provider, calls } = fakeProvider(() => DRAFT);
    setAiProvider(provider);
    config.EMPLOYER_AI = "off";
    const off = await c.client.req("POST", `${c.base}/draft`, { notes: NOTES });
    expect(off.body).toMatchObject({ drafted: false, reason: "unavailable" });
    expect(calls).toHaveLength(0);
    config.EMPLOYER_AI = "on";

    // A model failure is the same fallback, never an error.
    setAiProvider({ ...provider, generateObject: async () => Promise.reject(new Error("boom")) });
    const failed = await c.client.req("POST", `${c.base}/draft`, { notes: NOTES });
    expect(failed.status).toBe(201);
    expect(failed.body.drafted).toBe(false);
  });

  it("reads photos of a notice, checks the files, and validates the notes", async () => {
    const c = await company();
    const { provider, calls } = fakeProvider(
      () => ({
        ...DRAFT,
        transcript: "ISHGA TAKLIF! Buxgalter. Oylik 8 000 000 so'm",
        facts: { ...NONE, salaryMax: { value: 8_000_000, source: "Oylik 8 000 000 so'm" } },
      }),
      true,
    );
    setAiProvider(provider);
    const ok = await postMultipart(
      c,
      `${c.base}/draft`,
      multipart({ notes: "Rasmdagi e'lon bo'yicha buxgalter kerak" }, [
        { name: "photos", filename: "a.png", type: "image/png", data: PNG },
      ]),
    );
    expect(ok.status).toBe(201);
    expect(calls[0]!.parts.filter((part) => part.type === "image")).toHaveLength(1);
    // The amount came from the photo's text, which counts as part of the notes.
    expect(ok.body.posting.content.salaryMax).toBe(8_000_000);

    const notImage = await postMultipart(
      c,
      `${c.base}/draft`,
      multipart({ notes: "Buxgalter kerak, Toshkent" }, [
        { name: "photos", filename: "x.png", type: "image/png", data: Buffer.from("%PDF-1.4 fake") },
      ]),
    );
    expect(notImage.status).toBe(415);
    const three = await postMultipart(
      c,
      `${c.base}/draft`,
      multipart(
        { notes: "Buxgalter kerak, Toshkent" },
        [1, 2, 3].map((n) => ({ name: "photos", filename: `${n}.png`, type: "image/png", data: PNG })),
      ),
    );
    expect(three.status).toBe(400);
    expect((await c.client.req("POST", `${c.base}/draft`, { notes: "short" })).status).toBe(400);
    expect((await c.client.req("POST", `${c.base}/draft`, { notes: "x".repeat(2001) })).status).toBe(400);
    expect(calls).toHaveLength(1);
  });

  it("allows 20 drafts an hour per company", async () => {
    const c = await company();
    for (let i = 0; i < 20; i++) expect((await c.client.req("POST", `${c.base}/draft`, { notes: `${NOTES} ${i}` })).status).toBe(201);
    const over = await c.client.req("POST", `${c.base}/draft`, { notes: NOTES });
    expect(over.status).toBe(429);
    expect(over.body.error.code).toBe("rate_limited");
  });
});

describe("the assistant's check", () => {
  const CHECK = {
    suggestions: [
      { code: "soft_skill_must_have", field: "mustHaves", index: 0, message: "Bu fazilat CV da ko‘rinmaydi.", replacement: null },
      {
        code: "duty_vague",
        field: "responsibilities",
        index: 1,
        message: "Aniqroq yozing.",
        replacement: "Har oy soliq hisobotlarini topshirish",
      },
    ],
  };

  it("calls the model once per content version and caches the result", async () => {
    const c = await company();
    const id = await draft(c, { ...CONTENT, mustHaves: ["Mas'uliyatli", "1C va Excel"] });
    const { provider, calls } = fakeProvider(() => CHECK);
    setAiProvider(provider);

    const first = await c.client.req("POST", `${c.base}/${id}/check`);
    expect(first.status).toBe(200);
    expect(first.body.ai).toBe("done");
    expect(calls).toHaveLength(1);
    expect(calls[0]!.system).toContain("Uzbek");
    const codes = first.body.suggestions.map((s: { code: string }) => s.code);
    expect(codes).toEqual(expect.arrayContaining(["soft_skill_must_have", "duty_vague", "short_description"]));
    expect(Object.keys(first.body).sort()).toEqual(["ai", "checkedAt", "suggestions"]);
    // Important first.
    const severities = first.body.suggestions.map((s: { severity: string }) => s.severity);
    expect(severities).toEqual([...severities].sort((a: string, b: string) => (a === b ? 0 : a === "important" ? -1 : 1)));
    const usage = await db.select().from(aiUsage);
    expect(usage[0]).toMatchObject({ task: "employer_vacancy_check", scope: "employer", companyId: c.companyId });

    // The same content: no second call; the posting carries the cached check.
    const again = await c.client.req("POST", `${c.base}/${id}/check`);
    expect(calls).toHaveLength(1);
    expect(again.body.suggestions).toEqual(first.body.suggestions);
    const read = await c.client.req("GET", `${c.base}/${id}`);
    expect(read.body.posting.assist.check.suggestions).toHaveLength(first.body.suggestions.length);

    // Dismissing hides one suggestion for this version.
    const target = first.body.suggestions.find((s: { code: string }) => s.code === "duty_vague");
    const dismissed = await c.client.req("POST", `${c.base}/${id}/check/${encodeURIComponent(target.id)}/dismiss`);
    expect(dismissed.status).toBe(200);
    expect(dismissed.body.suggestions.some((s: { id: string }) => s.id === target.id)).toBe(false);
    expect((await c.client.req("POST", `${c.base}/${id}/check/unknown/dismiss`)).status).toBe(404);

    // A change makes a new version: the cached check no longer applies and the next check calls again.
    const changed = await c.client.req("PATCH", `${c.base}/${id}`, { content: { ...CONTENT, title: "Bosh buxgalter" } });
    expect(changed.body.posting.assist.check).toBeNull();
    await c.client.req("POST", `${c.base}/${id}/check`);
    expect(calls).toHaveLength(2);
    // Suggestions never block publishing.
    expect((await c.client.req("POST", `${c.base}/${id}/publish`)).body.outcome).toBe("published");
  });

  it("runs the rules alone when there is no allowance, and tries the model again later", async () => {
    const c = await company();
    const id = await draft(c, { ...CONTENT, mustHaves: [] });
    const { provider, calls } = fakeProvider(() => CHECK);
    setAiProvider(provider);
    await db
      .update(companies)
      .set({ limits: { aiDailyUsd: 0 } })
      .where(eq(companies.id, c.companyId));
    const r = await c.client.req("POST", `${c.base}/${id}/check`);
    expect(r.body.ai).toBe("unavailable");
    expect(r.body.suggestions.map((s: { code: string }) => s.code)).toContain("no_must_haves");
    expect(calls).toHaveLength(0);
    await db.update(companies).set({ limits: {} }).where(eq(companies.id, c.companyId));
    expect((await c.client.req("POST", `${c.base}/${id}/check`)).body.ai).toBe("done");
    expect(calls).toHaveLength(1);
  });

  it("finds a live vacancy of the same company with a very similar title", async () => {
    const c = await company();
    const live = await draft(c);
    expect((await c.client.req("POST", `${c.base}/${live}/publish`)).body.outcome).toBe("published");
    const second = await draft(c);
    const r = await c.client.req("POST", `${c.base}/${second}/check`);
    expect(r.body.suggestions.find((s: { code: string }) => s.code === "duplicate_live")).toMatchObject({ params: { title: "Buxgalter" } });
  });
});

describe("pay hint", () => {
  async function collected(
    title: string,
    city: string,
    min: number,
    max: number,
    companyId: string | null = null,
    currency: "UZS" | "USD" = "UZS",
  ) {
    const v: ExtractedVacancy = {
      title,
      company: "Boshqa kompaniya",
      salaryMin: min,
      salaryMax: max,
      salaryCurrency: currency,
      salaryPeriod: "month",
      salaryGross: null,
      salaryNegotiable: false,
      salaryText: null,
      city,
      locationText: null,
      workFormat: null,
      schedule: null,
      experienceYearsMin: null,
      requirements: [],
      responsibilities: [],
      benefits: [],
      skills: [],
      languagesRequired: [],
      applyMethods: [{ type: "telegram", value: `hr_${randomUUID().slice(0, 8)}` }],
      deadline: null,
      postLanguage: "uz_latn",
      redFlags: [],
    };
    await db
      .insert(vacancies)
      .values({ ...vacancyValues(v, { postedAt: new Date(), rawText: title, extractedBy: "heuristic" }), companyId });
  }
  const hint = (c: Co, title: string, city?: string) =>
    c.client.req("GET", `${c.base}/pay-hint?title=${encodeURIComponent(title)}${city ? `&city=${encodeURIComponent(city)}` : ""}`);

  it("needs 8 salaries in the city, else 8 in the country, else nothing; leaves out the company's own and broken ranges", async () => {
    const c = await company();
    for (let i = 0; i < 7; i++) await collected("Buxgalter", "Tashkent", 6_000_000 + i * 500_000, 8_000_000 + i * 500_000);
    // Seven in the city and none elsewhere: no hint at all.
    let r = await hint(c, "Buxgalter", "Toshkent");
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ hint: null, usdUzsRate: config.USD_UZS_RATE });
    // The company's own vacancy and a broken range do not count.
    await collected("Buxgalter", "Tashkent", 7_000_000, 9_000_000, c.companyId);
    await collected("Buxgalter", "Tashkent", 5_000, 9_000_000);
    expect((await hint(c, "Buxgalter", "Toshkent")).body.hint).toBeNull();
    // An eighth in another city: the country has enough.
    await collected("Buxgalter", "Samarkand", 5_000_000, 6_000_000);
    r = await hint(c, "Buxgalter", "Toshkent");
    expect(r.body.hint).toMatchObject({ scope: "country", sample: 8 });
    // An eighth in the city: the city has enough.
    await collected("Buxgalter", "Tashkent", 9_000_000, 11_000_000);
    r = await hint(c, "Buxgalter", "Toshkent");
    expect(r.body.hint).toMatchObject({ scope: "city", sample: 8 });
    expect(r.body.hint.p25).toBeLessThanOrEqual(r.body.hint.median);
    expect(r.body.hint.median).toBeLessThanOrEqual(r.body.hint.p75);
    expect(Object.keys(r.body.hint).sort()).toEqual(["median", "p25", "p75", "sample", "scope"]);
    // Another company sees its own vacancy counted.
    const other = await company("verified", "Boshqa");
    expect((await hint(other, "Buxgalter", "Toshkent")).body.hint.sample).toBe(9);
    // An unrelated title has no hint.
    expect((await hint(c, "Payvandchi", "Toshkent")).body.hint).toBeNull();
  });

  it("feeds the below-market rule in the check", async () => {
    const c = await company();
    for (let i = 0; i < 8; i++) await collected("Buxgalter", "Tashkent", 6_000_000, 8_000_000);
    const id = await draft(c, { ...CONTENT, salaryMin: 2_000_000, salaryMax: 3_000_000 });
    const r = await c.client.req("POST", `${c.base}/${id}/check`);
    expect(r.body.suggestions.find((s: { code: string }) => s.code === "salary_below_market")).toMatchObject({
      severity: "important",
      params: { p25: 7_000_000, median: 7_000_000, sample: 8 },
    });
  });
});

describe("post again", () => {
  it("turns a closed vacancy into a new draft without the deadline", async () => {
    const c = await company();
    const deadline = new Date(Date.now() + 20 * DAY).toISOString().slice(0, 10);
    const id = await draft(c, { ...CONTENT, deadline });
    expect((await c.client.req("POST", `${c.base}/${id}/duplicate`)).status).toBe(409);
    await c.client.req("POST", `${c.base}/${id}/publish`);
    await c.client.req("POST", `${c.base}/${id}/close`, { reason: "filled" });
    const r = await c.client.req("POST", `${c.base}/${id}/duplicate`);
    expect(r.status).toBe(201);
    expect(r.body.posting).toMatchObject({ status: "draft", vacancyId: null, origin: "direct" });
    expect(r.body.posting.id).not.toBe(id);
    expect(r.body.posting.content).toMatchObject({ title: "Buxgalter", mustHaves: CONTENT.mustHaves, deadline: null });
    expect(r.body.posting.assist).toEqual({ suggested: [], leftOut: [], check: null });
    // Not for another company.
    const other = await company("verified", "Boshqa");
    expect((await other.client.req("POST", `${other.base}/${id}/duplicate`)).status).toBe(404);
  });
});

describe("access", () => {
  it("is for members only; another company gets 404 everywhere", async () => {
    const c = await company();
    const id = await draft(c);
    const other = await company("verified", "Boshqa");
    const foreign = `${E}/companies/${c.companyId}/postings`;
    for (const [method, url, body] of [
      ["POST", `${foreign}/draft`, { notes: NOTES }],
      ["GET", `${foreign}/pay-hint?title=Buxgalter`, undefined],
      ["POST", `${foreign}/${id}/check`, undefined],
      ["POST", `${foreign}/${id}/assist`, { action: "keep" }],
      ["POST", `${foreign}/${id}/duplicate`, undefined],
    ] as const) {
      expect((await other.client.req(method, url, body)).status, url).toBe(404);
    }
    // A member's check of another company's posting id is 404 too.
    expect((await other.client.req("POST", `${other.base}/${id}/check`)).status).toBe(404);
    config.EMPLOYER_SIDE = "off";
    expect((await c.client.req("POST", `${c.base}/draft`, { notes: NOTES })).status).toBe(404);
  });
});

describe("paste a post", () => {
  it("splits the requirements: the first 8 are must-haves, the next 8 nice-to-haves", async () => {
    const c = await company();
    const requirements = Array.from({ length: 11 }, (_, i) => `Talab ${i + 1}`);
    setAiProvider(
      fakeProvider(() => ({
        kind: "vacancy",
        vacancies: [
          {
            title: "Sotuvchi",
            company: null,
            salary_text: null,
            salary_min: null,
            salary_max: null,
            salary_currency: null,
            salary_period: null,
            salary_gross: null,
            salary_negotiable: false,
            city: null,
            location_text: null,
            work_format: null,
            schedule: null,
            experience_years_min: 0,
            requirements,
            responsibilities: [],
            benefits: [],
            skills: [],
            languages_required: [],
            apply_methods: [],
            deadline: null,
            red_flags: [],
          },
        ],
      })).provider,
    );
    const r = await c.client.req("POST", `${c.base}/parse`, {
      text: "Do‘konimizga xushmuomala sotuvchi kerak, tajriba bo‘lmasa ham o‘rgatamiz. Batafsil ma'lumot uchun yozing.",
    });
    expect(r.status).toBe(200);
    expect(r.body.content.mustHaves).toEqual(requirements.slice(0, 8));
    expect(r.body.content.niceToHaves).toEqual(requirements.slice(8));
  });
});

describe("migration posting_must_haves", () => {
  it("splits old lists without losing a line", async () => {
    const c = await company();
    const lines = [...Array.from({ length: 18 }, (_, i) => `Talab ${i + 1}`), "y".repeat(250)];
    const old = { ...CONTENT, requirements: lines, mustHaves: undefined, niceToHaves: undefined } as unknown as PostingContent;
    delete (old as Record<string, unknown>).mustHaves;
    delete (old as Record<string, unknown>).niceToHaves;
    const [withList] = await db.insert(postings).values({ companyId: c.companyId, content: old }).returning();
    const [empty] = await db
      .insert(postings)
      .values({ companyId: c.companyId, content: { title: "Bo‘sh" } })
      .returning();
    const [already] = await db
      .insert(postings)
      .values({ companyId: c.companyId, content: { title: "Yangi", mustHaves: ["A"], niceToHaves: [], requirements: ["A"] } })
      .returning();
    const file = readFileSync(new URL("../src/db/migrations/0030_posting_must_haves.sql", import.meta.url), "utf8");
    // Every statement after the column is added: the data change only, run again on these rows.
    for (const statement of file.split("--> statement-breakpoint").slice(1)) await db.execute(sql.raw(statement));

    const read = async (id: string) => (await db.query.postings.findFirst({ where: eq(postings.id, id) }))!.content;
    const migrated = await read(withList!.id);
    expect(migrated.mustHaves).toEqual(lines.slice(0, 8));
    expect(migrated.niceToHaves).toEqual(lines.slice(8, 16));
    expect(migrated.requirements).toEqual(lines.slice(0, 16));
    expect(migrated.description).toBe(`${DESCRIPTION}\n\n- Talab 17\n- Talab 18\n- ${"y".repeat(250)}`);
    expect(await read(empty!.id)).toEqual({ title: "Bo‘sh", mustHaves: [], niceToHaves: [], requirements: [] });
    expect(await read(already!.id)).toEqual({ title: "Yangi", mustHaves: ["A"], niceToHaves: [], requirements: ["A"] });
  });
});

describe("moderation pre-check", () => {
  it("is queued when a vacancy waits for review and shows its important items to the admin", async () => {
    const c = await company("unverified");
    const admin = await account("admin");
    const id = await draft(c, { ...CONTENT, mustHaves: ["Faqat ayollar", "1C va Excel"] });
    const r = await c.client.req("POST", `${c.base}/${id}/publish`);
    expect(r.body.outcome).toBe("pending_review");
    const jobs = await db.execute(sql`select 1 from pgboss.job where name = 'check-posting' and data->>'postingId' = ${id}`);
    expect(jobs.length).toBe(1);

    // Before the job runs, the queue shows no pre-check.
    let queue = await admin.client.req("GET", `${A}/postings`);
    expect(queue.body.items[0].precheck).toBeNull();

    const { provider, calls } = fakeProvider(() => ({ suggestions: [] }));
    setAiProvider(provider);
    expect(await precheckPosting(id)).toBe("checked");
    expect(calls).toHaveLength(1);
    expect(await precheckPosting(id)).toBe("cached");
    expect(calls).toHaveLength(1);
    const [usage] = await db
      .select()
      .from(aiUsage)
      .where(and(eq(aiUsage.companyId, c.companyId), eq(aiUsage.task, "employer_vacancy_check")));
    expect(usage!.userId).toBeNull();

    queue = await admin.client.req("GET", `${A}/postings`);
    const item = queue.body.items[0];
    expect(item.precheck.ai).toBe("done");
    expect(item.precheck.items.map((s: { code: string }) => s.code)).toEqual(["exclusionary_wording"]);
    expect(item.precheck.items.every((s: { severity: string }) => s.severity === "important")).toBe(true);
    expect(item.highlights).toEqual([]);
  });

  it("highlights risky sentences and stores only the rules when the company's allowance is used up", async () => {
    const c = await company("unverified");
    const admin = await account("admin");
    const id = await draft(c, { ...CONTENT, description: `${DESCRIPTION} Ishga kirish uchun oldindan to'lov qilish kerak.` });
    await c.client.req("POST", `${c.base}/${id}/publish`);
    const { provider, calls } = fakeProvider(() => ({ suggestions: [] }));
    setAiProvider(provider);
    await db
      .update(companies)
      .set({ limits: { aiDailyUsd: 0 } })
      .where(eq(companies.id, c.companyId));
    await precheckPosting(id);
    expect(calls).toHaveLength(0);
    const item = (await admin.client.req("GET", `${A}/postings`)).body.items[0];
    expect(item.precheck.ai).toBe("unavailable");
    expect(item.precheck.items.map((s: { code: string }) => s.code)).toContain("risk_words");
    expect(item.highlights).toEqual(["Ishga kirish uchun oldindan to'lov qilish kerak."]);
    // A posting that is not waiting for review is skipped.
    const other = await draft(c);
    expect(await precheckPosting(other)).toBe("skipped");
  });
});
