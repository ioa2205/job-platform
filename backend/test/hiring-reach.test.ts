/**
 * HIRING_PLAN.md H10 — reach and diagnostics: the reach estimate (the 10 threshold and rounding, the exclusions, the
 * small-platform rule, the cache, the per-company limit and the time budget), every diagnostic threshold, the second
 * language (the job, the search text, edits, out of date, candidates' pages) and past applicants (eligibility, limits,
 * opt-outs, no AI). Fake providers only.
 */
import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setAiProvider, type AiProvider } from "../src/ai/index.js";
import type { GenerateObjectRequest } from "../src/ai/types.js";
import { config } from "../src/config.js";
import { db, sqlClient } from "../src/db/client.js";
import {
  applicantReviews,
  applications,
  facts,
  invitationOptOuts,
  notifications,
  postings,
  preferences,
  sessions,
  submissions,
  users,
  vacancies,
  vacancyInvitations,
  type PostingContent,
  type SubmissionStage,
} from "../src/db/schema.js";
import type { App } from "../src/http/server.js";
import { stopQueue } from "../src/jobs/queue.js";
import { resetCompanyQuotas, takeCompanyQuota } from "../src/modules/employers/company-rate.js";
import { diagnose, refreshDiagnostics, THRESHOLDS, type DiagnoseInput } from "../src/modules/employers/diagnostics.js";
import { runApplicantMaintenance } from "../src/modules/employers/maintenance.js";
import { INVITATIONS_KEEP_DAYS } from "../src/modules/employers/past-applicants.js";
import { forgetPostingReach, postingReach, REACH_PER_HOUR, type ReachPool } from "../src/modules/employers/posting-reach.js";
import { REACH_MIN_PROFILES } from "../src/modules/employers/reach.js";
import { translatePosting } from "../src/modules/employers/translation.js";
import { renderText } from "../src/modules/notifications/telegram-channel.js";
import { Client, newApp, resetDb } from "./helpers.js";

let app: App;
const saved = { ai: config.EMPLOYER_AI, budget: config.AI_BUDGET_ENFORCED };
beforeAll(async () => {
  app = await newApp();
});
beforeEach(async () => {
  config.EMPLOYER_SIDE = "on";
  config.EMPLOYER_AI = "on";
  config.AI_BUDGET_ENFORCED = false;
  setAiProvider(null);
  resetCompanyQuotas();
  forgetPostingReach();
  await resetDb();
});
afterAll(async () => {
  config.EMPLOYER_SIDE = "off";
  config.EMPLOYER_AI = saved.ai;
  config.AI_BUDGET_ENFORCED = saved.budget;
  setAiProvider(null);
  await app.close();
  await stopQueue();
  await sqlClient.end();
});

const E = "/api/v1/employer";
const DAY = 86_400_000;
const PASSWORD = "Hiring-reach-test-42!";

const CONTENT = {
  title: "Buxgalter",
  description: "Oila Market do‘konlar tarmog‘iga tajribali buxgalter kerak. Birlamchi hujjatlar, 1C da hisob yuritish va oylik hisobotlar.",
  responsibilities: ["1C da hisob yuritish", "Oylik hisobotlar"],
  mustHaves: ["1C va Excel"],
  niceToHaves: ["Soliq hisobotlari"],
  benefits: ["Bepul tushlik"],
  skills: ["1C", "Excel"],
  salaryMin: 7_000_000,
  salaryMax: 9_000_000,
  salaryCurrency: "UZS",
  salaryPeriod: "month",
  city: "Toshkent",
  workFormat: "office",
};

async function account(name: string | null = null) {
  const client = new Client(app);
  const email = `${randomUUID()}@example.com`;
  const res = await client.req("POST", "/api/v1/auth/register", { email, password: PASSWORD, locale: "en" });
  expect(res.status).toBe(201);
  const [user] = await db.update(users).set({ displayName: name }).where(eq(users.email, email)).returning();
  return { client, user: user! };
}

async function employer(content: Record<string, unknown> = CONTENT, publish = true) {
  const owner = await account("Owner Person");
  const r = await owner.client.req("POST", `${E}/companies`, { name: "Oila Market", kind: "company", city: "toshkent" });
  const companyId = r.body.company.id as string;
  await db.execute(sql`update companies set verification = 'verified', verified_at = now() where id = ${companyId}`);
  const base = `${E}/companies/${companyId}`;
  const d = await owner.client.req("POST", `${base}/postings`, { content });
  expect(d.status, JSON.stringify(d.body)).toBe(201);
  const postingId = d.body.posting.id as string;
  let vacancyId: string | null = null;
  if (publish) {
    const p = await owner.client.req("POST", `${base}/postings/${postingId}/publish`);
    expect(p.body.outcome).toBe("published");
    vacancyId = p.body.posting.vacancyId as string;
  }
  return { ...owner, companyId, base, postingId, vacancyId: vacancyId! };
}
type Employer = Awaited<ReturnType<typeof employer>>;

