import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, sqlClient } from "../src/db/client.js";
import { listings, sources, users } from "../src/db/schema.js";
import type { App } from "../src/http/server.js";
import { stopQueue } from "../src/jobs/queue.js";
import { setAiProvider } from "../src/ai/index.js";
import type { AiProvider, GenerateObjectRequest } from "../src/ai/types.js";
import { prepareApplication } from "../src/modules/applications/service.js";
import { matchUser } from "../src/modules/matching/service.js";
import { processListing } from "../src/modules/vacancies/pipeline.js";
import { Client, newApp, ORIGIN, resetDb } from "./helpers.js";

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

const PASSWORD = "a-strong-passphrase-42";
const VACANCY_TEXT = [
  "Xodim kerak!",
  "Kompaniya: Anor Bank",
  "Lavozim: Buxgalter",
  "Maosh: 7-9 mln so'm",
  "Manzil: Toshkent, Yunusobod",
  "Talablar:",
  "- 2 yil tajriba",
  "- 1C, Excel",
  "Rezyume: @anor_hr",
].join("\n");

async function signedIn(email: string) {
  const c = new Client(app);
  const r = await c.req("POST", "/api/v1/auth/register", { email, password: PASSWORD, displayName: "Dilnoza", locale: "uz" });
  expect(r.status).toBe(201);
  return c;
}

async function addVacancy(text: string, externalId: string) {
  const [src] = await db.insert(sources).values({ kind: "telegram_channel", handle: "testjobs" }).onConflictDoNothing().returning();
  const sourceId = src?.id ?? (await db.query.sources.findFirst({ where: eq(sources.handle, "testjobs") }))!.id;
  const [listing] = await db
    .insert(listings)
    .values({ sourceId, externalId, url: `https://t.me/testjobs/${externalId}`, rawText: text })
    .returning();
  await processListing(listing!.id);
}

async function candidateWithMatch(email = "dilnoza@example.com") {
  const c = await signedIn(email);
  const facts: Array<[string, string, Record<string, unknown>]> = [
    [
      "experience",
      "Buxgalter — Korzinka",
      { title: "Buxgalter", company: "Korzinka", start: "2020-01", current: true, description: "1C da hisob yuritish." },
    ],
    ["skill", "1C", { name: "1C" }],
    ["skill", "Excel", { name: "Excel" }],
    ["contact", email, { type: "email", value: email }],
  ];
  for (const [kind, text, data] of facts) expect((await c.req("POST", "/api/v1/profile/facts", { kind, text, data })).status).toBe(201);
  await c.req("PUT", "/api/v1/profile/preferences", {
    targetRoles: ["Buxgalter"],
    salaryMin: null,
    salaryCurrency: "UZS",
    salaryPeriod: "month",
    locations: [],
    workFormats: [],
    schedules: [],
    dealBreakers: [],
    blockedCompanies: [],
    alertMinScore: 75,
    instantAlerts: true,
    digestHour: 9,
  });
  await addVacancy(VACANCY_TEXT, "1");
  const user = await db.query.users.findFirst({ where: eq(users.email, email) });
  await matchUser(user!.id);
  const feed = await c.req("GET", "/api/v1/feed?tab=new");
  return { c, userId: user!.id, matchId: feed.body.items[0].match.id as string };
}

const download = (c: Client, url: string) => app.inject({ method: "GET", url, headers: { cookie: c.cookie, origin: ORIGIN } });

