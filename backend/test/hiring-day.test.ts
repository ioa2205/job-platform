/**
 * HIRING_PLAN.md H8 — the hiring day: what needs the member now (`GET …/today`, the line's rules and the card order),
 * an empty company, team activity, and the weekly report (its week, numbers that match the vacancy page, made and
 * told once, read back, purged). No request leaves the process; nothing here calls a model.
 */
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setAiProvider } from "../src/ai/index.js";
import { config } from "../src/config.js";
import { db, sqlClient } from "../src/db/client.js";
import {
  applicantReviews,
  companies,
  companyMembers,
  employerReports,
  interviewInvites,
  matches,
  notifications,
  postings,
  submissions,
  users,
  vacancyViews,
} from "../src/db/schema.js";
import type { App } from "../src/http/server.js";
import { stopQueue } from "../src/jobs/queue.js";
import { sendApplication } from "../src/modules/applications/sending.js";
import { prepareApplication } from "../src/modules/applications/service.js";
import { startOfLocalDay } from "../src/modules/assistant/service.js";
import { localDay } from "../src/modules/employers/activity.js";
import { resetCompanyQuotas } from "../src/modules/employers/company-rate.js";
import {
  buildReport,
  localMonday,
  purgeReports,
  REPORTS_KEEP_DAYS,
  reportWeek,
  sendWeeklyReports,
  totals,
  weekWindows,
} from "../src/modules/employers/reports.js";
import { cardOrder, todayLine, type Signals } from "../src/modules/employers/today.js";
import { matchVacancy } from "../src/modules/matching/service.js";
import { renderText } from "../src/modules/notifications/telegram-channel.js";
import { Client, newApp, resetDb } from "./helpers.js";

let app: App;
const saved = { web: config.WEB_APP_URL, ai: config.EMPLOYER_AI, tz: config.TIMEZONE };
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
const PASSWORD = "Hiring-day-test-42!";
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

async function account(name: string | null = null) {
  const client = new Client(app);
  const email = `${randomUUID()}@example.com`;
  const res = await client.req("POST", "/api/v1/auth/register", { email, password: PASSWORD, locale: "en" });
  expect(res.status).toBe(201);
  const [user] = await db.update(users).set({ displayName: name }).where(eq(users.email, email)).returning();
  return { client, user: user!, email };
}

async function company(name = "Oila Market") {
  const owner = await account("Owner Person");
  const r = await owner.client.req("POST", `${E}/companies`, { name, kind: "company", city: "toshkent" });
  expect(r.status).toBe(201);
  const companyId = r.body.company.id as string;
  await db.update(companies).set({ verification: "verified", verifiedAt: new Date() }).where(eq(companies.id, companyId));
  return { ...owner, companyId, base: `${E}/companies/${companyId}` };
}

async function employer(name = "Oila Market") {
  const c = await company(name);
  const d = await c.client.req("POST", `${c.base}/postings`, { content: CONTENT });
  expect(d.status).toBe(201);
  const p = await c.client.req("POST", `${c.base}/postings/${d.body.posting.id}/publish`);
  expect(p.body.outcome).toBe("published");
  return { ...c, postingId: d.body.posting.id as string, vacancyId: p.body.posting.vacancyId as string };
}
type Employer = Awaited<ReturnType<typeof employer>>;

