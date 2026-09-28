import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setAiProvider } from "../src/ai/index.js";
import { db, sqlClient } from "../src/db/client.js";
import { applications, matches, notifications, users, vacancies } from "../src/db/schema.js";
import type { App } from "../src/http/server.js";
import { stopQueue } from "../src/jobs/queue.js";
import { alwaysAskReasons } from "../src/lib/sensitive.js";
import { registerSender, unregisterSender, type ChannelSender, type SendResult } from "../src/modules/applications/senders.js";
import { needsCandidate, sendApplication } from "../src/modules/applications/sending.js";
import { prepareApplication } from "../src/modules/applications/service.js";
import { afterAutopilotPrepared, considerAutopilot, salaryVerdict } from "../src/modules/assistant/autopilot.js";
import { FAILURE_THRESHOLD, isDegraded, recordChannelFailure } from "../src/modules/assistant/health.js";
import { startOfLocalDay } from "../src/modules/assistant/service.js";
import { matchUser } from "../src/modules/matching/service.js";
import { addVacancy, candidateWithMatch, EMAIL_VACANCY } from "./fixtures.js";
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

/** A fake email sender: records what it was asked to send and answers with `next`. */
const sent: Array<{ applicationId: string; to: string; bytes: number }> = [];
let next: SendResult = { ok: true, evidence: { kind: "email_sent", details: "gmail:abc" } };
let connected = true;
const fakeEmail: ChannelSender = {
  channel: "email",
  async available() {
    return connected ? { ok: true } : { ok: false, reason: "connect_mailbox" };
  },
  async send(app, ctx) {
    sent.push({ applicationId: app.id, to: app.target, bytes: ctx.cvPdf.length });
    return next;
  },
};

beforeEach(async () => {
  setAiProvider(null);
  await resetDb();
  sent.length = 0;
  next = { ok: true, evidence: { kind: "email_sent", details: "gmail:abc" } };
  connected = true;
  registerSender(fakeEmail);
});

const later = (minutes: number) => new Date(Date.now() + minutes * 60_000);

async function preparedApplication(c: Awaited<ReturnType<typeof candidateWithMatch>>["c"], matchId: string) {
  const created = await c.req("POST", `/api/v1/matches/${matchId}/applications`, { channel: "email" });
  expect(created.status).toBe(202);
  await prepareApplication(created.body.application.id);
  return created.body.application.id as string;
}

describe("assistant levels", () => {
  it("caps each channel by what it supports and explains locks", async () => {
    const { c } = await candidateWithMatch(app);
    const view = (await c.req("GET", "/api/v1/assistant")).body;
    const email = view.channels.find((x: { channel: string }) => x.channel === "email");
    const telegram = view.channels.find((x: { channel: string }) => x.channel === "telegram");
    expect(email).toEqual({ channel: "email", chosen: 2, max: 3, effective: 2, lock: null });
    expect(telegram).toEqual({ channel: "telegram", chosen: 1, max: 1, effective: 1, lock: "account_safety" });
    expect(view.autopilot).toMatchObject({ unlocked: false, reviewed: 0, required: 5 });

    connected = false;
    const noMailbox = (await c.req("GET", "/api/v1/assistant")).body.channels.find((x: { channel: string }) => x.channel === "email");
    expect(noMailbox).toMatchObject({ max: 1, effective: 1, lock: "connect_mailbox" });

    unregisterSender("email");
    const noSender = (await c.req("GET", "/api/v1/assistant")).body.channels.find((x: { channel: string }) => x.channel === "email");
    expect(noSender).toMatchObject({ max: 1, lock: "coming_later" });
  });

  it("refuses levels a channel cannot do and Autopilot before five reviews", async () => {
    const { c } = await candidateWithMatch(app);
    const hh = await c.req("PUT", "/api/v1/assistant", { levels: { hh: 2 } });
    expect(hh.status).toBe(409);
    expect(hh.body.error.code).toBe("level_not_available");
    const auto = await c.req("PUT", "/api/v1/assistant", { levels: { email: 3 } });
    expect(auto.status).toBe(409);
    expect(auto.body.error.code).toBe("autopilot_locked");
    const ok = await c.req("PUT", "/api/v1/assistant", { levels: { email: 1 }, undoMinutes: 5, dailyLimit: 3 });
    expect(ok.status).toBe(200);
    expect(ok.body.limits).toMatchObject({ undoMinutes: 5, dailyLimit: 3 });
    expect(ok.body.channels.find((x: { channel: string }) => x.channel === "email").effective).toBe(1);
  });
});