describe("applications", () => {
  it("prepares a tailored application from Apply, then tracks it", async () => {
    const { c, matchId } = await candidateWithMatch();

    const decided = await c.req("POST", `/api/v1/matches/${matchId}/decision`, { decision: "apply" });
    expect(decided.status).toBe(200);
    expect(decided.body.application.status).toBe("preparing");
    const appId = decided.body.application.id;
    await prepareApplication(appId); // the worker does this in production

    const a = (await c.req("GET", `/api/v1/applications/${appId}`)).body.application;
    expect(a.status).toBe("prepared");
    expect(a.instructions).toEqual({ channel: "telegram", target: "anor_hr", link: "https://t.me/anor_hr" });
    expect(a.language).toBe("uz");
    expect(a.materials.cv.experience[0].title).toBe("Buxgalter");
    expect(a.materials.cv.skills.map((s: { text: string }) => s.text)).toEqual(expect.arrayContaining(["1C", "Excel"]));
    expect(a.materials.message.body).toMatch(/^Assalomu alaykum!/);
    expect(a.generatedBy).toBe("template");
    expect(a.allowedStatuses).toEqual(["withdrawn"]);

    // Idempotent: applying again returns the same application.
    const again = await c.req("POST", `/api/v1/matches/${matchId}/applications`, {});
    expect(again.status).toBe(200);
    expect(again.body.application.id).toBe(appId);

    const pdf = await download(c, `/api/v1/applications/${appId}/cv.pdf`);
    expect(pdf.statusCode).toBe(200);
    expect(pdf.headers["content-type"]).toBe("application/pdf");
    expect(pdf.headers["cache-control"]).toContain("no-store");
    expect(pdf.rawPayload.subarray(0, 5).toString()).toBe("%PDF-");

    const edited = await c.req("PATCH", `/api/v1/applications/${appId}`, { message: { subject: null, body: "Salom! Rezyumem ilovada." } });
    expect(edited.body.application.materials.editedByCandidate).toBe(true);
    const sent = await c.req("POST", `/api/v1/applications/${appId}/sent`);
    expect(sent.body.application.status).toBe("submitted");
    expect(sent.body.application.evidence.kind).toBe("candidate_confirmed");
    expect((await c.req("PATCH", `/api/v1/applications/${appId}`, { message: { subject: null, body: "late edit" } })).status).toBe(409);

    expect((await c.req("POST", `/api/v1/applications/${appId}/status`, { status: "offer" })).status).toBe(409);
    const interview = await c.req("POST", `/api/v1/applications/${appId}/status`, { status: "interview", note: "Friday 10:00" });
    expect(interview.body.application.status).toBe("interview");
    const list = await c.req("GET", "/api/v1/applications?group=progress");
    expect(list.body.items).toHaveLength(1);
    expect(list.body.counts).toEqual({ interview: 1 });
    const history = (await c.req("GET", "/api/v1/history")).body.items.map((e: { type: string }) => e.type);
    expect(history).toEqual(
      expect.arrayContaining(["application.created", "application.prepared", "application.submitted", "application.status_changed"]),
    );
  });

  it("keeps applications private", async () => {
    const { c, matchId } = await candidateWithMatch("a@example.com");
    const appId = (await c.req("POST", `/api/v1/matches/${matchId}/applications`, {})).body.application.id;
    const other = await signedIn("b@example.com");
    expect((await other.req("GET", `/api/v1/applications/${appId}`)).status).toBe(404);
    expect((await other.req("POST", `/api/v1/applications/${appId}/sent`)).status).toBe(404);
    expect((await download(other, `/api/v1/applications/${appId}/cv.pdf`)).statusCode).toBe(404);
    expect((await other.req("POST", `/api/v1/matches/${matchId}/applications`, {})).status).toBe(404);
  });

  it("asks before applying to the same employer twice within 60 days", async () => {
    const { c, userId, matchId } = await candidateWithMatch();
    const first = (await c.req("POST", `/api/v1/matches/${matchId}/applications`, {})).body.application.id;
    await prepareApplication(first);
    await c.req("POST", `/api/v1/applications/${first}/sent`);

    await addVacancy(VACANCY_TEXT.replace("Lavozim: Buxgalter", "Lavozim: Bosh buxgalter").replace("@anor_hr", "@anor_jobs"), "2");
    await matchUser(userId);
    const feed = await c.req("GET", "/api/v1/feed?tab=new");
    const secondMatch = feed.body.items[0].match.id;
    const refused = await c.req("POST", `/api/v1/matches/${secondMatch}/applications`, {});
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe("recent_application_to_employer");
    expect((await c.req("POST", `/api/v1/matches/${secondMatch}/applications`, { confirmRepeat: true })).status).toBe(202);
  });

  it("saves reusable answers and suggests common questions", async () => {
    const c = await signedIn("dilnoza@example.com");
    const initial = await c.req("GET", "/api/v1/profile/answers");
    expect(initial.body.suggested.map((s: { key: string }) => s.key)).toContain("salary_expectation");
    const saved = await c.req("PUT", "/api/v1/profile/answers/salary_expectation", { answer: "8 000 000 so‘m" });
    expect(saved.body.answer.question).toBe("Qancha maosh kutyapsiz?");
    expect((await c.req("PUT", "/api/v1/profile/answers/my_custom", { answer: "Ha" })).status).toBe(400);
    expect(
      (await c.req("PUT", "/api/v1/profile/answers/my_custom", { answer: "Ha", question: "Haydovchilik guvohnomangiz bormi?" })).status,
    ).toBe(200);
    const after = await c.req("GET", "/api/v1/profile/answers");
    expect(after.body.answers).toHaveLength(2);
    expect(after.body.suggested.map((s: { key: string }) => s.key)).not.toContain("salary_expectation");
    expect((await c.req("PUT", "/api/v1/profile/answers/BAD%20KEY", { answer: "x" })).status).toBe(400);
  });
});