async function recruiter(emp: { companyId: string }) {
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

async function agreedInterview(emp: Employer, cand: Candidate, at: Date) {
  const inv = await emp.client.req("POST", `${emp.base}/submissions/${cand.submissionId}/invites`, {
    slots: [{ startsAt: new Date(Date.now() + 2 * DAY).toISOString(), durationMinutes: 45 }],
    format: "online",
    meetingUrl: "https://meet.example.com/abc-defg-hij",
  });
  expect(inv.status, JSON.stringify(inv.body)).toBe(201);
  const id = inv.body.invite.id as string;
  expect((await cand.client.req("POST", `/api/v1/applications/${cand.applicationId}/invites/${id}/accept`, {})).status).toBe(200);
  await db
    .update(interviewInvites)
    .set({ startsAt: at, slots: [{ startsAt: at.toISOString(), durationMinutes: 45 }] })
    .where(eq(interviewInvites.id, id));
  return id;
}

const showsAll = (submissionId: string) =>
  db
    .insert(applicantReviews)
    .values({
      submissionId,
      requirementsHash: "test",
      status: "ready",
      band: "all",
      counts: { mustTotal: 2, mustMet: 2, mustPartly: 0, niceTotal: 0, niceMet: 0 },
    })
    .onConflictDoUpdate({
      target: applicantReviews.submissionId,
      set: { band: "all", status: "ready", counts: { mustTotal: 2, mustMet: 2, mustPartly: 0, niceTotal: 0, niceMet: 0 } },
    });

const none: Signals = {
  best: 0,
  newApplicants: 0,
  waiting: 0,
  interviewsToday: 0,
  interviewsTomorrow: 0,
  feedback: 0,
  offersAnswered: 0,
  offersWaiting: 0,
  closing: 0,
  drafts: 0,
};

describe("the line and the cards", () => {
  it("takes the first rule that applies, and the first card is always the line's", () => {
    const everything: Signals = {
      best: 1,
      newApplicants: 3,
      waiting: 1,
      interviewsToday: 1,
      interviewsTomorrow: 1,
      feedback: 1,
      offersAnswered: 1,
      offersWaiting: 1,
      closing: 1,
      drafts: 1,
    };
    const expected: Array<[keyof Signals, string, string]> = [
      ["best", "best_waiting", "review_new"],
      ["interviewsToday", "interviews_today", "interviews"],
      ["offersAnswered", "offers_answered", "offers"],
      ["newApplicants", "new_applicants", "review_new"],
      ["closing", "closing_soon", "closing"],
      ["drafts", "drafts", "drafts"],
      ["feedback", "feedback", "feedback"],
    ];
    // Remove the rules one by one from the top: each time the next one leads, and its card comes first.
    const s = { ...everything };
    for (const [key, code, card] of expected) {
      expect(todayLine(s).code).toBe(code);
      expect(cardOrder(s)[0]).toBe(card);
      s[key] = 0;
      if (key === "newApplicants") s.waiting = 0;
    }
    expect(todayLine(s)).toEqual({ code: "all_clear", count: 0 });
    // Only things that need no action now are left: they are shown, the line is still "all clear".
    expect(cardOrder(s)).toEqual(["interviews", "offers"]);
    expect(cardOrder(none)).toEqual([]);
    expect(todayLine({ ...none, newApplicants: 4, waiting: 2 })).toEqual({ code: "new_applicants", count: 4 });
    expect(cardOrder({ ...none, newApplicants: 4, waiting: 2, closing: 1, feedback: 1 })).toEqual([
      "review_new",
      "waiting",
      "closing",
      "feedback",
    ]);
    expect(cardOrder({ ...none, interviewsToday: 1, newApplicants: 1, best: 1 })).toEqual(["review_new", "interviews"]);
  });
});

describe("GET …/today", () => {
  it("an empty company: all clear, setup steps first, no team, zero weeks", async () => {
    const c = await company();
    const r = await c.client.req("GET", `${c.base}/today`);
    expect(r.status).toBe(200);
    expect(r.headers["cache-control"]).toBe("private, no-store");
    expect(r.body).toMatchObject({
      line: { code: "all_clear", count: 0 },
      cards: [],
      newApplicants: { count: 0, best: 0, first: [], reviewPostingId: null },
      waiting: { count: 0, oldest: null },
      interviews: [],
      nextInterview: null,
      feedback: { count: 0, items: [] },
      offers: { waiting: 0, answered: [], answeredCount: 0 },
      closingSoon: [],
      drafts: { count: 0, items: [] },
      setup: { verification: "verified", verificationAsked: false, firstVacancy: true },
      vacancies: [],
      team: null,
    });
    expect(r.body.week.current).toEqual({ opened: 0, applied: 0, answered: 0, interviews: 0, offers: 0, hires: 0 });
    // Another company's member gets 404.
    const other = await company("Other");
    expect((await other.client.req("GET", `${c.base}/today`)).status).toBe(404);
    // With the side off it is not there at all.
    config.EMPLOYER_SIDE = "off";
    expect((await c.client.req("GET", `${c.base}/today`)).status).toBe(404);
  });

  it("follows the rules as the day changes: new, interviews today, people who show everything", async () => {
    const emp = await employer();
    const first = await delivered(emp, "Dilnoza Karimova");
    let r = await emp.client.req("GET", `${emp.base}/today`);
    expect(r.body.line).toEqual({ code: "new_applicants", count: 1 });
    expect(r.body.cards[0]).toBe("review_new");
    expect(r.body.newApplicants).toMatchObject({ count: 1, reviewPostingId: emp.postingId });
    expect(r.body.newApplicants.first[0]).toMatchObject({ id: first.submissionId, fullName: "Dilnoza Karimova", title: "Buxgalter" });
    expect(r.body.setup.firstVacancy).toBe(false);
    expect(r.body.vacancies).toEqual([
      { postingId: emp.postingId, title: "Buxgalter", applicants: 1, new: 1, waiting: 0, daysLeft: expect.any(Number) },
    ]);
    expect(r.body.week.current.applied).toBe(1);

    // An agreed interview today (with another applicant) leads now.
    const second = await delivered(emp, "Aziz Rahimov");
    // Started 10 minutes ago (or at midnight, just after it): still today, and not over.
    const started = new Date(Math.max(startOfLocalDay(new Date()).getTime(), Date.now() - 10 * 60_000));
    await agreedInterview(emp, second, started);
    r = await emp.client.req("GET", `${emp.base}/today`);
    expect(r.body.line).toEqual({ code: "interviews_today", count: 1 });
    expect(r.body.cards[0]).toBe("interviews");
    expect(r.body.interviews[0]).toMatchObject({
      submissionId: second.submissionId,
      fullName: "Aziz Rahimov",
      day: "today",
      format: "online",
      meetingUrl: "https://meet.example.com/abc-defg-hij",
    });
    expect(r.body.nextInterview).toMatchObject({ submissionId: second.submissionId, fullName: "Aziz Rahimov" });

    // Someone who shows every must-have and is waiting comes before everything.
    await showsAll(first.submissionId);
    r = await emp.client.req("GET", `${emp.base}/today`);
    expect(r.body.line).toEqual({ code: "best_waiting", count: 1 });
    expect(r.body.cards.slice(0, 2)).toEqual(["review_new", "interviews"]);

    // Waiting more than 3 days: the oldest is named, in whole days.
    await db
      .update(submissions)
      .set({ deliveredAt: new Date(Date.now() - 5 * DAY) })
      .where(eq(submissions.id, first.submissionId));
    r = await emp.client.req("GET", `${emp.base}/today`);
    expect(r.body.waiting).toEqual({
      count: 1,
      oldest: { submissionId: first.submissionId, fullName: "Dilnoza Karimova", title: "Buxgalter", source: "platform", days: 5 },
    });
    expect(r.body.newApplicants.first[0].id).toBe(first.submissionId);
  });

  it("offers answered, interviews without feedback, closing soon and old drafts", async () => {
    const emp = await employer();
    const cand = await delivered(emp);
    // An interview two hours ago with no feedback.
    const inviteId = await agreedInterview(emp, cand, new Date(Date.now() - 2 * HOUR));
    let r = await emp.client.req("GET", `${emp.base}/today`);
    expect(r.body.feedback).toMatchObject({ count: 1, items: [{ inviteId, submissionId: cand.submissionId }] });
    const fb = await emp.client.req("PUT", `${emp.base}/submissions/${cand.submissionId}/invites/${inviteId}/feedback`, {
      ratings: {},
      overall: "yes",
    });
    expect(fb.status).toBe(200);
    r = await emp.client.req("GET", `${emp.base}/today`);
    expect(r.body.feedback.count).toBe(0);

    // An offer waiting, then accepted: the line asks the team to act on it.
    const sent = await emp.client.req("POST", `${emp.base}/submissions/${cand.submissionId}/offers`, {
      amount: 8_500_000,
      currency: "UZS",
      period: "month",
      gross: false,
      startDate: day(14),
      answerBy: day(5),
    });
    expect(sent.status, JSON.stringify(sent.body)).toBe(201);
    r = await emp.client.req("GET", `${emp.base}/today`);
    expect(r.body.offers).toMatchObject({ waiting: 1, answeredCount: 0 });
    expect(r.body.line.code).toBe("all_clear");
    expect(r.body.cards).toEqual(["offers"]);
    const answered = await cand.client.req("POST", `/api/v1/applications/${cand.applicationId}/offers/${sent.body.offer.id}/answer`, {
      answer: "accept",
    });
    expect(answered.status).toBe(200);
    r = await emp.client.req("GET", `${emp.base}/today`);
    expect(r.body.line).toEqual({ code: "offers_answered", count: 1 });
    expect(r.body.offers.answered[0]).toMatchObject({ submissionId: cand.submissionId, status: "accepted", fullName: "Dilnoza Karimova" });
    // Marking them hired takes it off the list.
    expect((await emp.client.req("POST", `${emp.base}/submissions/${cand.submissionId}/stage`, { stage: "hired" })).status).toBe(200);
    r = await emp.client.req("GET", `${emp.base}/today`);
    expect(r.body.offers.answeredCount).toBe(0);

    // Closing within 3 days, and a draft nobody touched for 2 days.
    await db
      .update(postings)
      .set({ expiresAt: new Date(Date.now() + 2 * DAY) })
      .where(eq(postings.id, emp.postingId));
    const draft = await emp.client.req("POST", `${emp.base}/postings`, { content: { title: "Kassir" } });
    await db
      .update(postings)
      .set({ updatedAt: new Date(Date.now() - 3 * DAY) })
      .where(eq(postings.id, draft.body.posting.id));
    await emp.client.req("POST", `${emp.base}/postings`, { content: { title: "Fresh draft" } });
    r = await emp.client.req("GET", `${emp.base}/today`);
    expect(r.body.line.code).toBe("closing_soon");
    expect(r.body.closingSoon).toEqual([{ postingId: emp.postingId, title: "Buxgalter", expiresAt: expect.any(String), waiting: 0 }]);
    expect(r.body.drafts).toMatchObject({ count: 1, items: [{ postingId: draft.body.posting.id, title: "Kassir" }] });
    expect(r.body.cards).toEqual(["closing", "drafts"]);
  });

  it("team activity: owners and recruiters, once there are two members, counted per member", async () => {
    const emp = await employer();
    const a = await delivered(emp, "Aziz Rahimov");
    const b = await delivered(emp, "Bobur Aliyev");
    expect((await emp.client.req("GET", `${emp.base}/today`)).body.team).toBeNull();
    const mate = await recruiter(emp);
    await emp.client.req("POST", `${emp.base}/submissions/${a.submissionId}/stage`, { stage: "shortlisted" });
    await mate.client.req("POST", `${emp.base}/submissions/${b.submissionId}/stage`, {
      stage: "rejected",
      rejectionReason: "other_candidate",
    });
    const r = await mate.client.req("GET", `${emp.base}/today`);
    expect(r.body.team).toEqual([
      { userId: emp.user.id, name: "Owner Person", role: "owner", shortlisted: 1, rejected: 0, invited: 0, offered: 0 },
      { userId: mate.user.id, name: "Recruiter Person", role: "recruiter", shortlisted: 0, rejected: 1, invited: 0, offered: 0 },
    ]);
    // Never a candidate's account id.
    expect(JSON.stringify(r.body)).not.toContain(a.user.id);
  });
});

describe("the weekly report", () => {
  it("covers the Monday-to-Sunday week before the latest Monday 10:00, and is due for 48 hours", () => {
    config.TIMEZONE = "Asia/Tashkent";
    try {
      // Monday 23 November 2026, 10:30 in Tashkent (05:30 UTC).
      const at = new Date("2026-11-23T05:30:00Z");
      const w = reportWeek(at);
      expect(w.week).toBe("2026-11-16");
      expect(w.current).toEqual({ from: new Date("2026-11-15T19:00:00Z"), to: new Date("2026-11-22T19:00:00Z") });
      expect(w.previous).toEqual({ from: new Date("2026-11-08T19:00:00Z"), to: new Date("2026-11-15T19:00:00Z") });
      expect(w.due).toBe(true);
      // 09:00 on that Monday: still the week before, and no longer due.
      const early = reportWeek(new Date("2026-11-23T04:00:00Z"));
      expect(early.week).toBe("2026-11-09");
      expect(early.due).toBe(false);
      expect(reportWeek(new Date("2026-11-25T04:00:00Z")).due).toBe(true);
      expect(reportWeek(new Date("2026-11-25T06:00:00Z")).due).toBe(false);
      expect(weekWindows("2026-11-16").current).toEqual(w.current);
      expect(localMonday(new Date("2026-11-22T18:59:00Z")).toISOString()).toBe("2026-11-15T19:00:00.000Z");
    } finally {
      config.TIMEZONE = saved.tz;
    }
  });

  it("its numbers match the vacancy page", async () => {
    const emp = await employer();
    const a = await delivered(emp, "Aziz Rahimov");
    const b = await delivered(emp, "Bobur Aliyev");
    await delivered(emp, "Komil Nazarov");
    await db
      .insert(vacancyViews)
      .values([{ vacancyId: emp.vacancyId, userId: a.user.id }])
      .onConflictDoNothing();
    await emp.client.req("POST", `${emp.base}/submissions/${a.submissionId}/stage`, { stage: "contacted" });
    await emp.client.req("POST", `${emp.base}/submissions/${b.submissionId}/stage`, { stage: "hired" });

    const week = localDay(localMonday(new Date()));
    const report = await buildReport(emp.companyId, week);
    const row = report.vacancies.find((v) => v.postingId === emp.postingId)!;
    const page = await emp.client.req("GET", `${emp.base}/postings/${emp.postingId}`);
    expect(page.status).toBe(200);
    const counts = page.body.counts;
    expect(row.current.applied).toBe(counts.applicants);
    expect(row.current.opened).toBe(counts.openedBy);
    expect(row.current.suggestedTo).toBe(counts.suggestedTo);
    expect(row.current.hires).toBe(counts.byStage.hired);
    expect(row.current.answered).toBe(2);
    expect(row.current.medianAnswerDays).toBeNull();
    expect(row.previous).toMatchObject({ applied: 0, opened: 0, answered: 0, hires: 0 });
    expect(totals(report.vacancies.map((v) => v.current)).applied).toBe(3);
    // Too few applicants for an answer rate (from 10, D12); numbers only, no names anywhere.
    expect(report.company.answerRate).toBeNull();
    expect(JSON.stringify(report)).not.toContain("Aziz");
  });

  it("is made and told once, to owners and recruiters, and read back by week", async () => {
    const emp = await employer();
    const mate = await recruiter(emp);
    await delivered(emp, "Aziz Rahimov");
    // The report made next Monday at 10:05 covers this week.
    const monday = localMonday(new Date(localMonday(new Date()).getTime() + 8 * DAY));
    const at = new Date(monday.getTime() + 10 * HOUR + 5 * 60_000);
    const week = localDay(localMonday(new Date()));
    expect(await sendWeeklyReports(at)).toBe(1);
    expect(await sendWeeklyReports(at)).toBe(0);
    expect(await sendWeeklyReports(new Date(at.getTime() + HOUR))).toBe(0);
    const told = await db.select().from(notifications).where(eq(notifications.kind, "employer_weekly_report"));
    expect(told.map((n) => n.userId).sort()).toEqual([emp.user.id, mate.user.id].sort());
    const data = told[0]!.data as Record<string, unknown>;
    expect(data).toMatchObject({ week, applied: 1, answered: 0, hires: 0, answerRate: null, companyName: "Oila Market" });
    const text = renderText("en", { kind: "employer_weekly_report", ...data } as never)!;
    expect(text.text).toContain("Applied: 1");
    expect(text.text).not.toContain("Aziz");

    const list = await emp.client.req("GET", `${emp.base}/reports`);
    expect(list.body.items).toEqual([{ week, createdAt: expect.any(String) }]);
    const latest = await mate.client.req("GET", `${emp.base}/reports/latest`);
    expect(latest.status).toBe(200);
    expect(latest.body.week).toBe(week);
    expect(latest.body.vacancies[0]).toMatchObject({ postingId: emp.postingId, title: "Buxgalter", current: { applied: 1 } });
    expect(latest.body.totals.current.applied).toBe(1);
    expect(latest.body.suggestions.length).toBeLessThanOrEqual(3);
    expect((await emp.client.req("GET", `${emp.base}/reports/${week}`)).body.week).toBe(week);
    expect((await emp.client.req("GET", `${emp.base}/reports/2020-01-06`)).body.error.code).toBe("no_report");
    const other = await company("Other");
    expect((await other.client.req("GET", `${emp.base}/reports/latest`)).status).toBe(404);
    expect((await other.client.req("GET", `${other.base}/reports/latest`)).body.error.code).toBe("no_report");
  });

  it("skips companies with nothing live, suspended ones, a missed run after 48 hours, and the side switched off", async () => {
    const emp = await employer();
    const monday = localMonday(new Date(localMonday(new Date()).getTime() + 8 * DAY));
    const at = new Date(monday.getTime() + 10 * HOUR + 60_000);
    expect(await sendWeeklyReports(new Date(at.getTime() + 49 * HOUR))).toBe(0);
    config.EMPLOYER_SIDE = "off";
    expect(await sendWeeklyReports(at)).toBe(0);
    config.EMPLOYER_SIDE = "on";
    await db.update(companies).set({ suspendedAt: new Date() }).where(eq(companies.id, emp.companyId));
    expect(await sendWeeklyReports(at)).toBe(0);
    await db.update(companies).set({ suspendedAt: null }).where(eq(companies.id, emp.companyId));
    // Closed more than 7 days before the run: nothing to report.
    await db
      .update(postings)
      .set({ status: "closed", closedAt: new Date(at.getTime() - 8 * DAY) })
      .where(eq(postings.id, emp.postingId));
    expect(await sendWeeklyReports(at)).toBe(0);
    expect(await db.select().from(employerReports)).toEqual([]);
  });

  it("suggests: no applicants on a live vacancy, and slow answers", async () => {
    const emp = await employer();
    const week = localDay(localMonday(new Date()));
    let report = await buildReport(emp.companyId, week);
    expect(report.suggestions).toContainEqual({ code: "no_applicants", postingId: emp.postingId, days: null });
    const cand = await delivered(emp);
    await db
      .update(submissions)
      .set({ deliveredAt: new Date(Date.now() - 20 * DAY) })
      .where(eq(submissions.id, cand.submissionId));
    report = await buildReport(emp.companyId, week);
    expect(report.suggestions.map((s) => s.code)).toContain("slow_answers");
  });

  it("is removed after 400 days", async () => {
    const emp = await employer();
    const old = localDay(new Date(Date.now() - (REPORTS_KEEP_DAYS + 7) * DAY));
    const recent = localDay(new Date(Date.now() - 7 * DAY));
    const data = await buildReport(emp.companyId, localDay(localMonday(new Date())));
    await db.insert(employerReports).values([
      { companyId: emp.companyId, week: old, data },
      { companyId: emp.companyId, week: recent, data },
    ]);
    expect(await purgeReports()).toBe(1);
    expect((await db.select().from(employerReports)).map((r) => r.week)).toEqual([recent]);
  });
});
