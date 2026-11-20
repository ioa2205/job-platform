/**
 * HIRING_PLAN.md H9 — screening questions: validation, the job and public pages, filling from saved answers, sending
 * blocked until every question has an answer (the candidate, the undo window, the sender, Autopilot), answers in the
 * snapshot, checklist lines decided by rule, the inbox filters and the CSV. Fake providers only.
 */
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setAiProvider, type AiProvider } from "../src/ai/index.js";
import type { GenerateObjectRequest } from "../src/ai/types.js";
import { config } from "../src/config.js";
import { db, sqlClient } from "../src/db/client.js";
import {
  answers,
  applicantReviews,
  applications,
  companies,
  matches,
  notifications,
  postings,
  submissions,
  users,
  vacancies,
  type PostingContent,
} from "../src/db/schema.js";
import type { App } from "../src/http/server.js";
import { stopQueue } from "../src/jobs/queue.js";
import { sendApplication } from "../src/modules/applications/sending.js";
import { prepareApplication } from "../src/modules/applications/service.js";
import { afterAutopilotPrepared, considerAutopilot } from "../src/modules/assistant/autopilot.js";
import { ruleSuggestions } from "../src/modules/employers/assistant/check.js";
import { answerResult, buildChecklist, countsOf } from "../src/modules/employers/assistant/checklist.js";
import { checkReview, reviewSubmission } from "../src/modules/employers/assistant/review.js";
import { resetCompanyQuotas } from "../src/modules/employers/company-rate.js";
import { visibleText } from "../src/modules/employers/posting-content.js";
import {
  fillQuestion,
  PostingQuestionsSchema,
  savedKeyOf,
  snapshotAnswers,
  syncQuestions,
  yesNoOf,
} from "../src/modules/employers/questions.js";
import { matchVacancy } from "../src/modules/matching/service.js";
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
const PASSWORD = "Hiring-questions-test-42!";
const later = (minutes: number) => new Date(Date.now() + minutes * 60_000);
const LICENCE = "Do you have a B category driving licence?";

const QUESTIONS = [
  { type: "standard", key: "salary_expectation" },
  { type: "yes_no", text: LICENCE, mustBeYes: true },
  { type: "text", text: "Which accounting programs have you used?" },
];

const CONTENT = {
  title: "Buxgalter",
  description: "Oila Market do‘konlar tarmog‘iga tajribali buxgalter kerak. Birlamchi hujjatlar, 1C da hisob yuritish va oylik hisobotlar.",
  responsibilities: ["1C da hisob yuritish"],
  mustHaves: ["1C va Excel"],
  skills: ["1C", "Excel"],
  salaryMin: 7_000_000,
  salaryMax: 9_000_000,
  salaryCurrency: "UZS",
  salaryPeriod: "month",
  city: "Toshkent",
  workFormat: "office",
  questions: QUESTIONS,
};

async function account(name: string | null = null) {
  const client = new Client(app);
  const email = `${randomUUID()}@example.com`;
  const res = await client.req("POST", "/api/v1/auth/register", { email, password: PASSWORD, locale: "en" });
  expect(res.status).toBe(201);
  const [user] = await db.update(users).set({ displayName: name }).where(eq(users.email, email)).returning();
  return { client, user: user!, email };
}

async function employer(content: Record<string, unknown> = CONTENT) {
  const owner = await account("Owner Person");
  const r = await owner.client.req("POST", `${E}/companies`, { name: "Oila Market", kind: "company", city: "toshkent" });
  const companyId = r.body.company.id as string;
  await db.update(companies).set({ verification: "verified", verifiedAt: new Date() }).where(eq(companies.id, companyId));
  const base = `${E}/companies/${companyId}`;
  const d = await owner.client.req("POST", `${base}/postings`, { content });
  expect(d.status, JSON.stringify(d.body)).toBe(201);
  const p = await owner.client.req("POST", `${base}/postings/${d.body.posting.id}/publish`);
  expect(p.body.outcome).toBe("published");
  return { ...owner, companyId, base, postingId: d.body.posting.id as string, vacancyId: p.body.posting.vacancyId as string };
}
type Employer = Awaited<ReturnType<typeof employer>>;