describe("send on approval", () => {
  it("waits out the undo window, then sends once with evidence", async () => {
    const { c, userId, matchId } = await candidateWithMatch(app);
    const id = await preparedApplication(c, matchId);
    const detail = (await c.req("GET", `/api/v1/applications/${id}`)).body.application;
    expect(detail.automatic).toEqual({ available: true, reason: null });
    expect(detail.target).toBe("hr@anorbank.uz");

    const approved = await c.req("POST", `/api/v1/applications/${id}/approve`);
    expect(approved.status).toBe(202);
    expect(approved.body.application.status).toBe("approved");
    const sendAt = new Date(approved.body.application.sendAt).getTime();
    expect(sendAt).toBeGreaterThan(Date.now() + 9 * 60_000);

    // Undo, then approve again.
    expect((await c.req("POST", `/api/v1/applications/${id}/undo`)).body.application.status).toBe("prepared");
    await c.req("POST", `/api/v1/applications/${id}/approve`);

    // The worker fires early (clock skew): it reschedules instead of sending.
    expect(await sendApplication(id)).toBe("rescheduled");
    expect(sent).toHaveLength(0);

    expect(await sendApplication(id, later(11))).toBe("sent");
    expect(sent).toEqual([{ applicationId: id, to: "hr@anorbank.uz", bytes: expect.any(Number) }]);
    expect(sent[0]!.bytes).toBeGreaterThan(1000);
    const a = (await c.req("GET", `/api/v1/applications/${id}`)).body.application;
    expect(a.status).toBe("submitted");
    expect(a.evidence).toMatchObject({ kind: "email_sent", details: "gmail:abc" });

    // Running the job again does nothing.
    expect(await sendApplication(id, later(12))).toBe("skipped");
    expect(sent).toHaveLength(1);
    expect((await c.req("POST", `/api/v1/applications/${id}/undo`)).body.error.code).toBe("too_late");

    const inbox = await c.req("GET", "/api/v1/notifications");
    expect(inbox.body.items.map((n: { kind: string }) => n.kind)).toContain("application_sent");
    expect(inbox.body.unread).toBeGreaterThan(0);
    expect((await c.req("POST", "/api/v1/notifications/read", { all: true })).body.marked).toBe(inbox.body.unread);
    expect((await c.req("GET", "/api/v1/notifications")).body.unread).toBe(0);
    const [row] = await db.select().from(notifications).where(eq(notifications.userId, userId)).limit(1);
    expect(row!.readAt).not.toBeNull();
  });

  it("test mode records without sending", async () => {
    const { c, matchId } = await candidateWithMatch(app);
    await c.req("PUT", "/api/v1/assistant", { testMode: true });
    const id = await preparedApplication(c, matchId);
    await c.req("POST", `/api/v1/applications/${id}/approve`);
    expect(await sendApplication(id, later(11))).toBe("test");
    expect(sent).toHaveLength(0);
    const a = (await c.req("GET", `/api/v1/applications/${id}`)).body.application;
    expect(a.status).toBe("test_recorded");
    expect(a.evidence.kind).toBe("test_mode");
  });

  it("never sends twice after an interruption, and holds sends while paused", async () => {
    const { c, userId, matchId } = await candidateWithMatch(app);
    const id = await preparedApplication(c, matchId);
    await c.req("POST", `/api/v1/applications/${id}/approve`);

    await db.update(users).set({ paused: true }).where(eq(users.id, userId));
    expect(await sendApplication(id, later(11))).toBe("skipped");
    expect((await db.query.applications.findFirst({ where: eq(applications.id, id) }))!.status).toBe("prepared");
    expect((await c.req("POST", `/api/v1/applications/${id}/approve`)).body.error.code).toBe("paused");

    await c.req("POST", "/api/v1/assistant/pause", { paused: false });
    await c.req("POST", `/api/v1/applications/${id}/approve`);
    await db.update(applications).set({ status: "sending" }).where(eq(applications.id, id));
    expect(await sendApplication(id, later(11))).toBe("unconfirmed");
    expect(sent).toHaveLength(0);
    expect((await db.query.applications.findFirst({ where: eq(applications.id, id) }))!.status).toBe("submission_unconfirmed");
    // The candidate checks and confirms it went out.
    expect((await c.req("POST", `/api/v1/applications/${id}/sent`)).body.application.status).toBe("submitted");
  });

  it("marks failures, allows retry, and drops a failing channel back to Prepare", async () => {
    const { c, matchId } = await candidateWithMatch(app);
    const id = await preparedApplication(c, matchId);
    await c.req("POST", `/api/v1/applications/${id}/approve`);
    next = { ok: false, code: "smtp_down", message: "Service unavailable", channelFault: true };
    expect(await sendApplication(id, later(11))).toBe("failed");
    const failed = (await c.req("GET", `/api/v1/applications/${id}`)).body.application;
    expect(failed.status).toBe("failed");
    expect(failed.error).toContain("smtp_down");
    expect((await c.req("POST", `/api/v1/applications/${id}/retry`)).body.application.status).toBe("prepared");

    for (let i = 1; i < FAILURE_THRESHOLD; i++) await recordChannelFailure("email", "down");
    expect(await isDegraded("email")).toBe(true);
    const email = (await c.req("GET", "/api/v1/assistant")).body.channels.find((x: { channel: string }) => x.channel === "email");
    expect(email).toMatchObject({ effective: 1, lock: "channel_degraded" });
    expect((await c.req("POST", `/api/v1/applications/${id}/approve`)).body.error.code).toBe("channel_not_automatic");
  });

  it("enforces the daily limit", async () => {
    const { c, userId, matchId } = await candidateWithMatch(app);
    await c.req("PUT", "/api/v1/assistant", { dailyLimit: 1 });
    const id = await preparedApplication(c, matchId);
    expect((await c.req("POST", `/api/v1/applications/${id}/approve`)).status).toBe(202);
    // An undone application no longer counts.
    await c.req("POST", `/api/v1/applications/${id}/undo`);
    expect((await c.req("POST", `/api/v1/applications/${id}/approve`)).status).toBe(202);

    const [other] = await addVacancy(EMAIL_VACANCY.replace("Anor Bank", "Kapital Bank").replace("hr@anorbank.uz", "jobs@kapital.uz"), "2");
    await matchUser(userId);
    const match = await db.query.matches.findFirst({ where: eq(matches.vacancyId, other!) });
    const second = await preparedApplication(c, match!.id);
    const refused = await c.req("POST", `/api/v1/applications/${second}/approve`);
    expect(refused.status).toBe(429);
    expect(refused.body.error.code).toBe("daily_limit");
  });
});

