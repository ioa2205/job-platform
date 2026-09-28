import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.METRICS_TOKEN = "metrics-token-for-tests-0123456789abcdef";
});

const { eq } = await import("drizzle-orm");
const { setAiProvider } = await import("../src/ai/index.js");
const { db, sqlClient } = await import("../src/db/client.js");
const { listings, sources, vacancies } = await import("../src/db/schema.js");
const { stopQueue } = await import("../src/jobs/queue.js");
const { prepareApplication } = await import("../src/modules/applications/service.js");
const { reviewFacts } = await import("../src/modules/profile/review.js");
const { processListing } = await import("../src/modules/vacancies/pipeline.js");
const { candidateWithMatch, EMAIL_VACANCY } = await import("./fixtures.js");
const { newApp, resetDb } = await import("./helpers.js");
type App = Awaited<ReturnType<typeof newApp>>;

let app: App;
beforeAll(async () => {
  app = await newApp();
});
afterAll(async () => {
  await app.close();
  await stopQueue();
  await sqlClient.end();
});
beforeEach(async () => {
  setAiProvider(null);
  await resetDb();
});

const fact = (kind: string, text: string, data: Record<string, unknown> = {}, status = "confirmed") =>
  ({ id: `${kind}-${text}`, kind, text, data, status }) as never;

describe("CV review", () => {
  it("lists what is missing, most important first in weight", () => {
    const empty = reviewFacts([]);
    expect(empty.items.map((i) => i.code)).toEqual(
      expect.arrayContaining(["add_contact", "add_experience", "add_summary", "add_skills", "add_languages", "add_education"]),
    );
    expect(empty.score).toBeLessThan(50);

    const now = new Date("2026-09-28T00:00:00Z");
    const profile = [
      fact("contact", "a@example.com"),
      fact("summary", "Accountant with 5 years in retail."),
      fact("experience", "Accountant — Korzinka", {
        title: "Accountant",
        start: "2023-01",
        current: true,
        description: "Closed the month in 2 days instead of 5.",
      }),
      fact("experience", "Cashier — Makro", {
        title: "Cashier",
        start: "2020-01",
        end: "2021-06",
        description: "Served customers at the till every day and handled returns.",
      }),
      ...["1C", "Excel", "Tax reporting", "Accounting", "Word"].map((s) => fact("skill", s, { name: s })),
      fact("language", "Russian"),
      fact("education", "TSUE, 2019"),
      fact("achievement", "Employee of the year 2024"),
      fact("skill", "SQL", { name: "SQL" }, "suggested"),
    ];
    const r = reviewFacts(profile, now);
    const codes = r.items.map((i) => i.code);
    expect(codes).toContain("explain_gap");
    expect(r.items.find((i) => i.code === "explain_gap")!.params).toEqual({ from: "2021-06", to: "2023-01" });
    expect(codes).toContain("experience_add_results"); // the cashier job has no numbers
    expect(codes).toContain("confirm_suggested_facts");
    expect(codes).not.toContain("add_summary");
    expect(r.score).toBeGreaterThan(60);
  });

  it("is served for the signed-in candidate, and application details show what changed", async () => {
    const { c, matchId } = await candidateWithMatch(app);
    const review = (await c.req("GET", "/api/v1/profile/review")).body;
    expect(review.items.map((i: { code: string }) => i.code)).toContain("add_summary");

    const created = await c.req("POST", `/api/v1/matches/${matchId}/applications`, {});
    await prepareApplication(created.body.application.id);
    const detail = (await c.req("GET", `/api/v1/applications/${created.body.application.id}`)).body.application;
    expect(detail.changes).toMatchObject({ experienceIncluded: 1, experienceLeftOut: [], removedClaims: 0 });
    expect(detail.changes.skillsShown).toBeGreaterThanOrEqual(2);
  });
});

describe("markets", () => {
  it("vacancies carry their source's market and never merge across markets", async () => {
    const [uz] = await db.insert(sources).values({ kind: "telegram_channel", handle: "uzjobs" }).returning();
    const [kz] = await db.insert(sources).values({ kind: "telegram_channel", handle: "kzjobs", market: "kz" }).returning();
    for (const [src, id] of [
      [uz!, "1"],
      [kz!, "2"],
    ] as const) {
      const [l] = await db.insert(listings).values({ sourceId: src.id, externalId: id, rawText: EMAIL_VACANCY }).returning();
      await processListing(l!.id);
    }
    const rows = await db.select({ market: vacancies.market }).from(vacancies);
    expect(rows.map((r) => r.market).sort()).toEqual(["kz", "uz"]);
    expect((await db.select().from(vacancies).where(eq(vacancies.market, "uz"))).length).toBe(1);
  });
});

describe("metrics", () => {
  it("serves Prometheus metrics only with the token", async () => {
    await app.inject({ method: "GET", url: "/health/live" });
    expect((await app.inject({ method: "GET", url: "/metrics" })).statusCode).toBe(404);
    const res = await app.inject({
      method: "GET",
      url: "/metrics",
      headers: { authorization: "Bearer metrics-token-for-tests-0123456789abcdef" },
    });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('http_requests_total{method="GET",route="/health/live",status="200"}');
    expect(res.body).toContain("# TYPE vacancies_active gauge");
  });
});
