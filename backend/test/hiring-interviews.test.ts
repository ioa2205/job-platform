/**
 * HIRING_PLAN.md H7 — interviews and offers: up to three offered times and the candidate's pick, booked interviews
 * for added people, the team calendar and calendar file, "How did it go?", interview kits (fake model and template
 * fallback), feedback and who sees it, and offers from sending to the candidate's answer or expiry. No request
 * leaves the process; the model is a fake.
 */
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setAiProvider, type AiProvider } from "../src/ai/index.js";
import type { GenerateObjectRequest } from "../src/ai/types.js";
import { config } from "../src/config.js";
import { db, sqlClient } from "../src/db/client.js";
import {
  applications,
  companies,
  companyMembers,
  events,
  interviewFeedback,
  interviewInvites,
  interviewKits,
  interviews,
  matches,
  notifications,
  offers,
  postings,
  submissions,
  users,
} from "../src/db/schema.js";
import { missingTranslations } from "../src/i18n.js";
import type { App } from "../src/http/server.js";
import { stopQueue } from "../src/jobs/queue.js";
import { sendApplication } from "../src/modules/applications/sending.js";
import { prepareApplication } from "../src/modules/applications/service.js";
import { buildChecklist } from "../src/modules/employers/assistant/checklist.js";
import { checkRole, personalTopic, templateRole } from "../src/modules/employers/assistant/kit.js";
import { resetCompanyQuotas } from "../src/modules/employers/company-rate.js";
import { feedbackFor } from "../src/modules/employers/feedback.js";
import { runApplicantMaintenance } from "../src/modules/employers/maintenance.js";
import { purgeSnapshots } from "../src/modules/employers/submissions.js";
import { matchVacancy } from "../src/modules/matching/service.js";
import { renderText } from "../src/modules/notifications/telegram-channel.js";
import { Client, newApp, resetDb } from "./helpers.js";

let app: App;
const saved = { web: config.WEB_APP_URL, ai: config.EMPLOYER_AI };
beforeAll(async () => {
  app = await newApp();
  config.WEB_APP_URL = "https://app.example.uz";
});
beforeEach(async () => {
  config.EMPLOYER_SIDE = "on";
  config.EMPLOYER_AI = "off";
  setAiProvider(null);
  resetCompanyQuotas();
  await resetDb();
});
afterAll(async () => {
  config.EMPLOYER_SIDE = "off";
  config.WEB_APP_URL = saved.web;
  config.EMPLOYER_AI = saved.ai;
  setAiProvider(null);
  await app.close();
  await stopQueue();
  await sqlClient.end();
});

const E = "/api/v1/employer";
const HOUR = 3_600_000;
const DAY = 86_400_000;
const PASSWORD = "Hiring-interviews-test-42!";
const later = (minutes: number) => new Date(Date.now() + minutes * 60_000);
const day = (offsetDays: number) => new Date(Date.now() + offsetDays * DAY).toISOString().slice(0, 10);

const CONTENT = {
  title: "Buxgalter",
  description: "Oila Market do‘konlar tarmog‘iga tajribali buxgalter kerak. Birlamchi hujjatlar, 1C da hisob yuritish va oylik hisobotlar.",
  responsibilities: ["1C da hisob yuritish"],
  mustHaves: ["2 yil tajriba", "Soliq hisobotlari"],
  skills: ["1C", "Excel"],
  languagesRequired: [],
  salaryMin: 7_000_000,
  salaryMax: 9_000_000,
  salaryCurrency: "UZS",
  salaryPeriod: "month",
  city: "Toshkent",
  workFormat: "office",
  extraContacts: [],
};
const CHECKLIST = buildChecklist(CONTENT as never);

async function account(name: string | null = null) {
  const client = new Client(app);
  const email = `${randomUUID()}@example.com`;
  const res = await client.req("POST", "/api/v1/auth/register", { email, password: PASSWORD, locale: "en" });
  expect(res.status).toBe(201);
  const [user] = await db.update(users).set({ displayName: name }).where(eq(users.email, email)).returning();
  return { client, user: user!, email };
}