describe("autopilot", () => {
  /** Five applications the candidate reviewed and sent, on five older jobs. */
  async function unlock(userId: string) {
    for (let i = 0; i < 5; i++) {
      const [v] = await db
        .insert(vacancies)
        .values({ title: `Old job ${i}`, company: `Old company ${i}`, fingerprint: `old-${i}`, searchText: "old job" })
        .returning();
      await db
        .insert(applications)
        .values({ userId, vacancyId: v!.id, channel: "email", target: "x@example.com", status: "submitted", language: "uz" });
    }
  }

  it("unlocks after five reviews and sends within the rules, with an undo window", async () => {
    const { c, userId, vacancyId, matchId } = await candidateWithMatch(app, { externalId: "10" });
    await unlock(userId);
    const set = await c.req("PUT", "/api/v1/assistant", { levels: { email: 3 }, autopilot: { minScore: 50, allowUnknownSalary: true } });
    expect(set.status).toBe(200);
    expect(set.body.autopilot.unlocked).toBe(true);

    expect(await considerAutopilot(matchId)).toBe("started");
    const app1 = (await db.query.applications.findFirst({
      where: and(eq(applications.userId, userId), eq(applications.vacancyId, vacancyId)),
    }))!;
    expect(app1.origin).toBe("autopilot");
    await prepareApplication(app1.id);
    expect(await afterAutopilotPrepared(app1.id)).toBe("scheduled");
    const scheduled = (await db.query.applications.findFirst({ where: eq(applications.id, app1.id) }))!;
    expect(scheduled.status).toBe("approved");
    const kinds = (await c.req("GET", "/api/v1/notifications")).body.items.map((n: { kind: string }) => n.kind);
    expect(kinds).toContain("application_scheduled");
    expect(await sendApplication(app1.id, later(11))).toBe("sent");

    // The same job is never considered twice.
    expect(await considerAutopilot(matchId)).toBe("decided");
  });

  it("skips jobs outside the rules and asks about always-ask items", async () => {
    // A passport request is also a scam sign (hidden or flagged), so the always-ask case here is a test task.
    const risky = EMAIL_VACANCY.replace("Talablar:", "Talablar:\n- Test topshiriq bajarish");
    const { c, userId, vacancyId, matchId } = await candidateWithMatch(app, { vacancy: risky, externalId: "20" });
    await unlock(userId);
    await c.req("PUT", "/api/v1/assistant", { levels: { email: 3 }, autopilot: { minScore: 99 } });
    expect(await considerAutopilot(matchId)).toBe("below_score");
    await c.req("PUT", "/api/v1/assistant", { autopilot: { minScore: 50, salaryMin: 20_000_000 } });
    expect(await considerAutopilot(matchId)).toBe("salary_below_floor");
    await c.req("PUT", "/api/v1/assistant", { autopilot: { salaryMin: null } });
    expect(await considerAutopilot(matchId)).toBe("started");
    const a = (await db.query.applications.findFirst({
      where: and(eq(applications.userId, userId), eq(applications.vacancyId, vacancyId)),
    }))!;
    await prepareApplication(a.id);
    expect(await afterAutopilotPrepared(a.id)).toBe("needs_you");
    expect((await db.query.applications.findFirst({ where: eq(applications.id, a.id) }))!.status).toBe("prepared");
    const inbox = (await c.req("GET", "/api/v1/notifications")).body.items;
    expect(inbox[0]).toMatchObject({ kind: "application_needs_you", data: { reasons: ["test_or_assessment"] } });
  });
});

