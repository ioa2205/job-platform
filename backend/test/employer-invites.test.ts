/** Interview invitations (EMPLOYER_ADMIN_PLAN.md M6): invite, accept, decline, cancel, expiry and reminders. */
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setAiProvider } from "../src/ai/index.js";
import { config } from "../src/config.js";
import { db, sqlClient } from "../src/db/client.js";
import { applications, companies, interviewInvites, interviews, matches, notifications, submissions, users } from "../src/db/schema.js";
import { missingTranslations } from "../src/i18n.js";
import type { App } from "../src/http/server.js";
import { stopQueue } from "../src/jobs/queue.js";
import { sendApplication } from "../src/modules/applications/sending.js";
import { prepareApplication } from "../src/modules/applications/service.js";
import { runApplicantMaintenance } from "../src/modules/employers/maintenance.js";
import { sendInterviewReminders } from "../src/modules/interviews/service.js";
import { matchVacancy } from "../src/modules/matching/service.js";
import { renderText } from "../src/modules/notifications/telegram-channel.js";
import { Client, newApp, resetDb } from "./helpers.js";

let app: App;
const saved = { web: config.WEB_APP_URL };
beforeAll(async () => {
  app = await newApp();
  config.WEB_APP_URL = "https://app.example.uz";
});
beforeEach(async () => {
  config.EMPLOYER_SIDE = "on";
  setAiProvider(null);
  await resetDb();
});
afterAll(async () => {
  config.EMPLOYER_SIDE = "off";
  config.WEB_APP_URL = saved.web;
  await app.close();
  await stopQueue();
  await sqlClient.end();
});

const E = "/api/v1/employer";
const HOUR = 3_600_000;
const DAY = 86_400_000;
const PASSWORD = "Employer-invites-test-42!";
const later = (minutes: number) => new Date(Date.now() + minutes * 60_000);

