/** Applications on the platform (EMPLOYER_ADMIN_PLAN.md M5): delivery, the employer's inbox, stages and privacy. */
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setAiProvider } from "../src/ai/index.js";
import { config } from "../src/config.js";
import { db, sqlClient } from "../src/db/client.js";
import {
  applicantReviews,
  applications,
  companies,
  companyMembers,
  events,
  matches,
  notifications,
  postings,
  submissionNotes,
  submissions,
  users,
} from "../src/db/schema.js";
import { missingTranslations } from "../src/i18n.js";
import type { App } from "../src/http/server.js";
import { stopQueue } from "../src/jobs/queue.js";
import { escapeCsvCell } from "../src/lib/csv.js";
import { platformSender } from "../src/modules/applications/platform-sender.js";
import { sendApplication } from "../src/modules/applications/sending.js";
import { prepareApplication } from "../src/modules/applications/service.js";
import { runApplicantMaintenance } from "../src/modules/employers/maintenance.js";
import { NEW_APPLICANT_DAILY_CAP, notifyNewApplicant } from "../src/modules/employers/submission-notices.js";
import { CANDIDATE_STATUS, syncCandidateStatus } from "../src/modules/employers/submissions.js";
import { matchVacancy } from "../src/modules/matching/service.js";
import { renderText } from "../src/modules/notifications/telegram-channel.js";
import { Client, newApp, resetDb } from "./helpers.js";

let app: App;
const saved = { web: config.WEB_APP_URL, retention: config.EMPLOYER_SNAPSHOT_RETENTION_DAYS };
beforeAll(async () => {
  app = await newApp();
  config.WEB_APP_URL = "https://app.example.uz";
});
beforeEach(async () => {
  config.EMPLOYER_SIDE = "on";
  config.EMPLOYER_SNAPSHOT_RETENTION_DAYS = 180;
  setAiProvider(null);
  await resetDb();
});
afterAll(async () => {
  config.EMPLOYER_SIDE = "off";
  config.WEB_APP_URL = saved.web;
  config.EMPLOYER_SNAPSHOT_RETENTION_DAYS = saved.retention;
  await app.close();
  await stopQueue();
  await sqlClient.end();
});

const E = "/api/v1/employer";
const DAY = 86_400_000;
const PASSWORD = "Employer-submissions-test-42!";
const later = (minutes: number) => new Date(Date.now() + minutes * 60_000);

const CONTENT = {
  title: "Buxgalter",
  description: "Oila Market do‘konlar tarmog‘iga tajribali buxgalter kerak. Birlamchi hujjatlar, 1C da hisob yuritish va oylik hisobotlar.",
  responsibilities: ["1C da hisob yuritish", "Oylik hisobotlarni tayyorlash"],
  mustHaves: ["2 yil tajriba", "1C va Excel"],
  skills: ["1C", "Excel", "Power BI"],
  languagesRequired: ["Russian"],
  salaryMin: 7_000_000,
  salaryMax: 9_000_000,
  salaryCurrency: "UZS",
  salaryPeriod: "month",
  city: "Toshkent",
  workFormat: "office",
  extraContacts: [{ type: "phone", value: "+998 90 123 45 67" }],
};

async function account(name: string | null = null) {
  const client = new Client(app);
  const email = `${randomUUID()}@example.com`;
  const res = await client.req("POST", "/api/v1/auth/register", { email, password: PASSWORD, locale: "en" });
  expect(res.status).toBe(201);
  const [user] = await db.update(users).set({ displayName: name }).where(eq(users.email, email)).returning();
  return { client, user: user!, email };
}

/** A verified company with one live posting. */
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