async function candidate(vacancyId: string, name = "Dilnoza Karimova") {
  const c = await account(name);
  for (const [kind, text, data] of [
    ["experience", "Buxgalter — Korzinka", { title: "Buxgalter", company: "Korzinka", start: "2020-01", current: true }],
    ["skill", "1C", { name: "1C" }],
    ["skill", "Excel", { name: "Excel" }],
    ["contact", "+998901112233", { type: "phone", value: "+998901112233" }],
  ] as const) {
    expect((await c.client.req("POST", "/api/v1/profile/facts", { kind, text, data })).status).toBe(201);
  }
  await c.client.req("PUT", "/api/v1/profile/preferences", {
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
    instantAlerts: false,
    digestHour: 9,
  });
  await db.update(users).set({ onboardingStep: "done" }).where(eq(users.id, c.user.id));
  await matchVacancy(vacancyId);
  const match = await db.query.matches.findFirst({ where: and(eq(matches.userId, c.user.id), eq(matches.vacancyId, vacancyId)) });
  expect(match).toBeTruthy();
  return { ...c, matchId: match!.id };
}
type Candidate = Awaited<ReturnType<typeof candidate>>;

/** Apply → prepared. Returns the application id. */
async function prepared(c: Candidate) {
  const created = await c.client.req("POST", `/api/v1/matches/${c.matchId}/applications`, {});
  expect(created.status).toBe(202);
  const id = created.body.application.id as string;
  await prepareApplication(id);
  return id;
}

type Question = {
  id: string;
  type: string;
  key: string | null;
  text: string;
  mustBeYes: boolean;
  answer: string | null;
  fromSaved: boolean;
};
const questionsOf = async (c: Candidate, id: string) => {
  const r = await c.client.req("GET", `/api/v1/applications/${id}`);
  expect(r.status).toBe(200);
  return r.body.application.materials.questions as Question[];
};

/** Answers every question: the salary, yes or no to the licence, and the programs. */
async function answerAll(c: Candidate, id: string, licence: "yes" | "no" = "yes") {
  const qs = await questionsOf(c, id);
  const answer = (q: Question) => (q.type === "yes_no" ? licence : q.key === "salary_expectation" ? "8 000 000 so'm" : "1C 8.3, Excel");
  const r = await c.client.req("PUT", `/api/v1/applications/${id}/answers`, { answers: qs.map((q) => ({ id: q.id, answer: answer(q) })) });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body.application;
}

/** A delivered application with every answer given; returns the submission id. */
async function delivered(emp: Employer, name: string, licence: "yes" | "no" = "yes") {
  const c = await candidate(emp.vacancyId, name);
  const id = await prepared(c);
  await answerAll(c, id, licence);
  expect((await c.client.req("POST", `/api/v1/applications/${id}/approve`)).status).toBe(202);
  expect(await sendApplication(id, later(11))).toBe("sent");
  const row = await db.query.submissions.findFirst({ where: eq(submissions.applicationId, id) });
  return { c, applicationId: id, submissionId: row!.id };
}