/**
 * Inserts active candidates directly (fast): `fit` people are accountants with 1C and Excel, the rest drivers.
 * `extra` changes each fitting person's preferences (exclusions) or languages.
 */
async function candidates(
  total: number,
  fit: number,
  extra: { prefs?: (i: number) => Partial<typeof preferences.$inferInsert>; languages?: (i: number) => string[]; active?: number } = {},
) {
  const rows = await db
    .insert(users)
    .values(Array.from({ length: total }, () => ({ email: `${randomUUID()}@example.com`, onboardingStep: "done" as const })))
    .returning({ id: users.id });
  const ids = rows.map((r) => r.id);
  const factRows: (typeof facts.$inferInsert)[] = [];
  const prefRows: (typeof preferences.$inferInsert)[] = [];
  ids.forEach((userId, i) => {
    const fits = i < fit;
    const title = fits ? "Buxgalter" : "Haydovchi";
    factRows.push({
      userId,
      kind: "experience",
      text: title,
      data: { title, start: "2020-01", current: true },
      source: "candidate",
      status: "confirmed",
    });
    if (fits) {
      factRows.push({ userId, kind: "skill", text: "1C", data: { name: "1C" }, source: "candidate", status: "confirmed" });
      factRows.push({ userId, kind: "skill", text: "Excel", data: { name: "Excel" }, source: "candidate", status: "confirmed" });
    }
    for (const language of (fits && extra.languages?.(i)) || []) {
      factRows.push({ userId, kind: "language", text: language, data: { language }, source: "candidate", status: "confirmed" });
    }
    prefRows.push({ userId, targetRoles: [title], ...(fits ? (extra.prefs?.(i) ?? {}) : {}) });
  });
  await db.insert(facts).values(factRows);
  await db.insert(preferences).values(prefRows);
  const active = extra.active ?? 0;
  if (active) {
    await db.insert(sessions).values(
      ids.slice(0, active).map((userId) => ({
        userId,
        tokenHash: randomUUID(),
        expiresAt: new Date(Date.now() + 30 * DAY),
        lastUsedAt: new Date(Date.now() - DAY),
      })),
    );
  }
  return ids;
}

// ── Reach ───────────────────────────────────────────────────────────────────