/** An accountant looking for work, matched with the company's vacancy. */
async function candidate(vacancyId: string, name = "Dilnoza Karimova") {
  const c = await account(name);
  for (const [kind, text, data] of [
    ["experience", "Buxgalter — Korzinka", { title: "Buxgalter", company: "Korzinka", start: "2020-01", current: true }],
    ["skill", "1С", { name: "1С" }],
    ["skill", "Эксель", { name: "Эксель" }],
    ["language", "Русский язык", { name: "Русский язык" }],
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

/** Apply → prepared → Send. Returns the application id, still in its undo window. */
async function approved(c: Awaited<ReturnType<typeof candidate>>) {
  const created = await c.client.req("POST", `/api/v1/matches/${c.matchId}/applications`, {});
  expect(created.status).toBe(202);
  const id = created.body.application.id as string;
  await prepareApplication(id);
  const r = await c.client.req("POST", `/api/v1/applications/${id}/approve`);
  expect(r.status, JSON.stringify(r.body)).toBe(202);
  return id;
}

/** A delivered application and its submission id. */
async function delivered(emp: Awaited<ReturnType<typeof employer>>, name?: string) {
  const c = await candidate(emp.vacancyId, name);
  const applicationId = await approved(c);
  expect(await sendApplication(applicationId, later(11))).toBe("sent");
  const row = await db.query.submissions.findFirst({ where: eq(submissions.applicationId, applicationId) });
  return { c, applicationId, submissionId: row!.id };
}

const appOf = async (id: string) => (await db.query.applications.findFirst({ where: eq(applications.id, id) }))!;
const kindsFor = async (userId: string) =>
  (await db.select({ kind: notifications.kind }).from(notifications).where(eq(notifications.userId, userId))).map((n) => n.kind);

describe("the platform channel", () => {
  it("is chosen first for an employer's vacancy and starts at Send on approval", async () => {
    const emp = await employer();
    const c = await candidate(emp.vacancyId);
    const created = await c.client.req("POST", `/api/v1/matches/${c.matchId}/applications`, {});
    expect(created.body.application).toMatchObject({
      channel: "platform",
      target: emp.postingId,
      instructions: { channel: "platform", target: "", link: null },
    });
    const view = (await c.client.req("GET", "/api/v1/assistant")).body;
    expect(view.channels[0]).toEqual({ channel: "platform", chosen: 2, max: 3, effective: 2, lock: null });
    const lower = await c.client.req("PUT", "/api/v1/assistant", { levels: { platform: 1 } });
    expect(lower.status).toBe(409);
    expect(lower.body.error.code).toBe("level_not_available");
    const caps = (await c.client.req("GET", "/api/v1/capabilities")).body.channels;
    expect(caps[0]).toEqual({ channel: "platform", capability: "direct" });

    await prepareApplication(created.body.application.id);
    const sent = await c.client.req("POST", `/api/v1/applications/${created.body.application.id}/sent`);
    expect(sent.status).toBe(409);
    expect(sent.body.error.code).toBe("invalid_transition");
  });

  it("does not exist while EMPLOYER_SIDE is off", async () => {
    const emp = await employer();
    const c = await candidate(emp.vacancyId);
    config.EMPLOYER_SIDE = "off";
    const view = (await c.client.req("GET", "/api/v1/assistant")).body;
    expect(view.channels.map((x: { channel: string }) => x.channel)).not.toContain("platform");
    const caps = (await c.client.req("GET", "/api/v1/capabilities")).body.channels;
    expect(caps.map((x: { channel: string }) => x.channel)).not.toContain("platform");
  });
});

describe("delivery", () => {
  it("goes through the undo window and lands in the employer's inbox exactly as sent", async () => {
    const emp = await employer();
    const c = await candidate(emp.vacancyId);
    const id = await approved(c);
    expect(await sendApplication(id)).toBe("rescheduled");
    expect(await db.select().from(submissions)).toHaveLength(0);
    expect(await sendApplication(id, later(11))).toBe("sent");
    // A repeated job delivers nothing more.
    expect(await sendApplication(id, later(12))).toBe("skipped");
    const rows = await db.select().from(submissions);
    expect(rows).toHaveLength(1);
    const app_ = await appOf(id);
    expect(app_.status).toBe("submitted");
    expect(app_.evidence).toMatchObject({ kind: "platform", details: `submission:${rows[0]!.id}` });
    expect(rows[0]!.snapshot).toMatchObject({
      fullName: "Dilnoza Karimova",
      cv: app_.materials!.cv,
      message: app_.materials!.message,
      coverage: {
        skills: { mentioned: ["1C", "Excel"], notMentioned: ["Power BI"] },
        languages: { mentioned: ["Russian"], notMentioned: [] },
      },
    });
    expect(await kindsFor(emp.user.id)).toContain("employer_new_applicant");
    // H3: every new applicant gets a review row at delivery; without AI it says so and the skills coverage stays.
    expect(await db.select({ status: applicantReviews.status }).from(applicantReviews)).toEqual([{ status: "unavailable" }]);

    // The employer sees it; opening it marks it viewed and the candidate's tracker says so.
    const list = await emp.client.req("GET", `${emp.base}/postings/${emp.postingId}/submissions`);
    expect(list.status).toBe(200);
    expect(list.body.items).toEqual([
      expect.objectContaining({ id: rows[0]!.id, stage: "new", fullName: "Dilnoza Karimova", skillsMentioned: 2, skillsListed: 3 }),
    ]);
    expect(list.body.counts).toMatchObject({ all: 1, new: 1 });
    const detail = await emp.client.req("GET", `${emp.base}/submissions/${rows[0]!.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.submission).toMatchObject({ stage: "viewed", message: app_.materials!.message });
    expect(detail.body.submission.contacts).toEqual([{ type: "phone", value: "+998901112233" }]);
    expect((await appOf(id)).status).toBe("viewed");
    const mine = await c.client.req("GET", `/api/v1/applications/${id}`);
    expect(mine.body.application.employer).toMatchObject({ stage: "viewed", reason: null });
    const tracker = await c.client.req("GET", "/api/v1/applications");
    expect(tracker.body.items[0].employer).toMatchObject({ stage: "viewed" });

    const pdf = await emp.client.req("GET", `${emp.base}/submissions/${rows[0]!.id}/cv.pdf`);
    expect(pdf.status).toBe(200);
    expect(pdf.headers["content-type"]).toBe("application/pdf");
    expect(pdf.headers["cache-control"]).toBe("private, no-store");
    const csv = await emp.client.req("GET", `${emp.base}/postings/${emp.postingId}/submissions.csv`);
    expect(csv.status).toBe(200);
    expect(String(csv.body)).toContain("Dilnoza Karimova,'+998901112233,,,viewed,");
    expect(String(csv.body)).toContain("Must-haves shown,Source");
    expect(String(csv.body)).toMatch(/viewed,\d{4}-\d{2}-\d{2},,platform/);
    const audit = await db.select({ type: events.type }).from(events).where(eq(events.userId, emp.user.id));
    expect(audit.map((e) => e.type)).toEqual(expect.arrayContaining(["employer.cv_downloaded", "employer.applicants_exported"]));
  });

  it("records test mode without delivering", async () => {
    const emp = await employer();
    const c = await candidate(emp.vacancyId);
    await c.client.req("PUT", "/api/v1/assistant", { testMode: true });
    const id = await approved(c);
    expect(await sendApplication(id, later(11))).toBe("test");
    expect((await appOf(id)).status).toBe("test_recorded");
    expect(await db.select().from(submissions)).toHaveLength(0);
  });

  it("returns the application to review when the posting closed or the company was suspended", async () => {
    const emp = await employer();
    const a = await candidate(emp.vacancyId, "A Person");
    const first = await approved(a);
    expect((await emp.client.req("POST", `${emp.base}/postings/${emp.postingId}/pause`)).status).toBe(200);
    expect(await sendApplication(first, later(11))).toBe("skipped");
    expect((await appOf(first)).status).toBe("prepared");

    await emp.client.req("POST", `${emp.base}/postings/${emp.postingId}/resume`);
    const second = await candidate(emp.vacancyId, "B Person");
    const id = await approved(second);
    await db.update(companies).set({ suspendedAt: new Date(), suspendedReason: "fraud" }).where(eq(companies.id, emp.companyId));
    expect(await sendApplication(id, later(11))).toBe("skipped");
    expect((await appOf(id)).status).toBe("prepared");
    expect(await db.select().from(submissions)).toHaveLength(0);
  });

  it("refuses inside its own transaction when the posting is no longer live", async () => {
    const emp = await employer();
    const c = await candidate(emp.vacancyId);
    const id = await approved(c);
    await db.update(postings).set({ status: "paused" }).where(eq(postings.id, emp.postingId));
    const result = await platformSender.send((await appOf(id))!, {} as never);
    expect(result).toMatchObject({ ok: false, code: "vacancy_closed", channelFault: false });
    // The same refusal while already "sending" (the vacancy closed between the checks and delivery).
    await db.update(applications).set({ status: "sending" }).where(eq(applications.id, id));
    expect(await sendApplication(id, later(11))).toBe("skipped");
    expect((await appOf(id)).status).toBe("prepared");
  });

  it("recovers after a crash in both branches without a second delivery", async () => {
    const emp = await employer();
    // Crashed after delivering: the submission exists, so it is recorded as sent.
    const a = await candidate(emp.vacancyId, "A Person");
    const first = await approved(a);
    await platformSender.send(await appOf(first), {} as never);
    await db.update(applications).set({ status: "sending" }).where(eq(applications.id, first));
    expect(await sendApplication(first, later(11))).toBe("sent");
    expect((await appOf(first)).evidence).toMatchObject({ kind: "platform" });

    // Crashed before delivering: it is delivered now, once.
    const b = await candidate(emp.vacancyId, "B Person");
    const second = await approved(b);
    await db.update(applications).set({ status: "sending" }).where(eq(applications.id, second));
    expect(await sendApplication(second, later(11))).toBe("sent");
    expect(await sendApplication(second, later(12))).toBe("skipped");
    expect(await db.select().from(submissions)).toHaveLength(2);
  });

  it("lets Autopilot send on the platform within its rules", async () => {
    const emp = await employer();
    const c = await candidate(emp.vacancyId);
    const { channelState } = await import("../src/modules/assistant/service.js");
    expect((await channelState(c.user.id, "platform", undefined, true)).max).toBe(3);
  });
});

describe("the employer's inbox", () => {
  it("is 404 for every other company's member", async () => {
    const emp = await employer();
    const { submissionId } = await delivered(emp);
    const other = await employer("Boshqa Kompaniya");
    const theirs = `${E}/companies/${emp.companyId}`;
    for (const [method, url, body] of [
      ["GET", `${theirs}/submissions`, undefined],
      ["GET", `${theirs}/postings/${emp.postingId}/submissions`, undefined],
      ["GET", `${theirs}/submissions/${submissionId}`, undefined],
      ["GET", `${theirs}/submissions/${submissionId}/cv.pdf`, undefined],
      ["GET", `${theirs}/postings/${emp.postingId}/submissions.csv`, undefined],
      ["POST", `${theirs}/submissions/${submissionId}/stage`, { stage: "shortlisted" }],
      ["POST", `${theirs}/submissions/${submissionId}/notes`, { body: "x" }],
      // H12: assignment, a vacancy's team and activity.
      ["PUT", `${theirs}/submissions/${submissionId}/assignee`, { userId: null }],
      ["PUT", `${theirs}/postings/${emp.postingId}/team`, { ownerUserId: null, team: [] }],
      ["GET", `${theirs}/postings/${emp.postingId}/activity`, undefined],
      ["GET", `${theirs}/overview`, undefined],
      // H4: answering many, ready messages, review order and the close dialog.
      ["POST", `${theirs}/submissions/bulk`, { ids: [submissionId], stage: "shortlisted" }],
      ["POST", `${theirs}/submissions/${submissionId}/message`, { purpose: "invite_to_talk" }],
      ["GET", `${theirs}/postings/${emp.postingId}/submissions/queue`, undefined],
      ["GET", `${theirs}/postings/${emp.postingId}/close-preview`, undefined],
      ["POST", `${other.base}/submissions/${submissionId}/message`, { purpose: "invite_to_talk" }],
      ["GET", `${other.base}/postings/${emp.postingId}/submissions/queue`, undefined],
      ["GET", `${other.base}/postings/${emp.postingId}/close-preview`, undefined],
      // H7: the calendar, kits, feedback, outcomes and offers.
      ["GET", `${theirs}/interviews?from=2026-01-01T00:00:00Z&to=2026-01-02T00:00:00Z`, undefined],
      ["GET", `${theirs}/submissions/${submissionId}/interviewing`, undefined],
      ["POST", `${theirs}/submissions/${submissionId}/kit`, undefined],
      ["POST", `${theirs}/submissions/${submissionId}/offers`, { amount: 1, currency: "UZS", period: "month", answerBy: "2099-01-01" }],
      ["GET", `${other.base}/submissions/${submissionId}/interviewing`, undefined],
      ["POST", `${other.base}/submissions/${submissionId}/kit`, undefined],
      ["POST", `${other.base}/submissions/${submissionId}/offers`, { amount: 1, currency: "UZS", period: "month", answerBy: "2099-01-01" }],
      // Their own company id with someone else's applicant or posting.
      ["GET", `${other.base}/submissions/${submissionId}`, undefined],
      ["GET", `${other.base}/submissions/${submissionId}/cv.pdf`, undefined],
      ["POST", `${other.base}/submissions/${submissionId}/stage`, { stage: "shortlisted" }],
      ["POST", `${other.base}/submissions/${submissionId}/notes`, { body: "x" }],
      ["PUT", `${other.base}/submissions/${submissionId}/assignee`, { userId: null }],
      ["PUT", `${other.base}/postings/${emp.postingId}/team`, { ownerUserId: null, team: [] }],
      ["GET", `${other.base}/postings/${emp.postingId}/activity`, undefined],
      ["GET", `${other.base}/postings/${emp.postingId}/submissions`, undefined],
      ["GET", `${other.base}/postings/${emp.postingId}/submissions.csv`, undefined],
    ] as const) {
      expect((await other.client.req(method, url, body)).status, `${method} ${url}`).toBe(404);
    }
    expect((await db.query.submissions.findFirst({ where: eq(submissions.id, submissionId) }))!.stage).toBe("new");
    config.EMPLOYER_SIDE = "off";
    expect((await emp.client.req("GET", `${emp.base}/submissions`)).status).toBe(404);
  });

  it("returns nothing from outside the snapshot", async () => {
    const emp = await employer();
    const { c, submissionId, applicationId } = await delivered(emp);
    const responses = [
      await emp.client.req("GET", `${emp.base}/submissions`),
      await emp.client.req("GET", `${emp.base}/postings/${emp.postingId}/submissions`),
      await emp.client.req("GET", `${emp.base}/submissions/${submissionId}`),
      await emp.client.req("POST", `${emp.base}/submissions/${submissionId}/stage`, { stage: "shortlisted" }),
      await emp.client.req("POST", `${emp.base}/submissions/${submissionId}/notes`, { body: "Call on Monday" }),
      await emp.client.req("GET", `${emp.base}/overview`),
      // H4.
      await emp.client.req("GET", `${emp.base}/postings/${emp.postingId}/submissions/queue`),
      await emp.client.req("GET", `${emp.base}/postings/${emp.postingId}/close-preview`),
      await emp.client.req("POST", `${emp.base}/submissions/${submissionId}/message`, { purpose: "invite_to_talk" }),
      await emp.client.req("POST", `${emp.base}/submissions/bulk`, { ids: [submissionId], stage: "contacted" }),
      // H5.
      await emp.client.req("GET", `${emp.base}/me/notifications`),
      await emp.client.req("PUT", `${emp.base}/me/notifications`, { notify: "brief", briefTime: "08:00", briefDays: "daily" }),
      // H7.
      await emp.client.req(
        "GET",
        `${emp.base}/interviews?from=${encodeURIComponent(new Date().toISOString())}&to=${encodeURIComponent(new Date(Date.now() + 86_400_000).toISOString())}`,
      ),
      await emp.client.req("GET", `${emp.base}/submissions/${submissionId}/interviewing`),
      await emp.client.req("POST", `${emp.base}/submissions/${submissionId}/kit`),
      // H8.
      await emp.client.req("GET", `${emp.base}/today`),
      await emp.client.req("GET", `${emp.base}/reports`),
      // H10.
      await emp.client.req("POST", `${emp.base}/postings/${emp.postingId}/reach`),
      await emp.client.req("GET", `${emp.base}/postings/${emp.postingId}/translation`),
      await emp.client.req("GET", `${emp.base}/postings/${emp.postingId}/past-applicants`),
      // H11: the company with its images and channel, and the ready Telegram post.
      await emp.client.req("GET", emp.base),
      await emp.client.req("POST", `${emp.base}/postings/${emp.postingId}/telegram-post`, { style: "short" }),
      // H12: assignment, a vacancy's team and activity.
      await emp.client.req("PUT", `${emp.base}/submissions/${submissionId}/assignee`, { userId: emp.user.id }),
      await emp.client.req("PUT", `${emp.base}/postings/${emp.postingId}/team`, { ownerUserId: emp.user.id, team: [] }),
      await emp.client.req("GET", `${emp.base}/postings/${emp.postingId}/activity`),
    ];
    for (const r of responses) {
      expect(r.status, JSON.stringify(r.body).slice(0, 200)).toBeLessThan(300);
      const text = JSON.stringify(r.body);
      for (const secret of [
        c.user.id,
        c.email,
        applicationId,
        c.matchId,
        "candidateUserId",
        "factIds",
        "factId",
        '"check"',
        '"facts"',
        '"answers"',
        "avatar",
        "score",
        // H5: Telegram card ids stay on the server.
        "telegramCards",
        "chatId",
        // H6: who added a person and where their file is stay on the server.
        "addedBy",
        "storageKey",
        "contactKeys",
      ]) {
        expect(text, secret).not.toContain(secret);
      }
    }
    expect(Object.keys(responses[2]!.body.submission).sort()).toEqual(
      [
        // H6: where the person came from, their original file and earlier rows in this company.
        "added",
        "original",
        "seenBefore",
        "source",
        "contacts",
        "coverage",
        "cv",
        "deliveredAt",
        "firstViewedAt",
        "fullName",
        "hasInvite",
        "headline",
        "history",
        "id",
        // H12: the member it is assigned to and the team's notes thread.
        "assigneeUserId",
        "notes",
        // M6: the company's own interview invitations.
        "invites",
        "language",
        "message",
        "postingId",
        "rejectionReason",
        // H3: the assistant's reading (unavailable here: no AI in this test).
        "review",
        // H9: the answers to the employer's screening questions.
        "screening",
        "skillsListed",
        "skillsMentioned",
        "stage",
        "stageChangedAt",
        "title",
      ].sort(),
    );
    // Notes are private to the company: the candidate never sees them.
    const mine = await c.client.req("GET", `/api/v1/applications/${applicationId}`);
    expect(JSON.stringify(mine.body)).not.toContain("Call on Monday");
  });

  it("keeps the snapshot when the candidate later edits their profile", async () => {
    const emp = await employer();
    const { c, submissionId } = await delivered(emp);
    const before = (await db.query.submissions.findFirst({ where: eq(submissions.id, submissionId) }))!.snapshot;
    await c.client.req("POST", "/api/v1/profile/facts", { kind: "skill", text: "Power BI", data: { name: "Power BI" } });
    await db.update(users).set({ displayName: "Changed Name" }).where(eq(users.id, c.user.id));
    const after = (await emp.client.req("GET", `${emp.base}/submissions/${submissionId}`)).body.submission;
    expect(after.fullName).toBe("Dilnoza Karimova");
    expect(after.coverage).toEqual(before!.coverage);
    expect(after.cv.skills.map((s: { text: string }) => s.text)).not.toContain("Power BI");
  });

  it("clears the snapshot and the private notes on withdrawal and removes the row with the account", async () => {
    const emp = await employer();
    const { c, submissionId, applicationId } = await delivered(emp);
    const notesUrl = `${emp.base}/submissions/${submissionId}/notes`;
    expect((await emp.client.req("POST", notesUrl, { body: "Strong on 1C, call Monday" })).status).toBe(201);
    expect(await db.select().from(submissionNotes).where(eq(submissionNotes.submissionId, submissionId))).toHaveLength(1);
    expect((await c.client.req("POST", `/api/v1/applications/${applicationId}/status`, { status: "withdrawn" })).status).toBe(200);
    const row = (await db.query.submissions.findFirst({ where: eq(submissions.id, submissionId) }))!;
    // HIRING_PLAN.md H0: the company's notes about a person leave with the person's CV.
    expect(row).toMatchObject({ stage: "withdrawn", snapshot: null });
    expect(await db.select().from(submissionNotes).where(eq(submissionNotes.submissionId, submissionId))).toHaveLength(0);
    const late = await emp.client.req("POST", notesUrl, { body: "Written after they left" });
    expect(late).toMatchObject({ status: 409, body: { error: { code: "applicant_removed" } } });
    expect(await db.select().from(submissionNotes).where(eq(submissionNotes.submissionId, submissionId))).toHaveLength(0);
    const list = await emp.client.req("GET", `${emp.base}/submissions`);
    expect(list.body.items[0]).toMatchObject({ stage: "withdrawn", fullName: null, headline: null });
    const detail = (await emp.client.req("GET", `${emp.base}/submissions/${submissionId}`)).body.submission;
    expect(detail).toMatchObject({ cv: null, message: null, coverage: null, contacts: [] });
    expect((await emp.client.req("GET", `${emp.base}/submissions/${submissionId}/cv.pdf`)).status).toBe(404);
    expect((await emp.client.req("POST", `${emp.base}/submissions/${submissionId}/stage`, { stage: "shortlisted" })).status).toBe(409);

    const other = await delivered(emp, "Second Person");
    expect((await other.c.client.req("DELETE", "/api/v1/auth/me", { confirm: "DELETE", password: PASSWORD })).status).toBe(204);
    expect(await db.query.submissions.findFirst({ where: eq(submissions.id, other.submissionId) })).toBeUndefined();
  });
});

describe("stages", () => {
  it("follows the table: what the candidate sees and whether they are told", async () => {
    const expected: Array<[stage: "shortlisted" | "contacted" | "interview" | "offer", status: string, told: boolean]> = [
      ["shortlisted", "viewed", false],
      ["contacted", "responded", true],
      ["interview", "interview", true],
      ["offer", "offer", true],
    ];
    const emp = await employer();
    const { c, submissionId, applicationId } = await delivered(emp);
    for (const [stage, status, told] of expected) {
      await db.delete(notifications).where(eq(notifications.userId, c.user.id));
      const r = await emp.client.req("POST", `${emp.base}/submissions/${submissionId}/stage`, { stage });
      expect(r.status, stage).toBe(200);
      expect(r.body.submission.stage).toBe(stage);
      expect((await appOf(applicationId)).status, stage).toBe(status);
      expect((await kindsFor(c.user.id)).includes("employer_update"), stage).toBe(told);
    }
    const history = (await emp.client.req("GET", `${emp.base}/submissions/${submissionId}`)).body.submission.history;
    expect(history.map((h: { to: string }) => h.to)).toEqual(["new", "shortlisted", "contacted", "interview", "offer"]);
    expect(history[1].by).toBe("Owner Person");
    const timeline = await db
      .select({ data: events.data })
      .from(events)
      .where(and(eq(events.userId, c.user.id), eq(events.type, "application.employer_update")));
    expect(timeline.map((e) => e.data.stage)).toEqual(["shortlisted", "contacted", "interview", "offer"]);

    // Hired is final and changes nothing for the candidate.
    expect((await emp.client.req("POST", `${emp.base}/submissions/${submissionId}/stage`, { stage: "hired" })).status).toBe(200);
    expect((await appOf(applicationId)).status).toBe("offer");
    expect((await emp.client.req("POST", `${emp.base}/submissions/${submissionId}/stage`, { stage: "interview" })).status).toBe(409);
    expect(CANDIDATE_STATUS.hired).toEqual({ status: null, notify: false });
  });

  it("needs a reason to reject, tells the candidate with it, and is final", async () => {
    const emp = await employer();
    const { c, submissionId, applicationId } = await delivered(emp);
    const noReason = await emp.client.req("POST", `${emp.base}/submissions/${submissionId}/stage`, { stage: "rejected" });
    expect(noReason.status).toBe(400);
    expect(noReason.body.error.code).toBe("reason_required");
    const r = await emp.client.req("POST", `${emp.base}/submissions/${submissionId}/stage`, {
      stage: "rejected",
      rejectionReason: "position_filled",
    });
    expect(r.body.submission).toMatchObject({ stage: "rejected", rejectionReason: "position_filled" });
    expect((await appOf(applicationId)).status).toBe("rejected");
    const [n] = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, c.user.id), eq(notifications.kind, "employer_update")));
    expect(n!.data).toMatchObject({ stage: "rejected", reason: "position_filled", applicationId });
    expect((await c.client.req("GET", `/api/v1/applications/${applicationId}`)).body.application.employer).toMatchObject({
      stage: "rejected",
      reason: "position_filled",
    });
    expect((await emp.client.req("POST", `${emp.base}/submissions/${submissionId}/stage`, { stage: "shortlisted" })).status).toBe(409);
  });

  it("leaves a status the candidate set themselves when the table's change is not allowed", async () => {
    const emp = await employer();
    const { c, submissionId, applicationId } = await delivered(emp);
    expect((await c.client.req("POST", `/api/v1/applications/${applicationId}/status`, { status: "interview" })).status).toBe(200);
    const r = await emp.client.req("POST", `${emp.base}/submissions/${submissionId}/stage`, { stage: "contacted" });
    expect(r.status).toBe(200);
    expect((await appOf(applicationId)).status).toBe("interview");
    const recorded = await db
      .select()
      .from(events)
      .where(and(eq(events.userId, c.user.id), eq(events.type, "application.employer_update")));
    expect(recorded.map((e) => e.data.stage)).toContain("contacted");
    const sub = (await db.query.submissions.findFirst({ where: eq(submissions.id, submissionId) }))!;
    expect(await syncCandidateStatus(sub, "offer")).toEqual({ changed: true });
  });

  it("refuses writes for a suspended company and requires CSRF", async () => {
    const emp = await employer();
    const { submissionId } = await delivered(emp);
    const noCsrf = await emp.client.req(
      "POST",
      `${emp.base}/submissions/${submissionId}/stage`,
      { stage: "shortlisted" },
      { "x-requested-with": "" },
    );
    expect(noCsrf.status).toBe(403);
    await db.update(companies).set({ suspendedAt: new Date(), suspendedReason: "fraud" }).where(eq(companies.id, emp.companyId));
    const r = await emp.client.req("POST", `${emp.base}/submissions/${submissionId}/stage`, { stage: "shortlisted" });
    expect(r.body.error.code).toBe("company_suspended");
    // Reading still works but marks nothing.
    expect((await emp.client.req("GET", `${emp.base}/submissions/${submissionId}`)).body.submission.stage).toBe("new");
  });
});

describe("overview", () => {
  it("counts new and waiting applicants, the stack and the last 7 days", async () => {
    const emp = await employer();
    const first = await delivered(emp, "A Person");
    const second = await delivered(emp, "B Person");
    await db
      .update(submissions)
      .set({ deliveredAt: new Date(Date.now() - 4 * DAY) })
      .where(eq(submissions.id, first.submissionId));
    await emp.client.req("POST", `${emp.base}/submissions/${second.submissionId}/stage`, { stage: "interview" });
    const r = await emp.client.req("GET", `${emp.base}/overview`);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      newApplicants: 1,
      waiting: 1,
      nextInterview: null,
      // Two people were suggested the vacancy: below 10, so the number is hidden (principle 7).
      funnel7d: { suggestedTo: null, openedBy: 0, applied: 2, shortlisted: 1, interviews: 1 },
      postings: { live: 1, pending: 0, expiringSoon: 0 },
    });
    expect(r.body.stack.map((s: { id: string }) => s.id)).toEqual([first.submissionId]);
    const all = await emp.client.req("GET", `${emp.base}/submissions?stage=interview`);
    expect(all.body.items.map((s: { id: string }) => s.id)).toEqual([second.submissionId]);
  });
});

describe("notifications", () => {
  it("announces 10 applicants a day per company, then one summary, then nothing", async () => {
    const emp = await employer();
    const { c, applicationId } = await delivered(emp);
    await db.delete(notifications).where(eq(notifications.userId, emp.user.id));
    // More deliveries today, inserted directly: the cap counts the company's deliveries since local midnight.
    const app0 = await appOf(applicationId);
    const extra = [];
    for (let i = 0; i < NEW_APPLICANT_DAILY_CAP + 2; i++) {
      const [u] = await db
        .insert(users)
        .values({ email: `${randomUUID()}@example.com` })
        .returning();
      const [a] = await db
        .insert(applications)
        .values({
          userId: u!.id,
          vacancyId: app0.vacancyId,
          channel: "platform",
          target: emp.postingId,
          language: "en",
          status: "submitted",
        })
        .returning();
      extra.push(a!.id);
    }
    const outcomes = [];
    for (const [i, id] of extra.entries()) {
      const [s] = await db
        .insert(submissions)
        .values({
          applicationId: id,
          vacancyId: app0.vacancyId,
          companyId: emp.companyId,
          postingId: emp.postingId,
          candidateUserId: c.user.id,
        })
        .returning();
      outcomes.push(await notifyNewApplicant({ companyId: emp.companyId, postingId: emp.postingId, submissionId: s!.id, title: `T${i}` }));
    }
    // One delivery already happened today, so 9 more are announced, then a summary, then quiet.
    expect(outcomes.filter((o) => o === "announced")).toHaveLength(NEW_APPLICANT_DAILY_CAP - 1);
    expect(outcomes.filter((o) => o === "summary")).toHaveLength(1);
    expect(outcomes.at(-1)).toBe("quiet");
    const kinds = await kindsFor(emp.user.id);
    expect(kinds.filter((k) => k === "employer_new_applicant")).toHaveLength(NEW_APPLICANT_DAILY_CAP - 1);
    expect(kinds.filter((k) => k === "employer_applicants_waiting")).toHaveLength(1);
  });

  it("keeps the two inboxes apart", async () => {
    const emp = await employer();
    const { c } = await delivered(emp);
    const employerInbox = await emp.client.req("GET", "/api/v1/notifications?audience=employer");
    expect(employerInbox.body.items.map((n: { kind: string }) => n.kind)).toContain("employer_new_applicant");
    const candidateInbox = await emp.client.req("GET", "/api/v1/notifications?audience=candidate");
    const everything = await emp.client.req("GET", "/api/v1/notifications");
    expect(everything.body.items.map((n: { kind: string }) => n.kind)).toContain("employer_new_applicant");
    expect(candidateInbox.body.items.map((n: { kind: string }) => n.kind)).not.toContain("employer_new_applicant");
    expect(candidateInbox.body.unread).toBe(0);
    const mine = await c.client.req("GET", "/api/v1/notifications");
    expect(mine.body.items.map((n: { kind: string }) => n.kind)).toContain("application_sent");
  });

  it("renders the Telegram texts in three languages without the candidate's name", () => {
    expect(missingTranslations()).toEqual([]);
    for (const locale of ["uz", "ru", "en"] as const) {
      const applicant = renderText(locale, {
        kind: "employer_new_applicant",
        companyId: randomUUID(),
        postingId: randomUUID(),
        submissionId: "s1",
        title: "Buxgalter",
      })!;
      expect(applicant.text).toContain("Buxgalter");
      expect(JSON.stringify(applicant.keyboard)).toContain("https://app.example.uz/employer/applicants/s1");
      const update = renderText(locale, {
        kind: "employer_update",
        applicationId: "a1",
        stage: "rejected",
        reason: "position_filled",
        vacancyId: randomUUID(),
        title: "Buxgalter",
        company: "Oila Market",
      })!;
      expect(update.text).not.toContain("position_filled");
      expect(JSON.stringify(update.keyboard)).toContain("/applications/a1");
      expect(renderText(locale, { kind: "employer_applicants_waiting", companyId: "c", waiting: 3, oldestDays: 4 })!.text).toContain("3");
    }
  });
});

describe("daily care", () => {
  it("reminds about waiting applicants once a day and purges old snapshots", async () => {
    const emp = await employer();
    const { submissionId } = await delivered(emp);
    await db
      .update(submissions)
      .set({ deliveredAt: new Date(Date.now() - 5 * DAY) })
      .where(eq(submissions.id, submissionId));
    await db.delete(notifications).where(eq(notifications.userId, emp.user.id));
    // H5: members who get the morning brief read the waiting people there; only `off` members get this reminder.
    await db.update(companyMembers).set({ notify: "off" }).where(eq(companyMembers.userId, emp.user.id));
    expect((await runApplicantMaintenance()).reminded).toBe(1);
    expect((await runApplicantMaintenance()).reminded).toBe(0);
    expect((await kindsFor(emp.user.id)).filter((k) => k === "employer_applicants_waiting")).toHaveLength(1);

    expect((await runApplicantMaintenance()).purged).toBe(0);
    expect(
      (await emp.client.req("POST", `${emp.base}/submissions/${submissionId}/notes`, { body: "Maybe for spring" })).status,
    ).toBe(201);
    await db
      .update(postings)
      .set({ status: "closed", closedReason: "filled", updatedAt: new Date(Date.now() - 181 * DAY) })
      .where(eq(postings.id, emp.postingId));
    expect((await runApplicantMaintenance()).purged).toBe(1);
    expect((await runApplicantMaintenance()).purged).toBe(0);
    const row = (await db.query.submissions.findFirst({ where: eq(submissions.id, submissionId) }))!;
    expect(row.snapshot).toBeNull();
    expect(await db.select().from(submissionNotes).where(eq(submissionNotes.submissionId, submissionId))).toHaveLength(0);
    expect(row.purgedAt).not.toBeNull();
    expect((await emp.client.req("POST", `${emp.base}/submissions/${submissionId}/notes`, { body: "x" })).status).toBe(409);
  });
});

describe("CSV cells", () => {
  it("cannot run as formulas", () => {
    expect(escapeCsvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(escapeCsvCell("+998901112233")).toBe("'+998901112233");
    expect(escapeCsvCell('a,"b"')).toBe('"a,""b"""');
    expect(escapeCsvCell(null)).toBe("");
  });
});