describe("applications with an AI provider", () => {
  it("maps AI output back to facts and strips hallucinations end to end", async () => {
    const { c, matchId } = await candidateWithMatch();
    let prompt = "";
    const fake: AiProvider = {
      name: "custom",
      supportsImages: false,
      supportsPdf: false,
      modelFor: () => "fake-model",
      async generateObject<T>(req: GenerateObjectRequest<T>) {
        prompt = (req.parts[0] as { text: string }).text;
        const id = (needle: string) =>
          prompt
            .split("\n")
            .find((l) => l.includes(needle))!
            .split(" ")[0]!;
        const exp = id("[experience]");
        const data = {
          headline: "Senior accountant, 15 years",
          location: null,
          summary: { text: "Buxgalter, 1C va Excel bilan ishlayman.", facts: [exp, id("[skill] 1C"), id("[skill] Excel")] },
          experience: [
            {
              fact: exp,
              title: "Buxgalter",
              location: null,
              bullets: [
                { text: "1C da hisob yuritish", facts: [exp] },
                { text: "Kompaniya foydasini 40% ga oshirdim", facts: [exp] },
                { text: "SAP tizimini joriy qildim", facts: [exp] },
                { text: "Invented job", facts: ["F99"] },
              ],
            },
          ],
          projects: [],
          volunteering: [],
          education: [],
          skills: [
            { text: "1C", facts: [id("[skill] 1C")], category: null },
            { text: "Excel", facts: [id("[skill] Excel")], category: null },
            { text: "Power BI", facts: [id("[skill] Excel")], category: null },
          ],
          languages: [],
          certificates: [],
          achievements: [],
          message: {
            subject: null,
            body: "Assalomu alaykum! Buxgalter vakansiyasi bo'yicha yozyapman. 1C bilan ishlayman. SAP bo'yicha 10 yillik tajribam bor.",
          },
        };
        return { data: req.schema.parse(data), model: "fake-model", usage: { inputTokens: 10, outputTokens: 10 } };
      },
    };
    setAiProvider(fake);
    const appId = (await c.req("POST", `/api/v1/matches/${matchId}/applications`, {})).body.application.id;
    await prepareApplication(appId);
    const a = (await c.req("GET", `/api/v1/applications/${appId}`)).body.application;

    // Contacts never go to the AI provider; the vacancy and facts do.
    expect(prompt).not.toContain("dilnoza@example.com");
    expect(prompt).toContain("Anor Bank");
    expect(a.generatedBy).toBe("custom:fake-model");
    expect(a.materials.cv.headline).toBeNull();
    expect(a.materials.cv.summary.text).toBe("Buxgalter, 1C va Excel bilan ishlayman.");
    expect(a.materials.cv.experience).toHaveLength(1);
    expect(a.materials.cv.experience[0].title).toBe("Buxgalter");
    expect(a.materials.cv.experience[0].bullets.map((b: { text: string }) => b.text)).toEqual(["1C da hisob yuritish"]);
    expect(a.materials.cv.skills.map((s: { text: string }) => s.text)).toEqual(["1C", "Excel"]);
    expect(a.materials.message.body).not.toContain("SAP");
    expect(a.materials.message.body).toContain("1C bilan ishlayman");
    expect(a.check.removed.length).toBeGreaterThanOrEqual(5);
    // Every remaining statement cites real facts of this candidate.
    for (const b of a.materials.cv.experience[0].bullets) expect(b.factIds.every((f: string) => /^[0-9a-f-]{36}$/.test(f))).toBe(true);
  });
});