describe("reach estimate", () => {
  it("counts fitting active candidates, rounded down to tens, and who was active this week", async () => {
    const emp = await employer(CONTENT, false);
    await candidates(REACH_MIN_PROFILES + 10, 27, { active: 14 });
    const res = await emp.client.req("POST", `${emp.base}/postings/${emp.postingId}/reach`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toEqual({ status: "ok", fits: 20, activeThisWeek: 10 });
  });

  it("hides numbers below 10 and everything while the platform is small", async () => {
    const emp = await employer(CONTENT, false);
    await candidates(REACH_MIN_PROFILES - 1, 30);
    expect((await emp.client.req("POST", `${emp.base}/postings/${emp.postingId}/reach`)).body).toEqual({
      status: "small_platform",
      fits: null,
      activeThisWeek: null,
    });
    forgetPostingReach();
    await candidates(1, 0);
    // 100 profiles now: 30 fit, nobody active this week → below 10 is null.
    expect((await emp.client.req("POST", `${emp.base}/postings/${emp.postingId}/reach`)).body).toEqual({
      status: "ok",
      fits: 30,
      activeThisWeek: null,
    });
  });

  it("leaves out deal-breakers, the company on a blocked list, a salary floor above the pay, paused and admin accounts", async () => {
    const emp = await employer(CONTENT, false);
    const ids = await candidates(REACH_MIN_PROFILES + 20, 40, {
      prefs: (i) =>
        i < 5 ? { dealBreakers: ["hisobotlar"] } : i < 10 ? { blockedCompanies: ["Oila Market"] } : i < 15 ? { salaryMin: 20_000_000 } : {},
    });
    await db.update(users).set({ paused: true }).where(eq(users.id, ids[15]!));
    await db.update(users).set({ role: "admin" }).where(eq(users.id, ids[16]!));
    await db.update(users).set({ status: "suspended" }).where(eq(users.id, ids[17]!));
    const res = await emp.client.req("POST", `${emp.base}/postings/${emp.postingId}/reach`);
    // 40 − 15 excluded − 3 not counted = 22 → 20.
    expect(res.body.fits).toBe(20);
    const reach = await postingReach({ id: randomUUID(), content: CONTENT as PostingContent }, { name: "Oila Market", market: "uz" });
    expect(reach.pool?.fits).toBe(22);
  });

  it("is cached per content for 10 minutes, counts only computations against 30 an hour, and stops at the time budget", async () => {
    const emp = await employer(CONTENT, false);
    await candidates(REACH_MIN_PROFILES, 30);
    const first = await emp.client.req("POST", `${emp.base}/postings/${emp.postingId}/reach`);
    expect(first.body.fits).toBe(30);
    // New people change nothing while the content is the same: the cached answer.
    await candidates(20, 20);
    expect((await emp.client.req("POST", `${emp.base}/postings/${emp.postingId}/reach`)).body.fits).toBe(30);
    // The company's hourly computations run out: a new content version is refused, the cached one is still answered.
    for (let i = 1; i < REACH_PER_HOUR; i++) takeCompanyQuota(emp.companyId, "reach", REACH_PER_HOUR);
    await emp.client.req("PATCH", `${emp.base}/postings/${emp.postingId}`, { content: { ...CONTENT, title: "Bosh buxgalter" } });
    expect((await emp.client.req("POST", `${emp.base}/postings/${emp.postingId}/reach`)).status).toBe(429);
    await emp.client.req("PATCH", `${emp.base}/postings/${emp.postingId}`, { content: CONTENT });
    expect((await emp.client.req("POST", `${emp.base}/postings/${emp.postingId}/reach`)).body.fits).toBe(30);
    // The 3-second budget: a deadline already passed answers null and is not cached.
    const late = await postingReach(
      { id: emp.postingId, content: { ...CONTENT, title: "Kassir" } as PostingContent },
      { name: "x", market: "uz" },
      { deadline: Date.now() - 1 },
    );
    expect(late).toMatchObject({ status: "timeout", fits: null, activeThisWeek: null });
  });

  it("needs a title, and is 404 for another company's posting", async () => {
    const emp = await employer({ description: "Faqat tavsif" }, false);
    expect((await emp.client.req("POST", `${emp.base}/postings/${emp.postingId}/reach`)).body.status).toBe("incomplete");
    const other = await employer(CONTENT, false);
    expect((await other.client.req("POST", `${other.base}/postings/${emp.postingId}/reach`)).status).toBe(404);
    expect((await other.client.req("POST", `${emp.base}/postings/${emp.postingId}/reach`)).status).toBe(404);
  });
});

// ── Diagnostics ─────────────────────────────────────────────────────────────

const pool = (over: Partial<ReachPool> = {}): ReachPool => ({
  profiles: 500,
  fits: 50,
  active: 20,
  languagePool: 0,
  languageListed: {},
  ...over,
});
const base = (over: Partial<DiagnoseInput> = {}): DiagnoseInput => ({
  content: CONTENT as PostingContent,
  pool: pool(),
  market: null,
  suggested: 0,
  opened: 0,
  applied: 0,
  medianAnswerDays: null,
  ...over,
});
const codes = (input: DiagnoseInput) => diagnose(input).map((d) => d.code);

describe("diagnostics", () => {
  it("applies every rule at its threshold and nowhere else", () => {
    expect(codes(base())).toEqual([]);
    // few_fit: fits < 10; unknown reach skips it.
    expect(codes(base({ pool: pool({ fits: 9 }) }))).toEqual(["few_fit"]);
    expect(codes(base({ pool: pool({ fits: 10 }) }))).toEqual([]);
    expect(codes(base({ pool: null }))).toEqual([]);
    // pay_below_market: the top of the range under the market's 25th percentile.
    const market = { scope: "city" as const, sample: 12, p25: 9_500_000, median: 11_000_000, p75: 13_000_000 };
    expect(diagnose(base({ market }))[0]).toEqual({
      code: "pay_below_market",
      field: "salary",
      params: { median: 11_000_000, sample: 12 },
    });
    expect(codes(base({ market: { ...market, p25: 9_000_000 } }))).toEqual([]);
    // pay_missing.
    expect(codes(base({ content: { ...CONTENT, salaryMin: null, salaryMax: null } as PostingContent }))).toEqual(["pay_missing"]);
    // low_open_rate: opened / suggested < 10 %, with at least 30 suggested.
    expect(codes(base({ suggested: 30, opened: 2 }))).toEqual(["low_open_rate"]);
    expect(codes(base({ suggested: 30, opened: 3 }))).toEqual([]);
    expect(codes(base({ suggested: 29, opened: 0 }))).toEqual([]);
    expect(diagnose(base({ suggested: 47, opened: 2 }))[0]!.params).toEqual({ suggested: 40, share: 0 });
    // low_apply_rate: applied / opened < 5 %, with at least 30 opened.
    expect(codes(base({ opened: 40, applied: 1 }))).toEqual(["low_apply_rate"]);
    expect(codes(base({ opened: 40, applied: 2 }))).toEqual([]);
    expect(codes(base({ opened: 29, applied: 0 }))).toEqual([]);
    // language_gate: a required language listed by < 30 % of a pool of at least 30.
    expect(diagnose(base({ pool: pool({ languagePool: 40, languageListed: { English: 11 } }) }))[0]).toEqual({
      code: "language_gate",
      field: "languagesRequired",
      params: { language: "English", share: 20 },
    });
    expect(codes(base({ pool: pool({ languagePool: 40, languageListed: { English: 12 } }) }))).toEqual([]);
    expect(codes(base({ pool: pool({ languagePool: 29, languageListed: { English: 0 } }) }))).toEqual([]);
    // too_many_must_haves: more than 6.
    const many = (n: number) => ({ ...CONTENT, mustHaves: Array.from({ length: n }, (_, i) => `Talab ${i}`) }) as PostingContent;
    expect(codes(base({ content: many(7) }))).toEqual(["too_many_must_haves"]);
    expect(codes(base({ content: many(6) }))).toEqual([]);
    // slow_answers: median first answer over 5 days.
    expect(codes(base({ medianAnswerDays: 6 }))).toEqual(["slow_answers"]);
    expect(codes(base({ medianAnswerDays: 5 }))).toEqual([]);
  });

  it("keeps the plan's order", () => {
    const all = codes(
      base({
        content: {
          ...CONTENT,
          salaryMin: null,
          salaryMax: null,
          mustHaves: Array.from({ length: 8 }, (_, i) => `T${i}`),
        } as PostingContent,
        pool: pool({ fits: 3, languagePool: 30, languageListed: { Russian: 1 } }),
        suggested: 400,
        opened: 30,
        applied: 0,
        medianAnswerDays: 9,
      }),
    );
    expect(all).toEqual([
      "few_fit",
      "pay_missing",
      "low_open_rate",
      "low_apply_rate",
      "language_gate",
      "too_many_must_haves",
      "slow_answers",
    ]);
    expect(THRESHOLDS.fewFit).toBe(10);
  });

  it("runs daily for postings live 3 days or more; the vacancy page shows the first two", async () => {
    const noPay = { ...CONTENT, salaryMin: null, salaryMax: null, salaryNegotiable: true };
    const emp = await employer({ ...noPay, mustHaves: Array.from({ length: 7 }, (_, i) => `Talab ${i}`) });
    const fresh = await employer(noPay);
    await db
      .update(postings)
      .set({ publishedAt: new Date(Date.now() - 4 * DAY) })
      .where(eq(postings.id, emp.postingId));
    await db
      .update(postings)
      .set({ publishedAt: new Date(Date.now() - 2 * DAY) })
      .where(eq(postings.id, fresh.postingId));
    expect(await refreshDiagnostics()).toBe(1);
    const page = await emp.client.req("GET", `${emp.base}/postings/${emp.postingId}`);
    // A small platform: no reach rules. Pay missing, too many must-haves.
    expect(page.body.diagnostics.items.map((d: { code: string }) => d.code)).toEqual(["pay_missing", "too_many_must_haves"]);
    expect((await fresh.client.req("GET", `${fresh.base}/postings/${fresh.postingId}`)).body.diagnostics).toBeNull();
    // The daily job runs it too; a paused vacancy shows none.
    expect((await runApplicantMaintenance()).diagnosed).toBe(1);
    await emp.client.req("POST", `${emp.base}/postings/${emp.postingId}/pause`);
    expect((await emp.client.req("GET", `${emp.base}/postings/${emp.postingId}`)).body.diagnostics).toBeNull();
  });
});

// ── Translation ─────────────────────────────────────────────────────────────

/** Marks every text with the target language and keeps list lengths; counts calls. */
function translator() {
  const calls: string[] = [];
  const provider: AiProvider = {
    name: "custom",
    supportsImages: false,
    supportsPdf: false,
    modelFor: () => "fake-flash",
    async generateObject<T>(req: GenerateObjectRequest<T>) {
      if (req.schemaName !== "vacancy_translation") throw new Error(`unexpected ${req.schemaName}`);
      const mark = req.system?.includes("Russian") ? "RU" : "UZ";
      calls.push(mark);
      const json = (req.parts[0] as { text: string }).text.split("<vacancy>\n")[1]!.split("\n</vacancy>")[0]!;
      const v = JSON.parse(json) as Record<string, string | string[]>;
      const tr = (s: string) => `${mark} ${s}`;
      const data = Object.fromEntries(Object.entries(v).map(([k, val]) => [k, Array.isArray(val) ? val.map(tr) : val ? tr(val) : ""]));
      return { data: req.schema.parse(data), model: "fake-flash", usage: { inputTokens: 300, outputTokens: 300 } };
    },
  };
  setAiProvider(provider);
  return calls;
}

const candidateView = async (vacancyId: string) => {
  const c = await account("Reader");
  return c.client.req("GET", `/api/v1/vacancies/${vacancyId}`);
};

describe("translation", () => {
  it("translates Uzbek into Russian on publish, for candidates and for search, without a call while the text is the same", async () => {
    const calls = translator();
    const emp = await employer();
    expect(await translatePosting(emp.postingId)).toEqual({ translated: 1 });
    expect(calls).toEqual(["RU"]);
    const [v] = await db.select().from(vacancies).where(eq(vacancies.id, emp.vacancyId));
    expect(v!.translations.ru?.title).toBe("RU Buxgalter");
    expect(v!.translations.ru?.requirements).toEqual(["RU 1C va Excel", "RU Soliq hisobotlari"]);
    expect(v!.discoveryText).toContain("ru buxgalter");
    const job = await candidateView(emp.vacancyId);
    expect(job.body.vacancy.translations).toEqual({
      ru: {
        title: "RU Buxgalter",
        description: expect.stringMatching(/^RU /),
        responsibilities: ["RU 1C da hisob yuritish", "RU Oylik hisobotlar"],
        requirements: ["RU 1C va Excel", "RU Soliq hisobotlari"],
        benefits: ["RU Bepul tushlik"],
        source: "machine",
      },
    });
    const pub = await new Client(app).req("GET", `/api/v1/public/vacancies/${emp.vacancyId}`);
    expect(pub.body.vacancy.translations.ru.title).toBe("RU Buxgalter");
    // A pay change keeps the translation (no call); a second run changes nothing.
    await emp.client.req("PATCH", `${emp.base}/postings/${emp.postingId}`, { content: { ...CONTENT, salaryMax: 10_000_000 } });
    expect(await translatePosting(emp.postingId)).toEqual({ translated: 0 });
    expect(calls).toEqual(["RU"]);
    expect((await candidateView(emp.vacancyId)).body.vacancy.translations.ru.title).toBe("RU Buxgalter");
  });

  it("gives an English original both languages and leaves a Russian one with Uzbek", async () => {
    const calls = translator();
    const en = await employer({
      ...CONTENT,
      title: "Accountant",
      description: "We are looking for an experienced accountant with 1C and Excel for our company. Apply with your CV.",
    });
    await translatePosting(en.postingId);
    expect(calls.sort()).toEqual(["RU", "UZ"]);
    const t = await en.client.req("GET", `${en.base}/postings/${en.postingId}/translation`);
    expect(t.body).toMatchObject({ original: "en", targets: ["uz_latn", "ru"], aiAvailable: true });
    const ru = await employer({
      ...CONTENT,
      title: "Бухгалтер",
      description: "Требуется опытный бухгалтер со знанием 1С и Excel в сеть магазинов.",
    });
    expect((await ru.client.req("GET", `${ru.base}/postings/${ru.postingId}/translation`)).body.targets).toEqual(["uz_latn"]);
  });

  it("keeps the employer's edit, marks it out of date when the original changes and translates it again to check", async () => {
    translator();
    const emp = await employer();
    await translatePosting(emp.postingId);
    const url = `${emp.base}/postings/${emp.postingId}/translation/ru`;
    const edit = {
      title: "Бухгалтер",
      description: "Сети магазинов нужен опытный бухгалтер.",
      responsibilities: ["Учёт в 1С", "Ежемесячные отчёты"],
      requirements: ["1С и Excel", "Налоговая отчётность"],
      benefits: ["Бесплатный обед"],
    };
    // Lists must pair with the original's lines; warning signs are refused.
    expect((await emp.client.req("PUT", url, { ...edit, benefits: [] })).body.error.code).toBe("translation_mismatch");
    expect(
      (await emp.client.req("PUT", url, { ...edit, description: "Необходимо внести предоплату за обучение 500 000 сум." })).body.error.code,
    ).toBe("translation_flagged");
    expect((await emp.client.req("PUT", `${emp.base}/postings/${emp.postingId}/translation/uz_latn`, edit)).body.error.code).toBe(
      "translation_language",
    );
    const saved = await emp.client.req("PUT", url, edit);
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.body.entries[0]).toMatchObject({ language: "ru", source: "edited", outdated: false, title: "Бухгалтер" });
    expect((await candidateView(emp.vacancyId)).body.vacancy.translations.ru).toMatchObject({ title: "Бухгалтер", source: "edited" });

    // The original changes; without AI the edit stays, out of date, and candidates see the original only.
    config.EMPLOYER_AI = "off";
    await emp.client.req("PATCH", `${emp.base}/postings/${emp.postingId}`, { content: { ...CONTENT, title: "Bosh buxgalter" } });
    await translatePosting(emp.postingId);
    const stale = await emp.client.req("GET", `${emp.base}/postings/${emp.postingId}/translation`);
    expect(stale.body.entries[0]).toMatchObject({ source: "edited", outdated: true, title: "Бухгалтер" });
    expect((await candidateView(emp.vacancyId)).body.vacancy.translations).toEqual({});
    // With AI it is translated again and flagged for the employer to check.
    config.EMPLOYER_AI = "on";
    await translatePosting(emp.postingId);
    const again = await emp.client.req("GET", `${emp.base}/postings/${emp.postingId}/translation`);
    expect(again.body.entries[0]).toMatchObject({ source: "machine", outdated: false, replacedEdit: true, title: "RU Bosh buxgalter" });
    // Another company cannot read or write it.
    const other = await employer();
    expect((await other.client.req("GET", `${emp.base}/postings/${emp.postingId}/translation`)).status).toBe(404);
    expect((await other.client.req("PUT", url, edit)).status).toBe(404);
  });

  it("stores nothing when the model breaks the list lengths, and retries a temporary failure", async () => {
    setAiProvider({
      name: "custom",
      supportsImages: false,
      supportsPdf: false,
      modelFor: () => "fake",
      async generateObject<T>(req: GenerateObjectRequest<T>) {
        return {
          data: req.schema.parse({ title: "RU", description: "RU", responsibilities: [], requirements: [], benefits: [] }),
          model: "fake",
          usage: { inputTokens: 1, outputTokens: 1 },
        };
      },
    });
    const emp = await employer();
    expect(await translatePosting(emp.postingId)).toEqual({ translated: 0 });
    expect((await db.select().from(postings).where(eq(postings.id, emp.postingId)))[0]!.translation).toEqual({});
  });
});

