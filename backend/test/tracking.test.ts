import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setAiProvider } from "../src/ai/index.js";
import { db, sqlClient } from "../src/db/client.js";
import { applications, interviews, matches, vacancies } from "../src/db/schema.js";
import type { App } from "../src/http/server.js";
import { stopQueue } from "../src/jobs/queue.js";
import { canonicalSkill, findSkills } from "../src/lib/skills.js";
import { prepareApplication } from "../src/modules/applications/service.js";
import { ruleFeedback } from "../src/modules/interviews/prep.js";
import { interviewIcs, sendInterviewReminders } from "../src/modules/interviews/service.js";
import { runFollowUps } from "../src/modules/tracking/follow-ups.js";
import { candidateWithMatch } from "./fixtures.js";
import { newApp, resetDb } from "./helpers.js";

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

const DAY = 86_400_000;

/** A candidate with one application they sent themselves `daysAgo` days ago. */
async function sentApplication(daysAgo: number) {
  const setup = await candidateWithMatch(app);
  const created = await setup.c.req("POST", `/api/v1/matches/${setup.matchId}/applications`, {});
  const id = created.body.application.id as string;
  await prepareApplication(id);
  expect((await setup.c.req("POST", `/api/v1/applications/${id}/sent`)).status).toBe(200);
  await db
    .update(applications)
    .set({ submittedAt: new Date(Date.now() - daysAgo * DAY) })
    .where(eq(applications.id, id));
  return { ...setup, id };
}

describe("follow-ups", () => {
  it("asks about silence after a week, once, and drafts a polite follow-up", async () => {
    const { c, id } = await sentApplication(8);
    expect(await runFollowUps()).toEqual({ asked: 1, closed: 0 });
    expect(await runFollowUps()).toEqual({ asked: 0, closed: 0 });
    const inbox = (await c.req("GET", "/api/v1/notifications")).body.items;
    expect(inbox[0]).toMatchObject({ kind: "follow_up_due", data: { applicationId: id, days: 8, title: "Buxgalter" } });

    const view = (await c.req("GET", `/api/v1/applications/${id}/follow-up`)).body;
    expect(view.due).toBe(true);
    expect(view.canSendFromMailbox).toBe(false);
    expect(view.draft.body).toContain("“Buxgalter” lavozimiga ariza yuborgan edim");
    expect(view.draft.body).toContain("Dilnoza Karimova");

    expect((await c.req("POST", `/api/v1/applications/${id}/follow-up/send`)).body.error.code).toBe("send_yourself");
    await c.req("PUT", `/api/v1/applications/${id}/follow-up`, { subject: null, body: "Salom! Arizam bo‘yicha yangilik bormi?" });
    const sent = (await c.req("POST", `/api/v1/applications/${id}/follow-up/sent`)).body;
    expect(sent.draft.body).toBe("Salom! Arizam bo‘yicha yangilik bormi?");
    expect(sent.sentAt).not.toBeNull();

    expect((await c.req("POST", `/api/v1/applications/${id}/check-in`, { answer: "interview" })).body.result).toBe("updated");
    expect((await c.req("GET", `/api/v1/applications/${id}`)).body.application.status).toBe("interview");
  });

  it("closes applications silent for three weeks as no response", async () => {
    const { c, id } = await sentApplication(22);
    expect((await runFollowUps()).closed).toBe(1);
    expect((await c.req("GET", `/api/v1/applications/${id}`)).body.application.status).toBe("no_response");
  });
});

