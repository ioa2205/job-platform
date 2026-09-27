import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../src/db/client.js";
import { listings, serviceCredentials, sources, vacancies } from "../src/db/schema.js";
import type * as HttpModule from "../src/lib/http.js";
import { resetDb } from "./helpers.js";

// Every call to HeadHunter goes through fetchTrusted; the fake below plays the HH API.
const hh = vi.hoisted(() => ({ calls: [] as { url: string; auth?: string; body?: string }[], tokens: 0, revoked: new Set<string>() }));
vi.mock("../src/lib/http.js", async (importOriginal) => {
  const real = await importOriginal<typeof HttpModule>();
  const reply = (status: number, body: unknown) => ({ status, body: Buffer.from(JSON.stringify(body)), contentType: "application/json" });
  return {
    ...real,
    fetchTrusted: vi.fn(async (url: string, opts: { headers?: Record<string, string>; body?: string } = {}) => {
      hh.calls.push({ url, auth: opts.headers?.authorization, body: opts.body });
      if (url.endsWith("/token")) {
        if (!opts.body?.includes("client_id=test-client")) return reply(400, { error: "invalid_request" });
        hh.tokens++;
        return reply(200, { access_token: `app-token-${hh.tokens}`, token_type: "bearer" });
      }
      const token = opts.headers?.authorization?.replace("Bearer ", "") ?? "";
      if (!token || hh.revoked.has(token)) return reply(403, { errors: [{ type: "oauth", value: "token_revoked" }] });
      if (url.includes("/vacancies/404")) return reply(404, { errors: [{ type: "not_found" }] });
      if (/\/vacancies\/\d+/.test(url)) return reply(200, VACANCY);
      return reply(200, {
        items: [{ ...VACANCY, description: undefined, snippet: { requirement: "Excel", responsibility: null } }],
        pages: 1,
      });
    }),
  };
});

const { hhGet } = await import("../src/modules/sources/hh-auth.js");
const { hhToVacancy, readDescription } = await import("../src/modules/sources/hh.js");
const { collectSource } = await import("../src/modules/sources/collector.js");
const { processListing } = await import("../src/modules/vacancies/pipeline.js");

// Synthetic vacancy in HH's API shape (no real employer or person).
const VACANCY = {
  id: "100200300",
  name: "Бухгалтер",
  alternate_url: "https://hh.uz/vacancy/100200300?tech_source=api",
  published_at: "2026-09-28T09:00:00+0500",
  archived: false,
  employer: { name: "Test Savdo LLC", trusted: true },
  area: { id: "2759", name: "Ташкент" },
  address: { raw: "Ташкент, Чиланзарский район" },
  salary_range: { from: 150000, to: 200000, currency: "UZS", gross: false, mode: { id: "SHIFT", name: "За смену" } },
  experience: { id: "between1And3", name: "От 1 года до 3 лет" },
  employment_form: { id: "FULL", name: "Полная" },
  work_format: [{ id: "ON_SITE", name: "На месте работодателя" }],
  work_schedule_by_days: [{ id: "TWO_ON_TWO_OFF", name: "2/2" }],
  key_skills: [{ name: "1С: Бухгалтерия" }, { name: "Английский язык" }, { name: "MS Excel" }],
  languages: [{ id: "rus", name: "Русский", level: { id: "c2", name: "C2" } }],
  contacts: { email: "HR@test-savdo.example", phones: [{ country: "998", city: "90", number: "1234567" }] },
  response_url: null,
  description:
    "<p>Мы растём.</p><p><strong>Обязанности:</strong></p><ul><li>Ведение первичной документации;</li><li><p>Сверка с контрагентами</p></li></ul>" +
    "<p><strong>Требования:</strong></p><ul><li>Опыт в 1С от 1 года</li></ul><h3>What we offer</h3><ul><li>Official employment</li></ul>",
};

beforeEach(async () => {
  await resetDb();
  hh.calls.length = 0;
  hh.revoked.clear();
});