const CONTENT = {
  title: "Buxgalter",
  description: "Oila Market do‘konlar tarmog‘iga tajribali buxgalter kerak. Birlamchi hujjatlar, 1C da hisob yuritish va oylik hisobotlar.",
  responsibilities: ["1C da hisob yuritish"],
  mustHaves: ["2 yil tajriba"],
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

async function account(name: string | null = null) {
  const client = new Client(app);
  const email = `${randomUUID()}@example.com`;
  const res = await client.req("POST", "/api/v1/auth/register", { email, password: PASSWORD, locale: "en" });
  expect(res.status).toBe(201);
  const [user] = await db.update(users).set({ displayName: name }).where(eq(users.email, email)).returning();
  return { client, user: user! };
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
  return { ...owner, companyId, base, vacancyId: p.body.posting.vacancyId as string };
}

async function delivered(emp: Awaited<ReturnType<typeof employer>>, name = "Dilnoza Karimova") {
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

const inviteBody = (startsAt: Date, extra: Record<string, unknown> = {}) => ({
  startsAt: startsAt.toISOString(),
  durationMinutes: 45,
  format: "online",
  meetingUrl: "https://meet.example.com/abc-defg-hij",
  note: "Bring your diploma, please.",
  ...extra,
});

async function invite(emp: Awaited<ReturnType<typeof employer>>, submissionId: string, startsAt = new Date(Date.now() + 3 * DAY)) {
  const r = await emp.client.req("POST", `${emp.base}/submissions/${submissionId}/invites`, inviteBody(startsAt));
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.invite as { id: string; status: string; startsAt: string };
}

const kinds = (userId: string) =>
  db.select({ kind: notifications.kind, data: notifications.data }).from(notifications).where(eq(notifications.userId, userId));

describe("employer: inviting", () => {
  it("accepts a time from one hour to 60 days ahead, 15–240 minutes, https meeting links only", async () => {
    const emp = await employer();
    const { submissionId } = await delivered(emp);
    const url = `${emp.base}/submissions/${submissionId}/invites`;
    for (const startsAt of [new Date(Date.now() + 30 * 60_000), new Date(Date.now() + 61 * DAY)]) {
      const r = await emp.client.req("POST", url, inviteBody(startsAt));
      expect(r.status).toBe(400);
      expect(r.body.error.code).toBe("invite_time_out_of_range");
    }
    expect((await emp.client.req("POST", url, inviteBody(later(24 * 60), { durationMinutes: 10 }))).status).toBe(400);
    expect((await emp.client.req("POST", url, inviteBody(later(24 * 60), { durationMinutes: 300 }))).status).toBe(400);
    expect((await emp.client.req("POST", url, inviteBody(later(24 * 60), { meetingUrl: "http://meet.example.com/x" }))).status).toBe(400);
    expect((await emp.client.req("POST", url, inviteBody(later(24 * 60), { meetingUrl: "javascript:alert(1)" }))).status).toBe(400);
    // A line break would start a new property in the candidate's calendar file.
    const injected = { meetingUrl: "https://meet.example.com/x\r\nATTENDEE:mailto:someone@example.com" };
    expect((await emp.client.req("POST", url, inviteBody(later(24 * 60), injected))).status).toBe(400);
    expect((await emp.client.req("POST", url, inviteBody(new Date(Date.now() + 2 * HOUR)))).status).toBe(201);
  });

  it("keeps one invitation waiting at a time; cancelling allows another time", async () => {
    const emp = await employer();
    const cand = await delivered(emp);
    const first = await invite(emp, cand.submissionId);
    const again = await emp.client.req("POST", `${emp.base}/submissions/${cand.submissionId}/invites`, inviteBody(later(5 * 24 * 60)));
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe("invite_exists");
    const cancelled = await emp.client.req("POST", `${emp.base}/submissions/${cand.submissionId}/invites/${first.id}/cancel`);
    expect(cancelled.body.invite.status).toBe("cancelled");
    await invite(emp, cand.submissionId, new Date(Date.now() + 5 * DAY));

    // The candidate was told about both invitations and the cancellation.
    const told = (await kinds(cand.user.id)).map((n) => n.kind);
    expect(told.filter((k) => k === "interview_invite")).toHaveLength(2);
    expect(told).toContain("interview_invite_cancelled");

    // The inbox and the applicant show the invitation.
    const list = await emp.client.req("GET", `${emp.base}/submissions`);
    expect(list.body.items[0].hasInvite).toBe(true);
    const detail = await emp.client.req("GET", `${emp.base}/submissions/${cand.submissionId}`);
    expect(detail.body.submission.invites.map((i: { status: string }) => i.status)).toEqual(["proposed", "cancelled"]);
  });

  it("refuses an invitation for a final outcome and closes a waiting one when the outcome becomes final", async () => {
    const emp = await employer();
    const a = await delivered(emp, "Aziza");
    const b = await delivered(emp, "Bobur");
    const waiting = await invite(emp, a.submissionId);
    const rejected = await emp.client.req("POST", `${emp.base}/submissions/${a.submissionId}/stage`, {
      stage: "rejected",
      rejectionReason: "position_filled",
    });
    expect(rejected.status).toBe(200);
    expect((await db.query.interviewInvites.findFirst({ where: eq(interviewInvites.id, waiting.id) }))!.status).toBe("cancelled");
    const late = await a.client.req("POST", `/api/v1/applications/${a.applicationId}/invites/${waiting.id}/accept`);
    expect(late.status).toBe(409);
    expect(late.body.error.code).toBe("invite_not_open");
    const refused = await emp.client.req("POST", `${emp.base}/submissions/${a.submissionId}/invites`, inviteBody(later(3 * 24 * 60)));
    expect(refused.status).toBe(409);

    // Withdrawal does the same.
    const other = await invite(emp, b.submissionId);
    expect((await b.client.req("POST", `/api/v1/applications/${b.applicationId}/status`, { status: "withdrawn" })).status).toBe(200);
    expect((await db.query.interviewInvites.findFirst({ where: eq(interviewInvites.id, other.id) }))!.status).toBe("cancelled");
  });

  it("is 404 for another company, and another candidate cannot answer", async () => {
    const emp = await employer();
    const intruder = await employer("Boshqa Firma");
    const cand = await delivered(emp);
    const stranger = await delivered(intruder, "Stranger");
    const inv = await invite(emp, cand.submissionId);
    const foreign = `${intruder.base}/submissions/${cand.submissionId}/invites`;
    expect((await intruder.client.req("POST", foreign, inviteBody(later(3 * 24 * 60)))).status).toBe(404);
    expect((await intruder.client.req("POST", `${foreign}/${inv.id}/cancel`)).status).toBe(404);
    // Through the other company's own applicant: the invitation is not theirs.
    expect(
      (await intruder.client.req("POST", `${intruder.base}/submissions/${stranger.submissionId}/invites/${inv.id}/cancel`)).status,
    ).toBe(404);
    for (const path of [
      `/api/v1/applications/${cand.applicationId}/invites/${inv.id}/accept`,
      `/api/v1/applications/${stranger.applicationId}/invites/${inv.id}/accept`,
    ]) {
      expect((await stranger.client.req("POST", path)).status).toBe(404);
    }
    expect(
      (await stranger.client.req("POST", `/api/v1/applications/${cand.applicationId}/invites/${inv.id}/decline`, { reason: "time" }))
        .status,
    ).toBe(404);
    expect((await stranger.client.req("GET", "/api/v1/applications/invites")).body.items).toEqual([]);
    expect((await db.query.interviewInvites.findFirst({ where: eq(interviewInvites.id, inv.id) }))!.status).toBe("proposed");
  });
});

describe("candidate: answering", () => {
  it("accepting creates exactly one interview, even when called twice, and works like a hand-entered one", async () => {
    const emp = await employer();
    const cand = await delivered(emp);
    const inv = await invite(emp, cand.submissionId);

    const open = await cand.client.req("GET", "/api/v1/applications/invites");
    expect(open.body.items).toHaveLength(1);
    expect(open.body.items[0]).toMatchObject({ id: inv.id, company: "Oila Market", title: "Buxgalter", status: "proposed" });
    const before = await cand.client.req("GET", `/api/v1/applications/${cand.applicationId}`);
    expect(before.body.application.invite).toMatchObject({ id: inv.id, status: "proposed", format: "online", interviewId: null });

    const path = `/api/v1/applications/${cand.applicationId}/invites/${inv.id}/accept`;
    const [one, two] = await Promise.all([cand.client.req("POST", path), cand.client.req("POST", path)]);
    expect(one.status).toBe(200);
    expect(two.status).toBe(200);
    const third = await cand.client.req("POST", path);
    expect(third.body.invite.status).toBe("accepted");
    expect(new Set([one.body.invite.interviewId, two.body.invite.interviewId, third.body.invite.interviewId]).size).toBe(1);
    const rows = await db.select().from(interviews).where(eq(interviews.userId, cand.user.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      applicationId: cand.applicationId,
      vacancyId: emp.vacancyId,
      title: "Buxgalter",
      company: "Oila Market",
      contactName: "Oila Market",
      durationMinutes: 45,
      format: "online",
      meetingUrl: "https://meet.example.com/abc-defg-hij",
      notes: "Bring your diploma, please.",
      status: "scheduled",
    });

    // The employer's stage and the candidate's status both moved to interview.
    expect((await db.query.submissions.findFirst({ where: eq(submissions.id, cand.submissionId) }))!.stage).toBe("interview");
    expect((await db.query.applications.findFirst({ where: eq(applications.id, cand.applicationId) }))!.status).toBe("interview");
    // The candidate is not told about their own acceptance; every member is told once.
    expect((await kinds(cand.user.id)).filter((n) => n.kind === "employer_update")).toHaveLength(0);
    const answered = (await kinds(emp.user.id)).filter((n) => n.kind === "employer_invite_answered");
    expect(answered).toHaveLength(1);
    expect(answered[0]!.data).toMatchObject({ answer: "accepted", submissionId: cand.submissionId });

    // Interviews screen, calendar file and brief, as for any interview.
    const id = rows[0]!.id;
    const list = await cand.client.req("GET", "/api/v1/interviews");
    expect(list.body.items.map((i: { id: string }) => i.id)).toEqual([id]);
    const ics = await cand.client.req("GET", `/api/v1/interviews/${id}/calendar.ics`);
    expect(ics.status).toBe(200);
    expect(ics.body).toContain("SUMMARY:Buxgalter — Oila Market");
    expect(ics.body).toContain("URL:https://meet.example.com/abc-defg-hij");
    const prep = await cand.client.req("POST", `/api/v1/interviews/${id}/prep`);
    expect(prep.status).toBe(200);
    expect(prep.body.interview.prep.generatedBy).toBe("template");
    expect(prep.body.interview.prep.brief.role.length).toBeGreaterThan(0);

    // Reminders the day before and shortly before fire for it.
    const startsAt = rows[0]!.startsAt.getTime();
    expect(await sendInterviewReminders(new Date(startsAt - 23 * HOUR))).toBe(1);
    expect(await sendInterviewReminders(new Date(startsAt - HOUR))).toBe(1);
    expect(await sendInterviewReminders(new Date(startsAt - HOUR))).toBe(0);
    expect((await kinds(cand.user.id)).filter((n) => n.kind === "interview_reminder")).toHaveLength(2);

    // The overview shows the next interview, and the detail says it was accepted.
    const overview = await emp.client.req("GET", `${emp.base}/overview`);
    expect(overview.body.nextInterview).toEqual({ submissionId: cand.submissionId, startsAt: inv.startsAt, fullName: "Dilnoza Karimova" });
    const detail = await emp.client.req("GET", `${emp.base}/submissions/${cand.submissionId}`);
    expect(detail.body.submission.invites[0].status).toBe("accepted");
    expect(detail.body.submission.history.at(-1)).toMatchObject({ to: "interview", by: null });
    // Neither side sees the other's ids: no interview id for the employer, no member id for the candidate.
    expect(JSON.stringify(detail.body)).not.toContain(id);
    expect(Object.keys(detail.body.submission.invites[0]).sort()).toEqual(
      [
        "createdAt",
        "declineReason",
        "durationMinutes",
        "format",
        "id",
        "location",
        "meetingUrl",
        "note",
        "respondedAt",
        "startsAt",
        "status",
        // H7
        "interviewerIds",
        "kind",
        "slots",
        "chosenSlot",
        "outcome",
        "outcomeAt",
      ].sort(),
    );
    const mine = await cand.client.req("GET", `/api/v1/applications/${cand.applicationId}`);
    expect(JSON.stringify(mine.body.application.invite)).not.toContain(emp.user.id);
  });

  it("declining keeps the stage and tells the employer the reason", async () => {
    const emp = await employer();
    const cand = await delivered(emp);
    await emp.client.req("POST", `${emp.base}/submissions/${cand.submissionId}/stage`, { stage: "shortlisted" });
    const inv = await invite(emp, cand.submissionId);
    const r = await cand.client.req("POST", `/api/v1/applications/${cand.applicationId}/invites/${inv.id}/decline`, { reason: "time" });
    expect(r.status).toBe(200);
    expect(r.body.invite).toMatchObject({ status: "declined", declineReason: "time" });
    expect((await db.query.submissions.findFirst({ where: eq(submissions.id, cand.submissionId) }))!.stage).toBe("shortlisted");
    expect(await db.select().from(interviews).where(eq(interviews.userId, cand.user.id))).toHaveLength(0);
    const answered = (await kinds(emp.user.id)).filter((n) => n.kind === "employer_invite_answered");
    expect(answered[0]!.data).toMatchObject({ answer: "declined", reason: "time" });
    // A declined invitation cannot be accepted afterwards; a new time can be suggested.
    expect((await cand.client.req("POST", `/api/v1/applications/${cand.applicationId}/invites/${inv.id}/accept`)).status).toBe(409);
    await invite(emp, cand.submissionId, new Date(Date.now() + 4 * DAY));
  });

  it("cancelling after acceptance cancels the interview and tells the candidate", async () => {
    const emp = await employer();
    const cand = await delivered(emp);
    const inv = await invite(emp, cand.submissionId);
    const accepted = await cand.client.req("POST", `/api/v1/applications/${cand.applicationId}/invites/${inv.id}/accept`);
    const interviewId = accepted.body.invite.interviewId as string;
    const r = await emp.client.req("POST", `${emp.base}/submissions/${cand.submissionId}/invites/${inv.id}/cancel`);
    expect(r.body.invite.status).toBe("cancelled");
    expect((await db.query.interviews.findFirst({ where: eq(interviews.id, interviewId) }))!.status).toBe("cancelled");
    expect((await cand.client.req("GET", "/api/v1/interviews")).body.items).toEqual([]);
    const told = (await kinds(cand.user.id)).filter((n) => n.kind === "interview_invite_cancelled");
    expect(told[0]!.data).toMatchObject({ accepted: true, inviteId: inv.id });
    // No reminders for a cancelled interview, and no next interview on the overview.
    expect(await sendInterviewReminders(new Date(new Date(inv.startsAt).getTime() - HOUR))).toBe(0);
    expect((await emp.client.req("GET", `${emp.base}/overview`)).body.nextInterview).toBeNull();
    // Cancelling twice is refused.
    expect((await emp.client.req("POST", `${emp.base}/submissions/${cand.submissionId}/invites/${inv.id}/cancel`)).status).toBe(409);
  });

  it("expires invitations whose time passed, in the daily job and on answer", async () => {
    const emp = await employer();
    const a = await delivered(emp, "Aziza");
    const b = await delivered(emp, "Bobur");
    const first = await invite(emp, a.submissionId);
    const second = await invite(emp, b.submissionId);
    // Every offered time has passed (H7: an invitation expires when its last time passes).
    const past = new Date(Date.now() - HOUR);
    await db.update(interviewInvites).set({ startsAt: past, slots: [{ startsAt: past.toISOString(), durationMinutes: 45 }] });

    const late = await b.client.req("POST", `/api/v1/applications/${b.applicationId}/invites/${second.id}/accept`);
    expect(late.status).toBe(409);
    expect(late.body.error.code).toBe("invite_expired");
    expect((await db.query.interviewInvites.findFirst({ where: eq(interviewInvites.id, second.id) }))!.status).toBe("expired");

    const result = await runApplicantMaintenance();
    expect(result.invitesExpired).toBe(1);
    expect((await db.query.interviewInvites.findFirst({ where: eq(interviewInvites.id, first.id) }))!.status).toBe("expired");
    expect((await runApplicantMaintenance()).invitesExpired).toBe(0);
    expect((await a.client.req("GET", "/api/v1/applications/invites")).body.items).toEqual([]);
  });
});

describe("notifications", () => {
  it("renders every new kind in three languages, without the candidate's name for the employer", () => {
    expect(missingTranslations()).toEqual([]);
    const startsAt = "2026-12-01T09:00:00.000Z";
    for (const locale of ["uz", "ru", "en"] as const) {
      const invited = renderText(locale, {
        kind: "interview_invite",
        applicationId: randomUUID(),
        inviteId: randomUUID(),
        startsAt,
        format: "online",
        vacancyId: randomUUID(),
        title: "Buxgalter",
        company: "Oila Market",
      });
      expect(invited!.text).toContain("Buxgalter — Oila Market");
      expect(invited!.text).toContain("01.12.2026");
      expect(invited!.text).toContain("14:00");
      expect(invited!.keyboard).toBeTruthy();
      const cancelled = renderText(locale, {
        kind: "interview_invite_cancelled",
        applicationId: randomUUID(),
        inviteId: randomUUID(),
        startsAt,
        accepted: true,
        vacancyId: randomUUID(),
        title: "Buxgalter",
        company: "Oila Market",
      });
      expect(cancelled!.text).toContain("01.12.2026");
      for (const answer of ["accepted", "declined"] as const) {
        const r = renderText(locale, {
          kind: "employer_invite_answered",
          companyId: randomUUID(),
          submissionId: randomUUID(),
          inviteId: randomUUID(),
          answer,
          reason: answer === "declined" ? "not_interested" : null,
          startsAt,
          title: "Buxgalter",
        });
        expect(r!.text).toContain("Buxgalter");
        expect(r!.text).not.toMatch(/\{\w+\}/);
      }
    }
  });

  it("keeps the employer's answer in the hiring inbox and the invitation in the job-search inbox", async () => {
    const emp = await employer();
    const cand = await delivered(emp);
    const inv = await invite(emp, cand.submissionId);
    await cand.client.req("POST", `/api/v1/applications/${cand.applicationId}/invites/${inv.id}/decline`, { reason: "not_interested" });
    const employerInbox = await emp.client.req("GET", "/api/v1/notifications?audience=employer");
    expect(employerInbox.body.items.map((n: { kind: string }) => n.kind)).toContain("employer_invite_answered");
    const candidateInbox = await cand.client.req("GET", "/api/v1/notifications?audience=candidate");
    expect(candidateInbox.body.items.map((n: { kind: string }) => n.kind)).toContain("interview_invite");
    expect(JSON.stringify(employerInbox.body)).not.toContain("Dilnoza");
  });
});