describe("interviews", () => {
  it("records an interview from an application, exports it, prepares and practices", async () => {
    const { c, id } = await sentApplication(3);
    const startsAt = new Date(Date.now() + 3 * DAY).toISOString();
    const created = await c.req("POST", "/api/v1/interviews", {
      applicationId: id,
      startsAt,
      durationMinutes: 45,
      format: "online",
      meetingUrl: "https://meet.google.com/abc-defg-hij",
      contactName: "Malika, HR",
    });
    expect(created.status).toBe(201);
    const interview = created.body.interview;
    expect(interview).toMatchObject({ title: "Buxgalter", company: "Anor Bank", durationMinutes: 45 });
    expect((await c.req("GET", `/api/v1/applications/${id}`)).body.application.status).toBe("interview");
    expect((await c.req("GET", "/api/v1/interviews")).body.items).toHaveLength(1);

    const ics = await app.inject({ method: "GET", url: `/api/v1/interviews/${interview.id}/calendar.ics`, headers: { cookie: c.cookie } });
    expect(ics.headers["content-type"]).toContain("text/calendar");
    expect(ics.body).toContain("BEGIN:VEVENT");
    expect(ics.body).toContain("SUMMARY:Buxgalter — Anor Bank");
    expect(ics.body).toContain("URL:https://meet.google.com/abc-defg-hij");

    const prepared = (await c.req("POST", `/api/v1/interviews/${interview.id}/prep`)).body.interview.prep;
    expect(prepared.generatedBy).toBe("template");
    expect(prepared.brief.sources[0]).toEqual({ label: "vacancy", url: "https://t.me/testjobs/1" });
    const questions = prepared.questions.map((q: { question: string }) => q.question);
    expect(questions[0]).toBe("O‘zingiz haqingizda gapirib bering.");
    expect(questions).toContain("Nega aynan Anor Bankda ishlamoqchisiz?");
    const skillQ = prepared.questions.find((q: { question: string }) => q.question.startsWith("1C"));
    expect(skillQ.outline[0].text).toContain("Buxgalter");

    const practiced = await c.req("POST", `/api/v1/interviews/${interview.id}/practice`, {
      questionId: skillQ.id,
      answer: "Korzinkada 1C da hisob yuritdim.",
    });
    expect(practiced.status).toBe(200);
    expect(practiced.body.practiced).toBe(1);
    expect(practiced.body.feedback.improvements.length).toBeGreaterThan(0);

    const done = await c.req("PATCH", `/api/v1/interviews/${interview.id}`, { status: "done", outcome: "offer" });
    expect(done.body.interview.outcome).toBe("offer");
    expect((await c.req("GET", `/api/v1/applications/${id}`)).body.application.status).toBe("offer");
  });

  it("reminds shortly before, once", async () => {
    const { c, userId } = await candidateWithMatch(app);
    const [row] = await db
      .insert(interviews)
      .values({ userId, title: "Operator", startsAt: new Date(Date.now() + 90 * 60_000) })
      .returning();
    expect(await sendInterviewReminders()).toBe(1);
    expect(await sendInterviewReminders()).toBe(0);
    const inbox = (await c.req("GET", "/api/v1/notifications")).body.items;
    expect(inbox[0]).toMatchObject({ kind: "interview_reminder", data: { interviewId: row!.id, when: "soon" } });
  });

  it("folds long calendar lines and escapes text", () => {
    const ics = interviewIcs({
      id: "00000000-0000-0000-0000-000000000001",
      title: "Senior accountant, finance; reporting",
      company: "A company with a very long name that goes on and on beyond seventy-five octets",
      startsAt: new Date("2026-10-01T09:00:00Z"),
      durationMinutes: 60,
      location: null,
      meetingUrl: null,
      contactName: null,
      notes: "Line one\nLine two",
      status: "scheduled",
    } as never);
    expect(ics).toContain("DTSTART:20261001T090000Z");
    expect(ics).toContain("DTEND:20261001T100000Z");
    expect(ics).toContain("Senior accountant\\, finance\\; reporting");
    expect(ics.split("\r\n").every((line) => Buffer.byteLength(line) <= 75)).toBe(true);
  });

  it("never lets text start a new calendar property: lone CR, LF and other control characters", () => {
    // H7: the team's file carries the name as written in a CV, so any text field may hold anything.
    const ics = interviewIcs({
      id: "00000000-0000-0000-0000-000000000002",
      title: "Dilnoza\rATTENDEE:mailto:x@example.com\nDTSTART:20000101T000000Z\u0000\u001b — Buxgalter",
      company: "Oila\r\nMarket",
      startsAt: new Date("2026-10-01T09:00:00Z"),
      durationMinutes: 30,
      location: "Room\r5",
      meetingUrl: null,
      contactName: null,
      notes: null,
      status: "scheduled",
    } as never);
    const lines = ics.split("\r\n");
    expect(lines.some((l) => l.startsWith("ATTENDEE"))).toBe(false);
    expect(lines.filter((l) => l.startsWith("DTSTART"))).toEqual(["DTSTART:20261001T090000Z"]);
    // No control character other than the CRLF line ends.
    const control = [...ics].filter((ch) => {
      const code = ch.charCodeAt(0);
      return (code < 0x20 && code !== 0x0d && code !== 0x0a) || code === 0x7f;
    });
    expect(control).toEqual([]);
    // Only CRLF line ends remain: no lone CR or LF anywhere.
    expect(ics.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
    expect(ics).toContain("Room\\n5");
  });

  it("gives rule-based feedback without AI", () => {
    const weak = ruleFeedback("Men yaxshi ishlayman.", ["1C"], "uz");
    expect(weak.improvements).toHaveLength(3);
    const strong = ruleFeedback(
      "Korzinkada 3 yil davomida 1C da hisob yuritdim. Oylik yopish muddatini 5 kundan 2 kunga qisqartirdim, natijada hisobotlar vaqtida topshirildi va xatolar 40% ga kamaydi. Jamoada ikki yangi xodimni o‘qitdim.",
      ["1C"],
      "uz",
    );
    expect(strong.strengths).toHaveLength(3);
    expect(strong.score).toBe(5);
  });
});

describe("insights", () => {
  it("summarizes today and the week, and compares offers with the market", async () => {
    const { c, id, userId } = await sentApplication(2);
    const todayView = (await c.req("GET", "/api/v1/today")).body;
    expect(todayView.name).toBe("Dilnoza Karimova");
    expect(todayView.overnight.newVacancies).toBe(1);
    expect(todayView.overnight.leftOut).toEqual([]);
    expect(todayView.last7Days.applied).toBe(1);
    expect(todayView.nextInterview).toBeNull();

    const week = (await c.req("GET", "/api/v1/reports/weekly")).body;
    expect(week.current).toMatchObject({ matched: 1, applied: 1 });
    expect(week.suggestions).toContainEqual({ code: "add_summary" });

    const [excluded] = await db
      .insert(vacancies)
      .values({
        title: "Buxgalter",
        company: "Blocked employer",
        fingerprint: "blocked-today",
        searchText: "buxgalter",
      })
      .returning();
    await db.insert(matches).values({
      userId,
      vacancyId: excluded!.id,
      score: 0,
      level: "low",
      excludedBy: { code: "blocked_company", params: { company: "Blocked employer" } },
    });
    expect((await c.req("GET", "/api/v1/today")).body.overnight.leftOut).toEqual([{ code: "blocked_company", count: 1 }]);

    // Six similar vacancies with salaries make a market range.
    for (let i = 0; i < 6; i++) {
      await db.insert(vacancies).values({
        title: "Buxgalter",
        fingerprint: `market-${i}`,
        searchText: "buxgalter",
        salaryMin: (6 + i) * 1_000_000,
        salaryMax: (8 + i) * 1_000_000,
        salaryCurrency: "UZS",
        salaryPeriod: "month",
      });
    }
    await c.req("POST", `/api/v1/applications/${id}/status`, { status: "responded" });
    const recorded = await c.req("PUT", `/api/v1/applications/${id}/offer`, {
      salary: 6_000_000,
      currency: "UZS",
      period: "month",
      gross: null,
      startDate: null,
      deadline: null,
      notes: null,
    });
    expect(recorded.status).toBe(204);
    const offers = (await c.req("GET", "/api/v1/offers")).body;
    expect(offers.items[0].monthlyUzs).toBe(6_000_000);
    expect(offers.items[0].market.sample).toBeGreaterThanOrEqual(6);
    const codes = offers.items[0].points.map((p: { code: string }) => p.code);
    expect(codes).toEqual(expect.arrayContaining(["below_market", "ask_gross_or_net", "ask_start_date", "get_in_writing"]));
    expect(userId).toBeTruthy();
  });

  it("finds skill gaps across matching jobs", async () => {
    const { c, userId } = await candidateWithMatch(app);
    for (let i = 0; i < 3; i++) {
      const [v] = await db
        .insert(vacancies)
        .values({ title: `Analyst ${i}`, fingerprint: `gap-${i}`, searchText: "analyst", skills: ["Power BI", "SQL", "Excel"] })
        .returning();
      await db.insert(matches).values({ userId, vacancyId: v!.id, score: 70, level: "good" });
    }
    const gaps = (await c.req("GET", "/api/v1/insights/skill-gaps")).body;
    expect(gaps.items.map((g: { skill: string }) => g.skill)).toEqual(["Power BI", "SQL"]);
    expect(gaps.items[0].count).toBe(3);
  });
});

describe("skills across languages", () => {
  it("maps hh.uz Russian key skills and Uzbek wording to one name", () => {
    expect(canonicalSkill("Навыки переговоров")).toBe("Negotiation");
    expect(canonicalSkill("muzokaralar olib borish")).toBe("Negotiation");
    expect(canonicalSkill("Деловая переписка")).toBe("Business correspondence");
    expect(canonicalSkill("Работа в команде")).toBe("Teamwork");
    expect(canonicalSkill("jamoada ishlash")).toBe("Teamwork");
    expect(canonicalSkill("Клиентоориентированность")).toBe("Customer focus");
    expect(findSkills("Требования: 1С: Предприятие, деловая переписка")).toEqual(expect.arrayContaining(["1C", "Business correspondence"]));
  });
});