describe("the posting's questions", () => {
  it("are validated: at most three, complete, no repeats; ids are kept on edit and must-be-yes is for yes/no only", () => {
    const parsed = PostingQuestionsSchema.parse([
      { type: "standard", key: "start_date" },
      { type: "yes_no", text: "  Can you work weekends?  ", mustBeYes: true },
      { type: "text", text: "Your last salary?", mustBeYes: true },
    ]);
    expect(parsed).toHaveLength(3);
    expect(parsed[0]).toMatchObject({ type: "standard", key: "start_date" });
    expect(parsed[1]).toMatchObject({ type: "yes_no", text: "Can you work weekends?", mustBeYes: true });
    expect(parsed[2]).not.toHaveProperty("mustBeYes");
    expect(new Set(parsed.map((q) => q.id)).size).toBe(3);
    for (const q of parsed) expect(q.id).toMatch(/^[a-z0-9]{4,16}$/);
    // An existing id is kept.
    expect(PostingQuestionsSchema.parse([{ id: parsed[1]!.id, type: "yes_no", text: "Weekends?" }])[0]!.id).toBe(parsed[1]!.id);

    for (const bad of [
      [{ type: "standard" }],
      [{ type: "standard", key: "about_me" }],
      [{ type: "yes_no", text: "" }],
      [{ type: "text", text: "x".repeat(201) }],
      [
        { type: "standard", key: "start_date" },
        { type: "standard", key: "start_date" },
      ],
      [
        { type: "text", text: "Why us?" },
        { type: "yes_no", text: "why US? " },
      ],
      [...QUESTIONS, { type: "standard", key: "portfolio" }],
    ]) {
      expect(PostingQuestionsSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });

  it("are saved with the posting, checked by the scam rules and the wording check, and refused when invalid", async () => {
    const emp = await employer();
    const got = (await emp.client.req("GET", `${emp.base}/postings/${emp.postingId}`)).body.posting;
    expect(got.content.questions).toHaveLength(3);
    expect(got.content.questions[1]).toMatchObject({ type: "yes_no", text: LICENCE, mustBeYes: true });

    const tooMany = await emp.client.req("PATCH", `${emp.base}/postings/${emp.postingId}`, {
      content: { ...CONTENT, questions: [...QUESTIONS, { type: "standard", key: "portfolio" }] },
    });
    expect(tooMany.status).toBe(400);

    const content = { questions: [{ id: "qabc1", type: "text", text: "Are you under 30 and not married?" }] } as PostingContent;
    expect(visibleText(content)).toContain("under 30");
    const rules = ruleSuggestions(content, { companyName: "Oila Market", market: null } as never);
    expect(rules.some((r) => r.code === "exclusionary_wording" && r.field === "questions")).toBe(true);
  });

  it("are listed on the candidate's job page and the public page, standard ones by key", async () => {
    const emp = await employer();
    const c = await candidate(emp.vacancyId);
    const page = await c.client.req("GET", `/api/v1/vacancies/${emp.vacancyId}`);
    expect(page.status).toBe(200);
    expect(page.body.vacancy.questions).toEqual([
      { id: expect.any(String), type: "standard", key: "salary_expectation", text: "What salary do you expect?", mustBeYes: false },
      { id: expect.any(String), type: "yes_no", key: null, text: LICENCE, mustBeYes: true },
      { id: expect.any(String), type: "text", key: null, text: "Which accounting programs have you used?", mustBeYes: false },
    ]);
    const pub = await new Client(app).req("GET", `/api/v1/public/vacancies/${emp.vacancyId}`);
    expect(pub.status).toBe(200);
    expect(pub.body.vacancy.questions.map((q: { key: string | null }) => q.key)).toEqual(["salary_expectation", null, null]);
  });
});

describe("answering and sending", () => {
  it("fills questions from saved answers, refuses to send until each one is answered, and puts answers in the snapshot", async () => {
    const emp = await employer();
    const c = await candidate(emp.vacancyId);
    expect((await c.client.req("PUT", "/api/v1/profile/answers/salary_expectation", { answer: "8 mln so'm" })).status).toBe(200);
    const id = await prepared(c);
    const qs = await questionsOf(c, id);
    expect(qs.map((q) => [q.type, q.answer, q.fromSaved])).toEqual([
      ["standard", "8 mln so'm", true],
      ["yes_no", null, false],
      ["text", null, false],
    ]);

    const refused = await c.client.req("POST", `/api/v1/applications/${id}/approve`);
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe("answers_missing");

    const notYesNo = await c.client.req("PUT", `/api/v1/applications/${id}/answers`, { answers: [{ id: qs[1]!.id, answer: "maybe" }] });
    expect(notYesNo.status).toBe(400);
    expect(notYesNo.body.error.code).toBe("invalid_answer");
    const unknown = await c.client.req("PUT", `/api/v1/applications/${id}/answers`, { answers: [{ id: "qzzzz9", answer: "yes" }] });
    expect(unknown.status).toBe(404);

    const partly = await c.client.req("PUT", `/api/v1/applications/${id}/answers`, { answers: [{ id: qs[1]!.id, answer: "yes" }] });
    expect(partly.status).toBe(200);
    expect((await c.client.req("POST", `/api/v1/applications/${id}/approve`)).body.error.code).toBe("answers_missing");

    await c.client.req("PUT", `/api/v1/applications/${id}/answers`, { answers: [{ id: qs[2]!.id, answer: "1C 8.3, Excel" }] });
    expect((await c.client.req("POST", `/api/v1/applications/${id}/approve`)).status).toBe(202);
    expect(await sendApplication(id, later(11))).toBe("sent");
    const sub = (await db.query.submissions.findFirst({ where: eq(submissions.applicationId, id) }))!;
    expect(sub.snapshot!.answers).toEqual([
      {
        id: qs[0]!.id,
        type: "standard",
        key: "salary_expectation",
        text: "What salary do you expect?",
        mustBeYes: false,
        answer: "8 mln so'm",
      },
      { id: qs[1]!.id, type: "yes_no", key: null, text: LICENCE, mustBeYes: true, answer: "yes" },
      {
        id: qs[2]!.id,
        type: "text",
        key: null,
        text: "Which accounting programs have you used?",
        mustBeYes: false,
        answer: "1C 8.3, Excel",
      },
    ]);
    // Only this posting's questions: other saved answers are never copied.
    expect(JSON.stringify(sub.snapshot)).not.toContain("fromSaved");
  });

  it("keeps answers for reuse when asked, and fills the same question on another vacancy", async () => {
    const first = await employer();
    const c = await candidate(first.vacancyId);
    const id = await prepared(c);
    const qs = await questionsOf(c, id);
    const r = await c.client.req("PUT", `/api/v1/applications/${id}/answers`, {
      answers: [
        { id: qs[1]!.id, answer: "yes", save: true },
        { id: qs[2]!.id, answer: "1C, Excel", save: false },
      ],
    });
    expect(r.status).toBe(200);
    const rows = await db.select().from(answers).where(eq(answers.userId, c.user.id));
    expect(rows.map((a) => [a.questionKey, a.question, a.answer])).toEqual([
      [savedKeyOf({ type: "yes_no", text: LICENCE }), LICENCE, "Yes"],
    ]);

    // The same question, worded with different spacing and case, on a second company's vacancy.
    const second = await employer({
      ...CONTENT,
      title: "Haydovchi-ekspeditor",
      questions: [{ type: "yes_no", text: `  ${LICENCE.toUpperCase()} ` }],
    });
    await matchVacancy(second.vacancyId);
    const match = await db.query.matches.findFirst({ where: and(eq(matches.userId, c.user.id), eq(matches.vacancyId, second.vacancyId)) });
    const created = await c.client.req("POST", `/api/v1/matches/${match!.id}/applications`, {});
    await prepareApplication(created.body.application.id);
    const filled = await questionsOf(c, created.body.application.id);
    expect(filled).toEqual([expect.objectContaining({ type: "yes_no", answer: "yes", fromSaved: true })]);
  });

  it("goes back to the candidate when the employer adds a question during the undo window", async () => {
    const emp = await employer({ ...CONTENT, questions: [] });
    const c = await candidate(emp.vacancyId);
    const id = await prepared(c);
    expect(await questionsOf(c, id)).toBeUndefined();
    expect((await c.client.req("POST", `/api/v1/applications/${id}/approve`)).status).toBe(202);

    const edit = await emp.client.req("PATCH", `${emp.base}/postings/${emp.postingId}`, {
      content: { ...CONTENT, questions: [QUESTIONS[1]] },
    });
    expect(edit.status).toBe(200);
    expect(await sendApplication(id, later(11))).toBe("skipped");
    const app1 = (await db.query.applications.findFirst({ where: eq(applications.id, id) }))!;
    expect(app1.status).toBe("prepared");
    expect(await db.select().from(submissions)).toHaveLength(0);
    const told = await db.select().from(notifications).where(eq(notifications.userId, c.user.id));
    expect(told.find((n) => n.kind === "application_answers_needed")?.data).toMatchObject({ applicationId: id, count: 1 });

    // The sender itself refuses a delivery without an answer, even if the checks before it were passed.
    await db.update(applications).set({ status: "sending" }).where(eq(applications.id, id));
    expect(await sendApplication(id, later(12))).toBe("skipped");
    expect((await db.query.applications.findFirst({ where: eq(applications.id, id) }))!.status).toBe("prepared");
    expect(await db.select().from(submissions)).toHaveLength(0);

    await answerAll(c, id);
    expect((await c.client.req("POST", `/api/v1/applications/${id}/approve`)).status).toBe(202);
    expect(await sendApplication(id, later(13))).toBe("sent");
  });

  it("refuses answers once the application left Prepared, and to another person's application", async () => {
    const emp = await employer();
    const { c, applicationId } = await delivered(emp, "Dilnoza Karimova");
    const qs = (await db.query.applications.findFirst({ where: eq(applications.id, applicationId) }))!.materials!.questions!;
    const late = await c.client.req("PUT", `/api/v1/applications/${applicationId}/answers`, { answers: [{ id: qs[1]!.id, answer: "no" }] });
    expect(late.status).toBe(409);
    expect(late.body.error.code).toBe("not_editable");
    const stranger = await account("Stranger");
    const other = await stranger.client.req("PUT", `/api/v1/applications/${applicationId}/answers`, {
      answers: [{ id: qs[1]!.id, answer: "no" }],
    });
    expect(other.status).toBe(404);
  });

  it("Autopilot leaves an application with questions prepared and tells the candidate once", async () => {
    const emp = await employer();
    const c = await candidate(emp.vacancyId);
    // Five reviewed sends unlock Autopilot.
    for (let i = 0; i < 5; i++) {
      const [v] = await db
        .insert(vacancies)
        .values({ title: `Old job ${i}`, company: `Old company ${i}`, fingerprint: `old-${i}`, searchText: "old job" })
        .returning();
      await db
        .insert(applications)
        .values({ userId: c.user.id, vacancyId: v!.id, channel: "email", target: "x@example.com", status: "submitted", language: "uz" });
    }
    const set = await c.client.req("PUT", "/api/v1/assistant", {
      levels: { platform: 3 },
      autopilot: { minScore: 50, allowUnknownSalary: true },
    });
    expect(set.status, JSON.stringify(set.body)).toBe(200);
    await db.update(matches).set({ score: 90 }).where(eq(matches.id, c.matchId));
    expect(await considerAutopilot(c.matchId)).toBe("started");
    const a = (await db.query.applications.findFirst({
      where: and(eq(applications.userId, c.user.id), eq(applications.vacancyId, emp.vacancyId)),
    }))!;
    await prepareApplication(a.id);
    expect(await afterAutopilotPrepared(a.id)).toBe("needs_you");
    await db.update(applications).set({ status: "preparing" }).where(eq(applications.id, a.id));
    await prepareApplication(a.id);
    expect(await afterAutopilotPrepared(a.id)).toBe("needs_you");
    expect((await db.query.applications.findFirst({ where: eq(applications.id, a.id) }))!.status).toBe("prepared");
    const told = (await db.select().from(notifications).where(eq(notifications.userId, c.user.id))).filter(
      (n) => n.kind === "application_answers_needed",
    );
    expect(told).toHaveLength(1);
    expect(told[0]!.data).toMatchObject({ applicationId: a.id, count: 3, title: "Buxgalter" });
    for (const locale of ["uz", "ru", "en"] as const) {
      const text = renderText(locale, {
        kind: "application_answers_needed",
        applicationId: a.id,
        vacancyId: emp.vacancyId,
        title: "Buxgalter",
        company: "Oila Market",
        count: 3,
      })!.text;
      expect(text).toContain("Buxgalter");
      expect(text).toContain("3");
    }
    expect(
      renderText("en", {
        kind: "application_answers_needed",
        applicationId: a.id,
        vacancyId: emp.vacancyId,
        title: "Buxgalter",
        company: null,
        count: 1,
      })!.text,
    ).toBe("Answer 1 question to apply to Buxgalter.");
  });
});

describe("pure rules", () => {
  it("read yes and no in every language, sync answers only for the same question, and need every answer for the snapshot", () => {
    for (const yes of ["yes", "Ha", "Да.", "ҳа"]) expect(yesNoOf(yes)).toBe("yes");
    for (const no of ["No", "Yo‘q", "нет", "йўқ"]) expect(yesNoOf(no)).toBe("no");
    expect(yesNoOf("maybe")).toBeNull();

    const q1 = { id: "qaaaa1", type: "yes_no" as const, text: "Weekends?", mustBeYes: true };
    const q2 = { id: "qaaaa2", type: "standard" as const, key: "start_date" as const };
    const filled = fillQuestion(q2, [{ questionKey: "start_date", answer: "Next Monday" }], "ru");
    expect(filled).toMatchObject({ text: "Когда вы можете приступить к работе?", answer: "Next Monday", fromSaved: true });
    // A saved yes/no answer that is not a clear yes or no is not used.
    expect(fillQuestion(q1, [{ questionKey: savedKeyOf(q1), answer: "it depends" }], "en").answer).toBeNull();

    const held = [{ ...fillQuestion(q1, [], "en"), answer: "yes" }];
    expect(syncQuestions([q1], held, [], "en")).toEqual({ questions: held, changed: false });
    // Changed words: the old answer does not carry over.
    expect(syncQuestions([{ ...q1, text: "Nights?" }], held, [], "en").questions[0]!.answer).toBeNull();
    expect(snapshotAnswers([q1], held)).toEqual([
      { id: "qaaaa1", type: "yes_no", key: null, text: "Weekends?", mustBeYes: true, answer: "yes" },
    ]);
    expect(snapshotAnswers([q1, q2], held)).toBeNull();
    expect(snapshotAnswers([], undefined)).toEqual([]);
  });

  it("add a must-have line per must-be-yes question, decided by the answer and never sent to the model", () => {
    const content = {
      mustHaves: ["1C va Excel"],
      questions: [
        { id: "qaaaa1", type: "yes_no" as const, text: LICENCE, mustBeYes: true },
        { id: "qaaaa2", type: "yes_no" as const, text: "Can you start in May?" },
      ],
    };
    const checklist = buildChecklist(content);
    expect(checklist.items.map((i) => [i.kind, i.source, i.text])).toEqual([
      ["must", "must_have", "1C va Excel"],
      ["must", "question", LICENCE],
    ]);
    expect(buildChecklist({ mustHaves: ["1C va Excel"] }).hash).not.toBe(checklist.hash);
    const line = checklist.items[1]!;
    expect(answerResult(line, [{ id: "qaaaa1", answer: "yes" }])).toMatchObject({ result: "meets", quote: "yes" });
    expect(answerResult(line, [{ id: "qaaaa1", answer: "no" }])).toMatchObject({ result: "not_shown", adjusted: "answered_no" });
    expect(answerResult(line, undefined)).toMatchObject({ result: "interview", adjusted: "not_asked" });

    // The model's answer for the question's line is ignored.
    const out = {
      summary: "Buxgalter.",
      items: checklist.items.map((i) => ({ id: i.id, result: "meets" as const, quote: "Excel", note: null })),
    };
    const snapshot = { fullName: null, answers: [{ id: "qaaaa1", answer: "no" }], cv: { experience: [] } } as never;
    const { items } = checkReview(out, checklist, "1C va Excel", snapshot);
    expect(items[1]).toMatchObject({ result: "not_shown", adjusted: "answered_no", questionId: "qaaaa1" });
    expect(countsOf(items)).toMatchObject({ mustTotal: 2, mustMet: 1 });
  });
});

/** A reviewer that answers every line it is given with "meets", quoting the CV's first word. */
function reviewer() {
  const calls: GenerateObjectRequest<unknown>[] = [];
  const provider: AiProvider = {
    name: "custom",
    supportsImages: false,
    supportsPdf: false,
    modelFor: () => "fake-flash",
    async generateObject<T>(req: GenerateObjectRequest<T>) {
      calls.push(req as GenerateObjectRequest<unknown>);
      const text = req.parts.map((p) => (p.type === "text" ? p.text : "")).join("\n");
      const items = [...text.matchAll(/^([0-9a-f]{12}) \| [^|]+ \| (.+)$/gm)].map(([, id]) => ({
        id,
        result: "meets",
        quote: "Buxgalter",
        note: null,
      }));
      return {
        data: req.schema.parse({ summary: "Buxgalter.", items }),
        model: "fake-flash",
        usage: { inputTokens: 10, outputTokens: 10 },
      };
    },
  };
  return { provider, calls };
}

describe("the employer's inbox", () => {
  it("shows answers on rows and the page, filters by answer, decides question lines by rule, and exports them", async () => {
    const emp = await employer();
    // Materials are written without AI; the reviewer is switched on after delivery, as if it had been on all along.
    const yes = await delivered(emp, "Dilnoza Karimova", "yes");
    const no = await delivered(emp, "Aziz Rahimov", "no");
    const { provider, calls } = reviewer();
    setAiProvider(provider);
    await db.update(applicantReviews).set({ status: "pending" });
    for (const s of [yes, no]) expect(await reviewSubmission(s.submissionId)).toBe("ready");
    expect(calls).toHaveLength(2);
    expect(JSON.stringify(calls.map((c) => c.parts))).not.toContain(LICENCE);

    const reviewOf = async (id: string) => (await db.select().from(applicantReviews).where(eq(applicantReviews.submissionId, id)))[0]!;
    const yesReview = await reviewOf(yes.submissionId);
    const noReview = await reviewOf(no.submissionId);
    expect(yesReview.items.find((i) => i.source === "question")).toMatchObject({ result: "meets", quote: "yes" });
    expect(noReview.items.find((i) => i.source === "question")).toMatchObject({ result: "not_shown", adjusted: "answered_no" });
    expect(yesReview.counts).toMatchObject({ mustTotal: 2, mustMet: 2 });
    expect(noReview.counts).toMatchObject({ mustTotal: 2, mustMet: 1 });

    const list = async (q = "") => {
      const r = await emp.client.req("GET", `${emp.base}/postings/${emp.postingId}/submissions${q}`);
      expect(r.status).toBe(200);
      return r.body;
    };
    const all = await list();
    const row = all.items.find((r: { id: string }) => r.id === yes.submissionId);
    expect(row.screening.map((a: { type: string; answer: string }) => [a.type, a.answer])).toEqual([
      ["standard", "8 000 000 so'm"],
      ["yes_no", "yes"],
      ["text", "1C 8.3, Excel"],
    ]);
    const licenceId = row.screening[1].id as string;
    expect((await list("?answer=no")).items.map((r: { id: string }) => r.id)).toEqual([no.submissionId]);
    expect((await list(`?answer=${licenceId}:yes`)).items.map((r: { id: string }) => r.id)).toEqual([yes.submissionId]);
    expect((await list(`?answer=${licenceId}:no`)).total).toBe(1);
    expect((await emp.client.req("GET", `${emp.base}/postings/${emp.postingId}/submissions?answer=bad`)).status).toBe(400);
    expect((await emp.client.req("GET", `${emp.base}/submissions?answer=no`)).body.total).toBe(1);

    const page = (await emp.client.req("GET", `${emp.base}/submissions/${no.submissionId}`)).body.submission;
    expect(page.screening[1]).toMatchObject({ text: LICENCE, mustBeYes: true, answer: "no" });
    expect(page.review.items.find((i: { source: string }) => i.source === "question")).toMatchObject({
      questionId: licenceId,
      effective: "not_shown",
      adjusted: "answered_no",
    });

    // Only the questions changed: their lines are decided again by rule with no model call.
    const before = (await db.query.postings.findFirst({ where: eq(postings.id, emp.postingId) }))!.content;
    const edit = await emp.client.req("PATCH", `${emp.base}/postings/${emp.postingId}`, {
      content: { ...CONTENT, questions: before.questions!.map((q) => (q.type === "yes_no" ? { ...q, mustBeYes: false } : q)) },
    });
    expect(edit.status).toBe(200);
    expect(edit.body.rechecking).toBe(2);
    for (const s of [yes, no]) expect(await reviewSubmission(s.submissionId)).toBe("ready");
    expect(calls).toHaveLength(2);
    expect((await reviewOf(no.submissionId)).counts).toMatchObject({ mustTotal: 1, mustMet: 1 });

    const csv = await emp.client.req("GET", `${emp.base}/postings/${emp.postingId}/submissions.csv`);
    expect(csv.status).toBe(200);
    const text = String(csv.body);
    expect(text).toContain("What salary do you expect?");
    expect(text).toContain(LICENCE);
    expect(text).toContain(",no,");
  });

  it("never shows the candidate's other saved answers to the employer", async () => {
    const emp = await employer();
    const c = await candidate(emp.vacancyId, "Dilnoza Karimova");
    await c.client.req("PUT", "/api/v1/profile/answers/about_me", { answer: "Secret saved answer about me" });
    const id = await prepared(c);
    await answerAll(c, id);
    await c.client.req("POST", `/api/v1/applications/${id}/approve`);
    expect(await sendApplication(id, later(11))).toBe("sent");
    const sub = (await db.query.submissions.findFirst({ where: eq(submissions.applicationId, id) }))!;
    for (const path of [
      `${emp.base}/submissions/${sub.id}`,
      `${emp.base}/postings/${emp.postingId}/submissions`,
      `${emp.base}/submissions`,
    ]) {
      const r = await emp.client.req("GET", path);
      expect(r.status).toBe(200);
      const body = JSON.stringify(r.body);
      expect(body).not.toContain("Secret saved answer");
      expect(body).not.toContain('"answers"');
      expect(body).not.toContain("fromSaved");
    }
  });
});