describe("HeadHunter mapping", () => {
  it("maps structured fields without AI", () => {
    const { vacancy: v, text } = hhToVacancy(VACANCY);
    expect(v).toMatchObject({
      title: "Бухгалтер",
      company: "Test Savdo LLC",
      salaryMin: 150000,
      salaryMax: 200000,
      salaryCurrency: "UZS",
      salaryPeriod: "day",
      salaryGross: false,
      city: "Tashkent",
      workFormat: "office",
      schedule: "shift",
      experienceYearsMin: 1,
      responsibilities: ["Ведение первичной документации", "Сверка с контрагентами"],
      requirements: ["Опыт в 1С от 1 года"],
      benefits: ["Official employment"],
    });
    expect(v.languagesRequired.sort()).toEqual(["English", "Russian"]);
    expect(v.skills).not.toContain("Английский язык");
    expect(v.applyMethods).toEqual([
      { type: "hh", value: "https://hh.uz/vacancy/100200300" },
      { type: "email", value: "hr@test-savdo.example" },
      { type: "phone", value: "+998901234567" },
    ]);
    expect(v.salaryText).toBe("150 000 – 200 000 UZS (за смену), на руки");
    expect(text).toContain("- Сверка с контрагентами");
  });

  it("reads sections from plain paragraphs and nested markup", () => {
    const d = readDescription(
      "<p><b>Talablar:</b></p><ul><li><p>Excel</p></li></ul><p>A long paragraph that is not a heading at all, it describes the company in detail.</p><ul><li>Ignored</li></ul>",
    );
    expect(d.requirements).toEqual(["Excel"]);
    expect(d.responsibilities).toEqual([]);
  });
});

describe("HeadHunter application token", () => {
  it("is obtained once, stored encrypted, and reused", async () => {
    const before = hh.tokens;
    await hhGet("/vacancies", new URLSearchParams());
    await hhGet("/vacancies", new URLSearchParams());
    expect(hh.tokens - before).toBe(1);
    const [row] = await db.select().from(serviceCredentials).where(eq(serviceCredentials.name, "hh_app_token"));
    expect(row!.secret).not.toContain("app-token");
    expect(hh.calls.filter((c) => c.url.endsWith("/token"))[0]!.body).toContain("grant_type=client_credentials");
  });

  it("replaces a revoked token, but not in a loop", async () => {
    await hhGet("/vacancies", new URLSearchParams());
    const first = `app-token-${hh.tokens}`;
    // Minutes later the token is revoked (for example, the app's secret was rotated): a new one is obtained.
    vi.setSystemTime(Date.now() + 10 * 60_000);
    hh.revoked.add(first);
    await expect(hhGet("/vacancies", new URLSearchParams())).resolves.toBeTruthy();
    expect(hh.calls.at(-1)!.auth).toBe(`Bearer app-token-${hh.tokens}`);
    // Revoked again right away (two environments sharing one HH app): stop instead of revoking each other forever.
    hh.revoked.add(`app-token-${hh.tokens}`);
    await expect(hhGet("/vacancies", new URLSearchParams())).rejects.toThrow(/obtained minutes ago/);
    vi.useRealTimers();
  });
});

describe("HeadHunter collection", () => {
  it("collects listings and turns them into vacancies from details", async () => {
    const [source] = await db.insert(sources).values({ kind: "hh", handle: "hh.uz" }).returning();
    expect(await collectSource(source!.id)).toBe(1);
    const [listing] = await db.select().from(listings).where(eq(listings.sourceId, source!.id));
    expect(listing!.externalId).toBe("100200300");

    const result = await processListing(listing!.id);
    expect(result.status).toBe("extracted");
    const [v] = await db.select().from(vacancies).where(eq(vacancies.id, result.vacancyIds[0]!));
    expect(v!.extractedBy).toBe("hh");
    expect(v!.salaryPeriod).toBe("day");
    expect(v!.description).toContain("Ведение первичной документации");
    const [{ n }] = (await db.execute(sql`select count(*)::int n from ai_usage`)) as unknown as [{ n: number }];
    expect(n).toBe(0);
  });

  it("treats a removed vacancy as closed", async () => {
    const [source] = await db.insert(sources).values({ kind: "hh", handle: "hh.uz" }).returning();
    const [listing] = await db
      .insert(listings)
      .values({ sourceId: source!.id, externalId: "404", url: "https://hh.uz/vacancy/404", rawText: "Removed" })
      .returning();
    expect((await processListing(listing!.id)).status).toBe("not_vacancy");
  });
});