async function employer(name = "Oila Market") {
  const owner = await account("Owner Person");
  const r = await owner.client.req("POST", `${E}/companies`, { name, kind: "company", city: "toshkent" });
  expect(r.status).toBe(201);
  const companyId = r.body.company.id as string;
  await db.update(companies).set({ verification: "verified", verifiedAt: new Date() }).where(eq(companies.id, companyId));
  const base = `${E}/companies/${companyId}`;
  const d = await owner.client.req("POST", `${base}/postings`, { content: CONTENT });
  expect(d.status).toBe(201);
  const p = await owner.client.req("POST", `${base}/postings/${d.body.posting.id}/publish`);
  expect(p.body.outcome).toBe("published");
  return { ...owner, companyId, base, postingId: d.body.posting.id as string, vacancyId: p.body.posting.vacancyId as string };
}
type Employer = Awaited<ReturnType<typeof employer>>;

/** A second member who signs in on the web. */
async function recruiter(emp: Employer) {
  const mate = await account("Recruiter Person");
  await db.insert(companyMembers).values({ companyId: emp.companyId, userId: mate.user.id, role: "recruiter" });
  return mate;
}

async function delivered(emp: Employer, name = "Dilnoza Karimova") {
  const c = await account(name);
  for (const [kind, text, data] of [
    ["experience", "Buxgalter — Korzinka", { title: "Buxgalter", company: "Korzinka", start: "2020-01", current: true }],
    ["skill", "1С", { name: "1С" }],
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
  await matchVacancy(emp.vacancyId);
  const match = await db.query.matches.findFirst({ where: and(eq(matches.userId, c.user.id), eq(matches.vacancyId, emp.vacancyId)) });
  const created = await c.client.req("POST", `/api/v1/matches/${match!.id}/applications`, {});
  expect(created.status).toBe(202);
  const applicationId = created.body.application.id as string;
  await prepareApplication(applicationId);
  expect((await c.client.req("POST", `/api/v1/applications/${applicationId}/approve`)).status).toBe(202);
  expect(await sendApplication(applicationId, later(11))).toBe("sent");
  const row = await db.query.submissions.findFirst({ where: eq(submissions.applicationId, applicationId) });
  return { ...c, applicationId, submissionId: row!.id };
}
type Candidate = Awaited<ReturnType<typeof delivered>>;

const slot = (at: Date, durationMinutes = 45) => ({ startsAt: at.toISOString(), durationMinutes });
const body = (slots: ReturnType<typeof slot>[], extra: Record<string, unknown> = {}) => ({
  slots,
  format: "online",
  meetingUrl: "https://meet.example.com/abc-defg-hij",
  ...extra,
});

async function inviteAt(emp: Employer, cand: Candidate, times: Date[]) {
  const r = await emp.client.req("POST", `${emp.base}/submissions/${cand.submissionId}/invites`, body(times.map((t) => slot(t))));
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.invite as { id: string; startsAt: string; slots: { startsAt: string }[] };
}

async function agreedInterview(emp: Employer, cand: Candidate, at = new Date(Date.now() + 2 * DAY)) {
  const inv = await inviteAt(emp, cand, [at]);
  const ok = await cand.client.req("POST", `/api/v1/applications/${cand.applicationId}/invites/${inv.id}/accept`, {});
  expect(ok.status).toBe(200);
  return inv;
}

/** Moves an agreed interview into the past (its time and its one slot). */
async function moveToPast(inviteId: string, hoursAgo = 2) {
  const at = new Date(Date.now() - hoursAgo * HOUR);
  await db
    .update(interviewInvites)
    .set({ startsAt: at, slots: [{ startsAt: at.toISOString(), durationMinutes: 45 }] })
    .where(eq(interviewInvites.id, inviteId));
}

const kindsFor = async (userId: string) =>
  (await db.select().from(notifications).where(eq(notifications.userId, userId))).map((n) => ({ kind: n.kind, data: n.data }));

describe("offering up to three times", () => {
  it("checks the times: one to three, an hour to 60 days ahead, 30 minutes apart", async () => {
    const emp = await employer();
    const cand = await delivered(emp);
    const url = `${emp.base}/submissions/${cand.submissionId}/invites`;
    const four = [1, 2, 3, 4].map((d) => slot(new Date(Date.now() + d * DAY)));
    expect((await emp.client.req("POST", url, body(four))).status).toBe(400);
    const close = await emp.client.req("POST", url, body([slot(later(24 * 60)), slot(later(24 * 60 + 20))]));
    expect(close.body.error.code).toBe("slots_too_close");
    const soon = await emp.client.req("POST", url, body([slot(later(30)), slot(later(24 * 60))]));
    expect(soon.body.error.code).toBe("invite_time_out_of_range");
    expect(await db.select().from(interviewInvites)).toEqual([]);
  });

  it("the candidate picks one of three; the interview is at that time and the employer hears", async () => {
    const emp = await employer();
    const cand = await delivered(emp);
    const times = [3, 1, 2].map((d) => new Date(Date.now() + d * DAY));
    const inv = await inviteAt(emp, cand, times);
    // Earliest first; `startsAt` is the earliest until one is chosen.
    expect(inv.slots.map((s) => s.startsAt)).toEqual([...times].sort((a, b) => +a - +b).map((t) => t.toISOString()));
    expect(inv.startsAt).toBe(inv.slots[0]!.startsAt);

    const [told] = (await kindsFor(cand.user.id)).filter((n) => n.kind === "interview_invite");
    expect((told!.data as { slots: string[] }).slots).toHaveLength(3);
    const text = renderText("en", { kind: "interview_invite", ...(told!.data as object) } as never)!.text;
    expect(text).toContain("Choose a time that suits you");
    expect(text.split("\n").filter((l) => l.startsWith("• "))).toHaveLength(3);

    const open = await cand.client.req("GET", "/api/v1/applications/invites");
    expect(open.body.items[0].slots).toHaveLength(3);

    const url = `/api/v1/applications/${cand.applicationId}/invites/${inv.id}/accept`;
    const missing = await cand.client.req("POST", url);
    expect(missing.status).toBe(400);
    expect(missing.body.error.code).toBe("slot_required");
    const ok = await cand.client.req("POST", url, { slotIndex: 2 });
    expect(ok.status).toBe(200);
    expect(ok.body.invite).toMatchObject({ status: "accepted", chosenSlot: 2, startsAt: inv.slots[2]!.startsAt });
    const interview = await db.query.interviews.findFirst({ where: eq(interviews.applicationId, cand.applicationId) });
    expect(interview!.startsAt.toISOString()).toBe(inv.slots[2]!.startsAt);
    const answered = (await kindsFor(emp.user.id)).find((n) => n.kind === "employer_invite_answered");
    expect(answered!.data).toMatchObject({ answer: "accepted", startsAt: inv.slots[2]!.startsAt });
    // Choosing again returns the same interview.
    expect((await cand.client.req("POST", url, { slotIndex: 0 })).body.invite.chosenSlot).toBe(2);
    expect(await db.select().from(interviews)).toHaveLength(1);
  });

  it("a time that passed cannot be chosen, and the invitation lasts until its last time", async () => {
    const emp = await employer();
    const cand = await delivered(emp);
    const inv = await inviteAt(emp, cand, [later(3 * 60), new Date(Date.now() + 2 * DAY)]);
    const past = new Date(Date.now() - HOUR).toISOString();
    await db
      .update(interviewInvites)
      .set({
        startsAt: new Date(past),
        slots: [
          { startsAt: past, durationMinutes: 45 },
          { startsAt: inv.slots[1]!.startsAt, durationMinutes: 45 },
        ],
      })
      .where(eq(interviewInvites.id, inv.id));
    expect((await runApplicantMaintenance()).invitesExpired).toBe(0);
    expect((await cand.client.req("GET", "/api/v1/applications/invites")).body.items).toHaveLength(1);
    const url = `/api/v1/applications/${cand.applicationId}/invites/${inv.id}/accept`;
    const passed = await cand.client.req("POST", url, { slotIndex: 0 });
    expect(passed.status).toBe(409);
    expect(passed.body.error.code).toBe("slot_passed");
    expect((await cand.client.req("POST", url, { slotIndex: 1 })).status).toBe(200);
  });

  it('"None of these times" is the decline with reason time', async () => {
    const emp = await employer();
    const cand = await delivered(emp);
    const inv = await inviteAt(emp, cand, [later(24 * 60), later(48 * 60)]);
    const r = await cand.client.req("POST", `/api/v1/applications/${cand.applicationId}/invites/${inv.id}/decline`, { reason: "time" });
    expect(r.body.invite).toMatchObject({ status: "declined", declineReason: "time", chosenSlot: null });
  });
});

describe("the team's calendar", () => {
  it("lists agreed and waiting interviews in a range, with the name as written; another company sees none", async () => {
    const emp = await employer();
    const a = await delivered(emp, "Aziza Rahimova");
    const b = await delivered(emp, "Bobur Toshev");
    const agreed = await agreedInterview(emp, a, new Date(Date.now() + DAY));
    await inviteAt(emp, b, [new Date(Date.now() + 2 * DAY), new Date(Date.now() + 9 * DAY)]);
    const q = (from: Date, to: Date, extra = "") =>
      `${emp.base}/interviews?from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(to.toISOString())}${extra}`;

    const week = await emp.client.req("GET", q(new Date(), new Date(Date.now() + 7 * DAY)));
    expect(week.status).toBe(200);
    expect(week.body.interviews.map((i: { fullName: string }) => i.fullName)).toEqual(["Aziza Rahimova", "Bobur Toshev"]);
    expect(week.body.interviews[0].invite.id).toBe(agreed.id);
    // A waiting invitation shows while any offered time is in the range.
    const later8 = await emp.client.req("GET", q(new Date(Date.now() + 8 * DAY), new Date(Date.now() + 10 * DAY)));
    expect(later8.body.interviews.map((i: { fullName: string }) => i.fullName)).toEqual(["Bobur Toshev"]);
    expect(
      (await emp.client.req("GET", q(new Date(), new Date(Date.now() + 7 * DAY), `&postingId=${randomUUID()}`))).body.interviews,
    ).toEqual([]);
    expect((await emp.client.req("GET", q(new Date(), new Date(Date.now() + 200 * DAY)))).body.error.code).toBe("invalid_range");

    // No account data: no candidate ids, no email.
    const raw = JSON.stringify(week.body);
    expect(raw).not.toContain(a.user.id);
    expect(raw).not.toContain(a.email);
    expect(raw).not.toContain("candidateUserId");

    const other = await employer("Boshqa MChJ");
    expect(
      (
        await other.client.req(
          "GET",
          `${E}/companies/${emp.companyId}/interviews?from=${encodeURIComponent(new Date().toISOString())}&to=${encodeURIComponent(new Date(Date.now() + DAY).toISOString())}`,
        )
      ).status,
    ).toBe(404);
  });

  it("gives an agreed interview as a calendar file; a waiting one or another company's is refused", async () => {
    const emp = await employer();
    const a = await delivered(emp, "Aziza Rahimova");
    const b = await delivered(emp, "Bobur Toshev");
    const agreed = await agreedInterview(emp, a);
    const waiting = await inviteAt(emp, b, [new Date(Date.now() + 3 * DAY)]);
    const ics = await emp.client.req("GET", `${emp.base}/interviews/${agreed.id}/calendar.ics`);
    expect(ics.status).toBe(200);
    expect(ics.headers["content-type"]).toContain("text/calendar");
    expect(ics.headers["cache-control"]).toBe("private, no-store");
    expect(String(ics.body)).toContain("SUMMARY:Aziza Rahimova — Buxgalter");
    expect(String(ics.body)).toContain("https://meet.example.com/abc-defg-hij");
    expect((await emp.client.req("GET", `${emp.base}/interviews/${waiting.id}/calendar.ics`)).status).toBe(409);
    const other = await employer("Boshqa MChJ");
    expect((await other.client.req("GET", `${other.base}/interviews/${agreed.id}/calendar.ics`)).status).toBe(404);
  });
});

describe("how did it go", () => {
  it("records the outcome after the start only; Didn't come stays with the company", async () => {
    const emp = await employer();
    const cand = await delivered(emp);
    const inv = await agreedInterview(emp, cand);
    const url = `${emp.base}/submissions/${cand.submissionId}/invites/${inv.id}/outcome`;
    const early = await emp.client.req("POST", url, { outcome: "next_round" });
    expect(early.body.error.code).toBe("interview_not_started");
    await moveToPast(inv.id);
    const before = (await kindsFor(cand.user.id)).length;
    const r = await emp.client.req("POST", url, { outcome: "no_show" });
    expect(r.status).toBe(200);
    expect(r.body.invite).toMatchObject({ outcome: "no_show" });
    const noShow = await db.select().from(events).where(eq(events.type, "interview.no_show"));
    expect(noShow).toHaveLength(1);
    expect(noShow[0]!.data).toMatchObject({ companyId: emp.companyId });
    // The candidate hears and sees nothing about it.
    expect(await kindsFor(cand.user.id)).toHaveLength(before);
    const mine = await cand.client.req("GET", `/api/v1/applications/${cand.applicationId}`);
    expect(JSON.stringify(mine.body)).not.toContain("no_show");
    // Another company's applicant is 404.
    const other = await employer("Boshqa MChJ");
    expect(
      (await other.client.req("POST", `${other.base}/submissions/${cand.submissionId}/invites/${inv.id}/outcome`, { outcome: "offer" }))
        .status,
    ).toBe(404);
  });
});

describe("interview kits", () => {
  function kitModel() {
    const requests: GenerateObjectRequest<unknown>[] = [];
    const provider: AiProvider = {
      name: "custom",
      supportsImages: false,
      supportsPdf: false,
      modelFor: () => "fake-flash",
      async generateObject<T>(req: GenerateObjectRequest<T>) {
        requests.push(req as GenerateObjectRequest<unknown>);
        const text = req.parts.map((p) => (p.type === "text" ? p.text : "")).join("\n");
        const ids = [...text.matchAll(/^([0-9a-f]{12}) \|/gm)].map((m) => m[1]!);
        let data: unknown;
        if (req.schemaName === "interview_kit_role") {
          data = {
            questions: [
              ...ids.map((id) => ({
                itemId: id,
                question: `Tell us about a time you used this: ${id}`,
                goodAnswer: "A concrete example.",
              })),
              { itemId: null, question: "Are you married or planning children soon?", goodAnswer: "No." },
              { itemId: null, question: "How do you check a month's figures before closing?", goodAnswer: "A clear routine." },
            ],
          };
        } else if (req.schemaName === "interview_kit_person") {
          data = { questions: ids.map((id) => ({ itemId: id, question: `What did you do with this at work? (${id})` })) };
        } else throw new Error(`No fake answer for ${req.schemaName}`);
        return { data: req.schema.parse(data), model: "fake-flash", usage: { inputTokens: 100, outputTokens: 100 } };
      },
    };
    return { provider, requests };
  }

  it("builds from the model, drops personal questions, caches, and reuses the role part for the next applicant", async () => {
    const emp = await employer();
    const a = await delivered(emp, "Aziza Rahimova");
    const b = await delivered(emp, "Bobur Toshev");
    config.EMPLOYER_AI = "on";
    const fake = kitModel();
    setAiProvider(fake.provider);
    const url = (c: Candidate) => `${emp.base}/submissions/${c.submissionId}/kit`;
    const first = await emp.client.req("POST", url(a));
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    expect(first.body.cached).toBe(false);
    expect(first.body.kit.roleSource).toBe("ai");
    const role = first.body.kit.role as { text: string; itemId: string | null }[];
    expect(role.length).toBeGreaterThanOrEqual(5);
    expect(role.length).toBeLessThanOrEqual(7);
    expect(role.some((q) => /married|children/i.test(q.text))).toBe(false);
    // One question per must-have first.
    const musts = CHECKLIST.items.filter((i) => i.kind === "must").map((i) => i.id);
    expect(role.slice(0, musts.length).map((q) => q.itemId)).toEqual(musts);
    expect(fake.requests.map((r) => r.schemaName)).toEqual(["interview_kit_role"]);
    // Never the CV: no request carries the applicant's name or phone.
    expect(JSON.stringify(fake.requests)).not.toContain("Aziza");
    expect(JSON.stringify(fake.requests)).not.toContain("+998901112233");

    expect((await emp.client.req("POST", url(a))).body.cached).toBe(true);
    fake.requests.length = 0;
    const second = await emp.client.req("POST", url(b));
    expect(second.body.kit.role).toEqual(first.body.kit.role);
    expect(fake.requests).toHaveLength(0);
    const page = await emp.client.req("GET", `${emp.base}/submissions/${a.submissionId}/interviewing`);
    expect(page.body.kit.role).toEqual(first.body.kit.role);
  });

  it("falls back to templates without AI, and goes with the CV at withdrawal", async () => {
    const emp = await employer();
    const cand = await delivered(emp);
    const r = await emp.client.req("POST", `${emp.base}/submissions/${cand.submissionId}/kit`);
    expect(r.status).toBe(200);
    expect(r.body.kit).toMatchObject({ roleSource: "template", personSource: "template" });
    expect(r.body.kit.role.length).toBeGreaterThanOrEqual(5);
    expect(await db.select().from(interviewKits)).toHaveLength(1);
    expect((await cand.client.req("POST", `/api/v1/applications/${cand.applicationId}/status`, { status: "withdrawn" })).status).toBe(200);
    expect(await db.select().from(interviewKits)).toEqual([]);
    const gone = await emp.client.req("POST", `${emp.base}/submissions/${cand.submissionId}/kit`);
    expect(gone.body.error.code).toBe("applicant_removed");
  });

  it("checks the model's questions in code", () => {
    for (const q of [
      "Are you married?",
      "Do you have children?",
      "Turmushga chiqqanmisiz?",
      "Сколько вам лет?",
      "Why did you leave your last job?",
    ]) {
      expect(personalTopic(q), q).toBe(true);
    }
    for (const q of ["How do you close the month in 1C?", "Soliq hisobotini qanday tayyorlaysiz?", "Как вы сверяете счета?"]) {
      expect(personalTopic(q), q).toBe(false);
    }
    const lines = CHECKLIST.items;
    const out = checkRole({ questions: [{ itemId: "unknown", question: "What is your age?", goodAnswer: "" }] }, lines, "en");
    expect(out.length).toBeGreaterThanOrEqual(5);
    expect(out.every((q) => !/age/i.test(q.text))).toBe(true);
    expect(templateRole(lines, "uz_cyrl").length).toBeGreaterThanOrEqual(5);
  });
});

describe("feedback", () => {
  it("one entry per interviewer per interview, checklist lines only, and the team count", async () => {
    const emp = await employer();
    const mate = await recruiter(emp);
    const cand = await delivered(emp);
    const waiting = await inviteAt(emp, cand, [new Date(Date.now() + 2 * DAY)]);
    const url = (id: string) => `${emp.base}/submissions/${cand.submissionId}/invites/${id}/feedback`;
    const must = CHECKLIST.items.find((i) => i.kind === "must")!.id;
    const notAgreed = await emp.client.req("PUT", url(waiting.id), { ratings: {}, overall: "yes" });
    expect(notAgreed.body.error.code).toBe("invite_not_accepted");
    await cand.client.req("POST", `/api/v1/applications/${cand.applicationId}/invites/${waiting.id}/accept`, {});

    const unknown = await emp.client.req("PUT", url(waiting.id), { ratings: { nope: "strong" }, overall: "yes" });
    expect(unknown.body.error.code).toBe("unknown_item");
    const mine = await emp.client.req("PUT", url(waiting.id), { ratings: { [must]: "strong" }, overall: "yes", notes: "Knows 1C well." });
    expect(mine.status).toBe(200);
    expect(mine.body.summary).toEqual({ yes: 1, maybe: 0, no: 0 });
    // Saving again replaces it.
    await emp.client.req("PUT", url(waiting.id), { ratings: { [must]: "ok" }, overall: "maybe", notes: "Knows 1C." });
    const theirs = await mate.client.req("PUT", url(waiting.id), { ratings: {}, overall: "no" });
    expect(theirs.body.summary).toEqual({ yes: 0, maybe: 1, no: 1 });
    expect(await db.select().from(interviewFeedback)).toHaveLength(2);

    // Deciders see colleagues' feedback.
    const page = await mate.client.req("GET", `${emp.base}/submissions/${cand.submissionId}/interviewing`);
    expect(page.body.feedback).toHaveLength(2);
    expect(page.body.feedback.find((f: { mine: boolean }) => !f.mine)).toMatchObject({
      authorName: "Owner Person",
      overall: "maybe",
      notes: "Knows 1C.",
    });
    expect(JSON.stringify(page.body)).not.toContain(emp.user.id);
    // Anyone else (the coming interviewer role) only after writing their own.
    const sub = (await db.query.submissions.findFirst({ where: eq(submissions.id, cand.submissionId) }))!;
    const outsider = randomUUID();
    expect((await feedbackFor(sub, outsider, "interviewer" as never)).entries).toEqual([]);
    expect((await feedbackFor(sub, mate.user.id, "interviewer" as never)).entries).toHaveLength(2);

    // Another company cannot write it.
    const other = await employer("Boshqa MChJ");
    expect(
      (
        await other.client.req("PUT", `${other.base}/submissions/${cand.submissionId}/invites/${waiting.id}/feedback`, {
          ratings: {},
          overall: "yes",
        })
      ).status,
    ).toBe(404);
  });

  it("goes at the retention purge, and the offer keeps no note", async () => {
    const emp = await employer();
    const cand = await delivered(emp);
    const inv = await agreedInterview(emp, cand);
    await emp.client.req("PUT", `${emp.base}/submissions/${cand.submissionId}/invites/${inv.id}/feedback`, {
      ratings: {},
      overall: "yes",
      notes: "Good.",
    });
    const sent = await emp.client.req("POST", `${emp.base}/submissions/${cand.submissionId}/offers`, {
      amount: 8_000_000,
      currency: "UZS",
      period: "month",
      answerBy: day(5),
      note: "Welcome aboard.",
    });
    expect(sent.status).toBe(201);
    const longAgo = new Date(Date.now() - (config.EMPLOYER_SNAPSHOT_RETENTION_DAYS + 1) * DAY);
    await db.update(postings).set({ status: "closed", updatedAt: longAgo }).where(eq(postings.id, emp.postingId));
    expect(await purgeSnapshots()).toBe(1);
    expect(await db.select().from(interviewFeedback)).toEqual([]);
    const [offer] = await db.select().from(offers);
    expect(offer!.note).toBeNull();
  });
});

describe("offers", () => {
  const offerBody = (extra: Record<string, unknown> = {}) => ({
    amount: 8_500_000,
    currency: "UZS",
    period: "month",
    gross: false,
    startDate: day(14),
    answerBy: day(5),
    note: "We liked your answers about 1C.",
    ...extra,
  });

  it("appears in the candidate's Offers, fills their offer fields, and Let's talk / Accept come back to the employer", async () => {
    const emp = await employer();
    const cand = await delivered(emp);
    const url = `${emp.base}/submissions/${cand.submissionId}/offers`;
    expect((await emp.client.req("POST", url, offerBody({ answerBy: day(0) }))).body.error.code).toBe("answer_by_out_of_range");
    expect((await emp.client.req("POST", url, offerBody({ answerBy: day(16) }))).body.error.code).toBe("answer_by_out_of_range");
    expect((await emp.client.req("POST", url, offerBody({ note: "x".repeat(1001) }))).status).toBe(400);
    const sent = await emp.client.req("POST", url, offerBody());
    expect(sent.status, JSON.stringify(sent.body)).toBe(201);
    const offerId = sent.body.offer.id as string;
    expect((await emp.client.req("POST", url, offerBody())).body.error.code).toBe("offer_open");

    // The stage is Offer, and the candidate hears through the offer only (no separate stage notice).
    expect((await db.query.submissions.findFirst({ where: eq(submissions.id, cand.submissionId) }))!.stage).toBe("offer");
    const told = await kindsFor(cand.user.id);
    expect(told.filter((n) => n.kind === "employer_offer")).toHaveLength(1);
    expect(told.filter((n) => n.kind === "employer_update" && (n.data as { stage: string }).stage === "offer")).toEqual([]);
    expect(
      renderText("en", { kind: "employer_offer", ...(told.find((n) => n.kind === "employer_offer")!.data as object) } as never)!.text,
    ).toContain("you have a job offer");

    const list = await cand.client.req("GET", "/api/v1/applications/offers");
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0]).toMatchObject({
      id: offerId,
      company: "Oila Market",
      amount: 8_500_000,
      status: "sent",
      title: "Buxgalter",
    });
    const app1 = (await db.query.applications.findFirst({ where: eq(applications.id, cand.applicationId) }))!;
    expect(app1.status).toBe("offer");
    expect(app1.offer).toMatchObject({ salary: 8_500_000, currency: "UZS", deadline: day(5), startDate: day(14) });
    const detail = await cand.client.req("GET", `/api/v1/applications/${cand.applicationId}`);
    expect(detail.body.application.employerOffer).toMatchObject({ id: offerId, status: "sent" });

    const answer = (a: string) =>
      cand.client.req("POST", `/api/v1/applications/${cand.applicationId}/offers/${offerId}/answer`, { answer: a });
    expect((await answer("discuss")).body.offer.status).toBe("discuss");
    expect((await answer("accept")).body.offer.status).toBe("accepted");
    expect((await answer("decline")).body.error.code).toBe("offer_closed");
    const team = (await kindsFor(emp.user.id))
      .filter((n) => n.kind === "employer_offer_answered")
      .map((n) => (n.data as { answer: string }).answer);
    expect(team).toEqual(["discuss", "accepted"]);
    // No name in the employer's notice.
    expect(JSON.stringify(await kindsFor(emp.user.id))).not.toContain("Dilnoza");
    const page = await emp.client.req("GET", `${emp.base}/submissions/${cand.submissionId}/interviewing`);
    expect(page.body.offers[0]).toMatchObject({ id: offerId, status: "accepted" });
    expect(JSON.stringify(page.body)).not.toContain(cand.user.id);

    // Another candidate cannot answer it.
    const stranger = await delivered(emp, "Bobur Toshev");
    expect(
      (await stranger.client.req("POST", `/api/v1/applications/${cand.applicationId}/offers/${offerId}/answer`, { answer: "decline" }))
        .status,
    ).toBe(404);
  });

  it("declining withdraws the application and the CV leaves the company", async () => {
    const emp = await employer();
    const cand = await delivered(emp);
    const sent = await emp.client.req("POST", `${emp.base}/submissions/${cand.submissionId}/offers`, offerBody());
    const r = await cand.client.req("POST", `/api/v1/applications/${cand.applicationId}/offers/${sent.body.offer.id}/answer`, {
      answer: "decline",
    });
    expect(r.body.offer.status).toBe("declined");
    expect((await db.query.applications.findFirst({ where: eq(applications.id, cand.applicationId) }))!.status).toBe("withdrawn");
    const row = (await db.query.submissions.findFirst({ where: eq(submissions.id, cand.submissionId) }))!;
    expect(row).toMatchObject({ stage: "withdrawn", snapshot: null });
    const team = (await kindsFor(emp.user.id)).filter((n) => n.kind === "employer_offer_answered");
    expect(team.map((n) => (n.data as { answer: string }).answer)).toEqual(["declined"]);
    expect((await db.select().from(offers))[0]!.note).toBeNull();
  });

  it("withdrawing takes back what it filled in and tells the candidate; expiry tells the team", async () => {
    const emp = await employer();
    const cand = await delivered(emp);
    const url = `${emp.base}/submissions/${cand.submissionId}/offers`;
    const first = await emp.client.req("POST", url, offerBody());
    const w = await emp.client.req("POST", `${url}/${first.body.offer.id}/withdraw`);
    expect(w.body.offer.status).toBe("withdrawn");
    expect((await db.query.applications.findFirst({ where: eq(applications.id, cand.applicationId) }))!.offer).toBeNull();
    const events = (await kindsFor(cand.user.id))
      .filter((n) => n.kind === "employer_offer")
      .map((n) => (n.data as { event: string }).event);
    expect(events).toEqual(["sent", "withdrawn"]);
    expect((await emp.client.req("POST", `${url}/${first.body.offer.id}/withdraw`)).body.error.code).toBe("offer_closed");
    expect((await cand.client.req("GET", "/api/v1/applications/offers")).body.items).toEqual([]);

    const second = await emp.client.req("POST", url, offerBody({ answerBy: day(2) }));
    expect(second.status).toBe(201);
    expect((await runApplicantMaintenance()).offersExpired).toBe(0);
    await db
      .update(offers)
      .set({ answerBy: day(-1) })
      .where(eq(offers.id, second.body.offer.id));
    expect((await runApplicantMaintenance()).offersExpired).toBe(1);
    expect((await runApplicantMaintenance()).offersExpired).toBe(0);
    const team = (await kindsFor(emp.user.id)).filter((n) => n.kind === "employer_offer_answered");
    expect(team.map((n) => (n.data as { answer: string }).answer)).toEqual(["expired"]);
  });

  it("people the team added get none: they move to the Offer stage instead", async () => {
    const emp = await employer();
    const cand = await delivered(emp);
    await db
      .update(submissions)
      .set({ source: "added", applicationId: null, candidateUserId: null })
      .where(eq(submissions.id, cand.submissionId));
    const r = await emp.client.req("POST", `${emp.base}/submissions/${cand.submissionId}/offers`, offerBody());
    expect(r.body.error.code).toBe("not_platform");
  });
});

describe("texts", () => {
  it("every Telegram text is in uz, ru and en", () => {
    expect(missingTranslations()).toEqual([]);
  });
});