describe("always-ask rules", () => {
  it.each([
    ["Pasport nusxasini yuboring", ["sensitive_request"]],
    ["Нужна справка о несудимости и медкнижка", ["sensitive_request"]],
    ["Отправьте номер карты для оформления", ["sensitive_request"]],
    ["Кандидатам будет отправлено тестовое задание", ["test_or_assessment"]],
    ["Please record a video interview", ["test_or_assessment"]],
    ["Buxgalter, 1C va Excel", []],
  ])("%s", (text, expected) => {
    expect(alwaysAskReasons(text)).toEqual(expected);
  });

  it("treats warning flags as needing the candidate", () => {
    const base = { title: "Operator", description: "", requirements: [], scamScore: 0, flags: [] };
    expect(needsCandidate(base)).toEqual([]);
    expect(needsCandidate({ ...base, flags: [{ code: "crypto_or_forex", severity: "warning" as const }] })).toEqual(["risk_flags"]);
  });

  it("compares salaries in monthly so'm", () => {
    const floor = { amount: 8_000_000, currency: "UZS" as const, period: "month" as const };
    expect(salaryVerdict({ salaryMin: 7_000_000, salaryMax: 9_000_000, salaryCurrency: "UZS", salaryPeriod: "month" }, floor)).toBe("ok");
    expect(salaryVerdict({ salaryMin: 5_000_000, salaryMax: 6_000_000, salaryCurrency: "UZS", salaryPeriod: "month" }, floor)).toBe(
      "below",
    );
    expect(salaryVerdict({ salaryMin: 1000, salaryMax: null, salaryCurrency: "USD", salaryPeriod: "month" }, floor)).toBe("ok");
    expect(salaryVerdict({ salaryMin: null, salaryMax: null, salaryCurrency: null, salaryPeriod: null }, floor)).toBe("unknown");
  });

  it("finds local midnight in Tashkent", () => {
    const at = new Date("2026-09-28T20:30:00Z"); // 01:30 on 29 Sep in Tashkent (UTC+5)
    expect(startOfLocalDay(at, "Asia/Tashkent").toISOString()).toBe("2026-09-28T19:00:00.000Z");
  });
});