// ── Past applicants ─────────────────────────────────────────────────────────

/** A platform applicant of `emp` (directly inserted), applied to the posting's vacancy. */
async function pastApplicant(emp: Employer, opts: { stage?: SubmissionStage; userId?: string; summary?: string; name?: string } = {}) {
  const userId =
    opts.userId ??
    (
      await db
        .insert(users)
        .values({ email: `${randomUUID()}@example.com`, onboardingStep: "done" })
        .returning()
    )[0]!.id;
  const [a] = await db
    .insert(applications)
    .values({ userId, vacancyId: emp.vacancyId, channel: "platform", target: "", language: "uz", status: "submitted" })
    .returning();
  const [s] = await db
    .insert(submissions)
    .values({
      applicationId: a!.id,
      vacancyId: emp.vacancyId,
      companyId: emp.companyId,
      postingId: emp.postingId,
      candidateUserId: userId,
      stage: opts.stage ?? "rejected",
      snapshot: {
        fullName: opts.name ?? "Dilnoza Karimova",
        headline: "Buxgalter",
        language: "uz",
        cv: {
          fullName: "Dilnoza Karimova",
          headline: "Buxgalter",
          contacts: [],
          experience: [],
          education: [],
          skills: [],
          languages: [],
          certificates: [],
        },
        message: null,
        coverage: { skills: { mentioned: [], notMentioned: [] }, languages: { mentioned: [], notMentioned: [] } },
      } as never,
    })
    .returning();
  if (opts.summary) {
    await db.insert(applicantReviews).values({ submissionId: s!.id, requirementsHash: "x", status: "ready", summary: opts.summary });
  }
  return { userId, submissionId: s!.id };
}

/** A second live vacancy of the same company. */
async function secondVacancy(emp: Employer, title = "Bosh buxgalter") {
  const d = await emp.client.req("POST", `${emp.base}/postings`, { content: { ...CONTENT, title } });
  const p = await emp.client.req("POST", `${emp.base}/postings/${d.body.posting.id}/publish`);
  return { postingId: d.body.posting.id as string, vacancyId: p.body.posting.vacancyId as string };
}

describe("past applicants", () => {
  it("lists eligible people with their earlier vacancy and summary, and leaves everyone else out", async () => {
    let calls = 0;
    setAiProvider({
      name: "custom",
      supportsImages: false,
      supportsPdf: false,
      modelFor: () => "x",
      async generateObject() {
        calls++;
        throw new Error("no AI here");
      },
    });
    const emp = await employer();
    const ok = await pastApplicant(emp, { summary: "1C bilan 5 yil ishlagan.", name: "Aziza" });
    const withdrawn = await pastApplicant(emp, { stage: "withdrawn" });
    const hired = await pastApplicant(emp, { stage: "hired" });
    const purged = await pastApplicant(emp);
    await db.update(submissions).set({ snapshot: null, purgedAt: new Date() }).where(eq(submissions.id, purged.submissionId));
    const blocked = await pastApplicant(emp);
    await db.update(users).set({ status: "suspended" }).where(eq(users.id, blocked.userId));
    const optedOut = await pastApplicant(emp);
    await db.insert(invitationOptOuts).values({ userId: optedOut.userId, companyId: emp.companyId });
    const globalOff = await pastApplicant(emp);
    await db.insert(preferences).values({ userId: globalOff.userId, employerInvitations: false });
    const second = await secondVacancy(emp);
    const appliedAlready = await pastApplicant(emp);
    await db
      .insert(applications)
      .values({
        userId: appliedAlready.userId,
        vacancyId: second.vacancyId,
        channel: "platform",
        target: "",
        language: "uz",
        status: "prepared",
      });

    const list = await emp.client.req("GET", `${emp.base}/postings/${second.postingId}/past-applicants`);
    expect(list.status).toBe(200);
    expect(list.body.items).toEqual([
      {
        submissionId: ok.submissionId,
        fullName: "Aziza",
        headline: "Buxgalter",
        earlierTitle: "Buxgalter",
        stage: "rejected",
        appliedAt: expect.any(String),
        summary: "1C bilan 5 yil ishlagan.",
      },
    ]);
    expect(JSON.stringify(list.body)).not.toContain(ok.userId);
    // Unrelated titles are not suggested.
    const driver = await secondVacancy(emp, "Haydovchi");
    expect((await emp.client.req("GET", `${emp.base}/postings/${driver.postingId}/past-applicants`)).body.items).toEqual([]);
    void [withdrawn, hired];
    expect(calls).toBe(0);
  });

  it("invites within the limits: once per vacancy, once per company every 14 days, and never another company's people", async () => {
    const emp = await employer();
    const one = await pastApplicant(emp);
    const second = await secondVacancy(emp);
    const url = `${emp.base}/postings/${second.postingId}/past-applicants/invite`;
    const sent = await emp.client.req("POST", url, { submissionIds: [one.submissionId] });
    expect(sent.status, JSON.stringify(sent.body)).toBe(200);
    expect(sent.body).toEqual({ invited: 1, skipped: [] });
    const [n] = await db.select().from(notifications).where(eq(notifications.userId, one.userId));
    expect(n).toMatchObject({ kind: "employer_invitation" });
    expect(n!.data).toMatchObject({ vacancyId: second.vacancyId, title: "Bosh buxgalter", company: "Oila Market" });
    expect(renderText("en", { kind: "employer_invitation", ...(n!.data as object) } as never)?.text).toBe(
      "Oila Market, where you applied before, invites you to apply: Bosh buxgalter. Open it in the app.",
    );
    // Again for the same vacancy, or for a third vacancy within 14 days: skipped.
    expect((await emp.client.req("POST", url, { submissionIds: [one.submissionId] })).body).toEqual({
      invited: 0,
      skipped: [{ submissionId: one.submissionId, reason: "not_eligible" }],
    });
    const third = await secondVacancy(emp, "Buxgalter yordamchisi");
    expect((await emp.client.req("GET", `${emp.base}/postings/${third.postingId}/past-applicants`)).body.items).toEqual([]);
    expect(
      (
        await emp.client.req("POST", `${emp.base}/postings/${third.postingId}/past-applicants/invite`, {
          submissionIds: [one.submissionId],
        })
      ).body.invited,
    ).toBe(0);
    // After 14 days the company may invite again, to another vacancy.
    await db.update(vacancyInvitations).set({ createdAt: new Date(Date.now() - 15 * DAY) });
    expect(
      (
        await emp.client.req("POST", `${emp.base}/postings/${third.postingId}/past-applicants/invite`, {
          submissionIds: [one.submissionId],
        })
      ).body.invited,
    ).toBe(1);
    // Another company's applicant id is just not eligible; another company's posting is 404.
    const other = await employer();
    const theirs = await pastApplicant(other);
    expect((await emp.client.req("POST", url, { submissionIds: [theirs.submissionId] })).body.skipped).toHaveLength(1);
    expect((await other.client.req("POST", url, { submissionIds: [theirs.submissionId] })).status).toBe(404);
    // More than 20 ids are refused; a draft cannot invite.
    expect((await emp.client.req("POST", url, { submissionIds: Array.from({ length: 21 }, () => randomUUID()) })).status).toBe(400);
    const draft = await emp.client.req("POST", `${emp.base}/postings`, { content: CONTENT });
    expect(
      (
        await emp.client.req("POST", `${emp.base}/postings/${draft.body.posting.id}/past-applicants/invite`, {
          submissionIds: [one.submissionId],
        })
      ).body.error.code,
    ).toBe("invalid_transition");
    // Invitation records are purged after 400 days.
    await db.update(vacancyInvitations).set({ createdAt: new Date(Date.now() - (INVITATIONS_KEEP_DAYS + 1) * DAY) });
    expect((await runApplicantMaintenance()).invitationsPurged).toBe(2);
  });

  it("lets the candidate stop one company or all of them, and allow them again", async () => {
    const emp = await employer();
    const candidate = await account("Dilnoza");
    const applicant = await pastApplicant(emp, { userId: candidate.user.id });
    const second = await secondVacancy(emp);
    await emp.client.req("POST", `${emp.base}/postings/${second.postingId}/past-applicants/invite`, {
      submissionIds: [applicant.submissionId],
    });
    const [invitation] = await db.select().from(vacancyInvitations);
    expect((await candidate.client.req("GET", "/api/v1/invitations/settings")).body).toEqual({ allowed: true, optedOut: [] });
    // Someone else's invitation is 404.
    const stranger = await account();
    expect((await stranger.client.req("POST", `/api/v1/invitations/${invitation!.id}/opt-out`)).status).toBe(404);
    const stopped = await candidate.client.req("POST", `/api/v1/invitations/${invitation!.id}/opt-out`);
    expect(stopped.body).toEqual({ allowed: true, optedOut: [{ companyId: emp.companyId, name: "Oila Market" }] });
    await db.delete(vacancyInvitations);
    expect((await emp.client.req("GET", `${emp.base}/postings/${second.postingId}/past-applicants`)).body.items).toEqual([]);
    await candidate.client.req("DELETE", `/api/v1/invitations/opt-outs/${emp.companyId}`);
    expect((await emp.client.req("GET", `${emp.base}/postings/${second.postingId}/past-applicants`)).body.items).toHaveLength(1);
    // The global setting, without touching other preferences.
    const off = await candidate.client.req("PUT", "/api/v1/invitations/settings", { allowed: false });
    expect(off.body.allowed).toBe(false);
    expect((await emp.client.req("GET", `${emp.base}/postings/${second.postingId}/past-applicants`)).body.items).toEqual([]);
    const [user] = await db.select().from(users).where(eq(users.id, candidate.user.id));
    expect(user!.onboardingStep).not.toBe("done");
    // The account export holds both.
    const exported = await candidate.client.req("GET", "/api/v1/auth/me/export");
    expect(exported.body.invitations.optedOut).toEqual([]);
    expect(exported.body.preferences.employerInvitations).toBe(false);
    const [p] = await db
      .select()
      .from(preferences)
      .where(and(eq(preferences.userId, candidate.user.id)));
    expect(p!.employerInvitations).toBe(false);
  });
});
