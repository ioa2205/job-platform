/**
 * Admin safety tools (EMPLOYER_ADMIN_PLAN.md M4): candidates' reports, takedown and restore of vacancies, and account
 * suspension across every sign-in method.
 */
import { createHmac, randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type * as HttpModule from "../src/lib/http.js";

// Telegram and Google are configured for this file only; nothing reaches either (fakes below, no delivery channel).
vi.hoisted(() => {
  process.env.TELEGRAM_BOT_TOKEN = "123456:safety-token";
  process.env.TELEGRAM_BOT_USERNAME = "ish_test_bot";
  process.env.GOOGLE_CLIENT_ID = "g-client";
  process.env.GOOGLE_CLIENT_SECRET = "g-secret";
});
vi.mock("../src/lib/http.js", async (importOriginal) => {
  const real = await importOriginal<typeof HttpModule>();
  return {
    ...real,
    fetchTrusted: vi.fn(async (url: string) => {
      if (url !== "https://oauth2.googleapis.com/token") throw new Error(`Unexpected request to ${url}`);
      const claims = {
        aud: "g-client",
        iss: "https://accounts.google.com",
        sub: "google-safety",
        email: "g@example.com",
        email_verified: true,
      };
      const idToken = ["h", Buffer.from(JSON.stringify(claims)).toString("base64url"), "s"].join(".");
      const body = { access_token: "a", expires_in: 3600, scope: "openid email profile", id_token: idToken };
      return { status: 200, body: Buffer.from(JSON.stringify(body)), contentType: "application/json" };
    }),
  };
});

const { and, eq } = await import("drizzle-orm");
const { config } = await import("../src/config.js");
const { db, sqlClient } = await import("../src/db/client.js");
const { applications, companies, events, notifications, phoneCodes, postings, sessions, users, vacancies, vacancyReports } =
  await import("../src/db/schema.js");
const { stopQueue } = await import("../src/jobs/queue.js");
const { SCAM_HIDE_THRESHOLD } = await import("../src/lib/scam.js");
const { setSmsProvider } = await import("../src/lib/sms.js");
const { createBot } = await import("../src/bot/bot.js");
const { ApplicationError, createApplication } = await import("../src/modules/applications/service.js");
const { createOneTimeCode, userForTelegram } = await import("../src/modules/auth/service.js");
const { answerLoginRequest } = await import("../src/modules/auth/telegram-confirm.js");
const { notify, removeDeliveryChannel } = await import("../src/modules/notifications/service.js");
const { renderText } = await import("../src/modules/notifications/telegram-channel.js");
const { missingTranslations } = await import("../src/i18n.js");
const { Client, newApp, resetDb } = await import("./helpers.js");
const { candidateWithMatch, PASSWORD } = await import("./fixtures.js");
type App = Awaited<ReturnType<typeof newApp>>;

let app: App;
const sms: Array<{ phone: string; text: string }> = [];
beforeAll(async () => {
  app = await newApp();
  removeDeliveryChannel("telegram");
  setSmsProvider({ name: "fake", send: async (phone, text) => void sms.push({ phone, text }) });
});
beforeEach(async () => {
  config.EMPLOYER_SIDE = "on";
  await resetDb();
  await db.delete(phoneCodes);
  sms.length = 0;
});
afterAll(async () => {
  config.EMPLOYER_SIDE = "off";
  setSmsProvider(undefined);
  await app.close();
  await stopQueue();
  await sqlClient.end();
});

const A = "/api/v1/admin";
const E = "/api/v1/employer";

async function account(role: "admin" | "candidate" = "candidate", email = `${randomUUID()}@example.com`) {
  const client = new Client(app);
  const res = await client.req("POST", "/api/v1/auth/register", { email, password: PASSWORD, locale: "en" });
  expect(res.status).toBe(201);
  const [user] = await db.update(users).set({ role }).where(eq(users.email, email)).returning();
  return { client, user: user!, email };
}

/** A collected vacancy everyone can see (no listing, no owner, no company). */
async function plainVacancy(title = "Sotuvchi kerak") {
  const [v] = await db
    .insert(vacancies)
    .values({ title, company: "Savdo Uy", fingerprint: randomUUID(), searchText: title.toLowerCase() })
    .returning();
  return v!;
}

const report = (c: InstanceType<typeof Client>, vacancyId: string, reason: string, details?: string) =>
  c.req("POST", `/api/v1/vacancies/${vacancyId}/report`, { reason, ...(details ? { details } : {}) });

const CONTENT = {
  title: "Buxgalter",
  description: "Oila Market do‘konlar tarmog‘iga tajribali buxgalter kerak. Birlamchi hujjatlar, 1C da hisob yuritish va oylik hisobotlar.",
  responsibilities: ["1C da hisob yuritish"],
  requirements: ["2 yil tajriba"],
  skills: ["1C", "Excel"],
  salaryMin: 7_000_000,
  salaryMax: 9_000_000,
  salaryCurrency: "UZS",
  salaryPeriod: "month",
  city: "Toshkent",
  workFormat: "office",
};

/** A verified company with one live posting. */
async function livePosting() {
  const owner = await account();
  const r = await owner.client.req("POST", `${E}/companies`, { name: "Oila Market", kind: "company", city: "toshkent" });
  expect(r.status).toBe(201);
  const companyId = r.body.company.id as string;
  await db.update(companies).set({ verification: "verified", verifiedAt: new Date() }).where(eq(companies.id, companyId));
  const base = `${E}/companies/${companyId}/postings`;
  const d = await owner.client.req("POST", base, { content: CONTENT });
  const postingId = d.body.posting.id as string;
  const p = await owner.client.req("POST", `${base}/${postingId}/publish`);
  expect(p.body.outcome).toBe("published");
  return { owner, companyId, base, postingId, vacancyId: p.body.posting.vacancyId as string };
}

describe("reporting a vacancy", () => {
  it("records one report per account, updates it on repeat, and only for vacancies the person can see", async () => {
    const v = await plainVacancy();
    const c = await account();
    const anon = new Client(app);
    expect((await report(anon, v.id, "closed")).status).toBe(401);
    // CSRF: a write without the custom header is refused.
    expect((await c.client.req("POST", `/api/v1/vacancies/${v.id}/report`, { reason: "closed" }, { "x-requested-with": "" })).status).toBe(
      403,
    );
    expect((await report(c.client, v.id, "nonsense")).status).toBe(400);
    expect((await c.client.req("POST", `/api/v1/vacancies/${v.id}/report`, { reason: "other", details: "x".repeat(501) })).status).toBe(
      400,
    );

    const first = await report(c.client, v.id, "closed");
    expect(first.status).toBe(200);
    expect(first.body.report).toMatchObject({ reason: "closed", details: null, status: "open" });
    const again = await report(c.client, v.id, "duplicate", "Same post as yesterday");
    expect(again.body.report).toMatchObject({ reason: "duplicate", details: "Same post as yesterday" });
    expect(await db.$count(vacancyReports)).toBe(1);

    expect((await report(c.client, randomUUID(), "closed")).status).toBe(404);
    // A private vacancy someone else added is invisible, so it cannot be reported either.
    const [mine] = await db
      .insert(vacancies)
      .values({ title: "Private", fingerprint: randomUUID(), searchText: "private", ownerUserId: (await account()).user.id })
      .returning();
    expect((await report(c.client, mine!.id, "closed")).status).toBe(404);
    await db.update(vacancies).set({ status: "removed" }).where(eq(vacancies.id, v.id));
    expect((await report(c.client, v.id, "closed")).status).toBe(404);
  });

  it("allows ten reports a day per account", async () => {
    const c = await account();
    for (let i = 0; i < 10; i++) expect((await report(c.client, (await plainVacancy(`Job ${i}`)).id, "other")).status).toBe(200);
    const eleventh = await report(c.client, (await plainVacancy("Job 11")).id, "other");
    expect(eleventh.status).toBe(429);
    expect(eleventh.body.error.code).toBe("rate_limited");
  });

  it("tells the admins and shows them reports grouped by vacancy, without who reported", async () => {
    const admin = await account("admin");
    const v = await plainVacancy();
    const reporters = [await account(), await account()];
    await report(reporters[0]!.client, v.id, "fake_or_misleading", "They asked me to come with a passport copy");
    await report(reporters[1]!.client, v.id, "closed");

    const alerts = await db.select().from(notifications).where(eq(notifications.userId, admin.user.id));
    expect(alerts.map((n) => n.data)).toEqual([{ queue: "report" }]);

    expect((await reporters[0]!.client.req("GET", `${A}/reports`)).status).toBe(403);
    const list = await admin.client.req("GET", `${A}/reports`);
    expect(list.status).toBe(200);
    expect(list.body.total).toBe(1);
    const group = list.body.items[0];
    expect(group.vacancy).toMatchObject({ id: v.id, title: v.title, status: "active", sourceKinds: [], companyId: null, hidden: false });
    expect(group.reports).toBe(2);
    expect(group.reasons).toEqual(
      expect.arrayContaining([
        { reason: "fake_or_misleading", count: 1 },
        { reason: "closed", count: 1 },
      ]),
    );
    expect(group.latestDetails).toEqual(["They asked me to come with a passport copy"]);
    expect(Object.keys(group).sort()).toEqual(
      ["firstReportedAt", "lastReportedAt", "latestDetails", "reasons", "reports", "resolution", "vacancy"].sort(),
    );
    const raw = JSON.stringify(list.body);
    for (const r of reporters) {
      expect(raw).not.toContain(r.user.id);
      expect(raw).not.toContain(r.email);
    }
    // The reporter's own history holds the reason code only, not which vacancy.
    const [ev] = await db
      .select()
      .from(events)
      .where(and(eq(events.userId, reporters[0]!.user.id), eq(events.type, "vacancy.reported")));
    expect(ev).toMatchObject({ entityId: null, data: { reason: "fake_or_misleading" } });
  });

  it("hides a vacancy after three accounts say it asks for money; keeping it undoes that", async () => {
    const admin = await account("admin");
    const v = await plainVacancy();
    await db.update(vacancies).set({ scamScore: 10 }).where(eq(vacancies.id, v.id));
    const score = async () => (await db.query.vacancies.findFirst({ where: eq(vacancies.id, v.id) }))!.scamScore;

    const one = await account();
    await report(one.client, v.id, "asks_for_money");
    await report(one.client, v.id, "asks_for_money"); // the same account twice still counts once
    await report((await account()).client, v.id, "asks_for_money");
    await report((await account()).client, v.id, "closed");
    expect(await score()).toBe(10);
    await report((await account()).client, v.id, "asks_for_money");
    expect(await score()).toBe(SCAM_HIDE_THRESHOLD);
    expect(await db.$count(events, eq(events.type, "vacancy.report_hidden"))).toBe(1);
    expect((await admin.client.req("GET", `${A}/reports`)).body.items[0].vacancy.hidden).toBe(true);

    const kept = await admin.client.req("POST", `${A}/reports/vacancy/${v.id}/resolve`, { resolution: "kept" });
    expect(kept.status).toBe(200);
    expect(kept.body.resolved).toBe(4);
    expect(kept.body.vacancy).toMatchObject({ status: "active", hidden: false });
    expect(await score()).toBe(10);
    expect((await admin.client.req("GET", `${A}/reports`)).body.total).toBe(0);
    const resolved = await admin.client.req("GET", `${A}/reports?status=resolved`);
    expect(resolved.body.items[0]).toMatchObject({ reports: 4, resolution: "kept" });
    // Nothing left to resolve.
    expect((await admin.client.req("POST", `${A}/reports/vacancy/${v.id}/resolve`, { resolution: "kept" })).body.error.code).toBe(
      "no_open_reports",
    );
    // Reporting again reopens the person's report.
    expect((await report(one.client, v.id, "asks_for_money")).body.report.status).toBe("open");

    const audit = await admin.client.req("GET", `${A}/audit`);
    const entry = audit.body.items.find((i: { type: string }) => i.type === "admin.report_resolution");
    expect(entry.details).toEqual({ resolution: "kept", results: 4 });
  });

  it("removing a reported vacancy takes it away from candidates and blocks applying", async () => {
    const admin = await account("admin");
    const { c, userId, vacancyId, matchId } = await candidateWithMatch(app);
    expect((await c.req("GET", `/api/v1/vacancies/${vacancyId}`)).status).toBe(200);
    await report(c, vacancyId, "fake_or_misleading");
    const removed = await admin.client.req("POST", `${A}/reports/vacancy/${vacancyId}/resolve`, { resolution: "removed" });
    expect(removed.status).toBe(200);
    expect(removed.body.vacancy).toMatchObject({ status: "removed", sourceKinds: ["telegram_channel"] });

    expect((await c.req("GET", `/api/v1/vacancies/${vacancyId}`)).status).toBe(404);
    const feed = await c.req("GET", "/api/v1/feed");
    expect(JSON.stringify(feed.body)).not.toContain(vacancyId);
    await expect(createApplication(userId, matchId)).rejects.toBeInstanceOf(ApplicationError);
    expect((await c.req("POST", "/api/v1/applications", { matchId })).status).toBeGreaterThanOrEqual(400);
  });

  it("removing a reported employer vacancy refuses its posting as misleading and tells the company", async () => {
    const admin = await account("admin");
    const p = await livePosting();
    const c = await account();
    await report(c.client, p.vacancyId, "asks_for_money", "Wanted 200 000 for training");
    const r = await admin.client.req("POST", `${A}/reports/vacancy/${p.vacancyId}/resolve`, { resolution: "removed" });
    expect(r.body.vacancy).toMatchObject({ status: "removed", sourceKinds: ["employer"], postingStatus: "rejected" });
    const posting = await db.query.postings.findFirst({ where: eq(postings.id, p.postingId) });
    expect(posting).toMatchObject({ status: "rejected", reviewReason: "misleading" });
    const [note] = await db.select().from(notifications).where(eq(notifications.userId, p.owner.user.id));
    expect(note!.data).toMatchObject({ postingId: p.postingId, decision: "rejected", reason: "misleading" });
  });
});

describe("taking a vacancy down and restoring it", () => {
  it("finds vacancies by title, company or id; admins only", async () => {
    const admin = await account("admin");
    const v = await plainVacancy("Haydovchi");
    await plainVacancy("Oshpaz");
    expect((await (await account()).client.req("GET", `${A}/vacancies?q=Hay`)).status).toBe(403);
    expect((await admin.client.req("GET", `${A}/vacancies?q=haydov`)).body.items.map((i: { id: string }) => i.id)).toEqual([v.id]);
    expect((await admin.client.req("GET", `${A}/vacancies?q=Savdo`)).body.items).toHaveLength(2);
    expect((await admin.client.req("GET", `${A}/vacancies?q=${v.id}`)).body.items[0]).toMatchObject({ id: v.id, status: "active" });
    expect((await admin.client.req("GET", `${A}/vacancies?q=%25%25`)).body.items).toHaveLength(0);
  });

  it("removes and restores a collected vacancy, with a required reason kept out of the audit log", async () => {
    const admin = await account("admin");
    const { c, vacancyId, matchId, userId } = await candidateWithMatch(app);
    const url = `${A}/vacancies/${vacancyId}/status`;
    expect((await admin.client.req("POST", url, { status: "removed" })).status).toBe(400);
    expect((await admin.client.req("POST", url, { status: "removed", reason: "" })).status).toBe(400);
    expect((await admin.client.req("POST", url, { status: "active", reason: "x" })).body.error.code).toBe("invalid_transition");

    const down = await admin.client.req("POST", url, { status: "removed", reason: "Deposit scam, called them" });
    expect(down.body.vacancy.status).toBe("removed");
    expect((await c.req("GET", `/api/v1/vacancies/${vacancyId}`)).status).toBe(404);
    await expect(createApplication(userId, matchId)).rejects.toBeInstanceOf(ApplicationError);
    expect((await admin.client.req("POST", url, { status: "removed", reason: "again" })).body.error.code).toBe("invalid_transition");

    const up = await admin.client.req("POST", url, { status: "active", reason: "Checked again: real employer" });
    expect(up.body.vacancy.status).toBe("active");
    expect((await c.req("GET", `/api/v1/vacancies/${vacancyId}`)).status).toBe(200);

    const audit = await admin.client.req("GET", `${A}/audit`);
    const entries = audit.body.items.filter((i: { type: string }) => i.type === "admin.vacancy_status");
    expect(entries.map((e: { details: unknown }) => e.details)).toEqual([{ status: "active" }, { status: "removed" }]);
    expect(JSON.stringify(audit.body)).not.toContain("Deposit scam");
  });

  it("an employer cannot undo a takedown; restoring needs the posting to be live", async () => {
    const admin = await account("admin");
    const p = await livePosting();
    const url = `${A}/vacancies/${p.vacancyId}/status`;
    const down = await admin.client.req("POST", url, { status: "removed", reason: "Misleading pay" });
    expect(down.body.vacancy).toMatchObject({ status: "removed", postingStatus: "published" });
    const out = (await p.owner.client.req("GET", `${p.base}/${p.postingId}`)).body.posting;
    expect(out).toMatchObject({ status: "published", reviewReason: "taken_down" });
    const [note] = await db.select().from(notifications).where(eq(notifications.userId, p.owner.user.id));
    expect(note!.data).toMatchObject({ decision: "removed", postingId: p.postingId });

    // Editing, extending and pause → resume all stop at the takedown.
    const edit = await p.owner.client.req("PATCH", `${p.base}/${p.postingId}`, { content: { ...CONTENT, title: "Bosh buxgalter" } });
    expect(edit.body.error.code).toBe("vacancy_removed");
    expect((await p.owner.client.req("POST", `${p.base}/${p.postingId}/extend`)).body.error.code).toBe("vacancy_removed");
    expect((await p.owner.client.req("POST", `${p.base}/${p.postingId}/pause`)).status).toBe(200);
    expect((await p.owner.client.req("POST", `${p.base}/${p.postingId}/resume`)).body.error.code).toBe("vacancy_removed");
    expect((await db.query.vacancies.findFirst({ where: eq(vacancies.id, p.vacancyId) }))!.status).toBe("removed");

    // Paused: the admin cannot restore it until the employer's posting is live again, which it cannot be.
    expect((await admin.client.req("POST", url, { status: "active", reason: "ok" })).body.error.code).toBe("posting_not_live");
    await db.update(postings).set({ status: "published" }).where(eq(postings.id, p.postingId));
    const up = await admin.client.req("POST", url, { status: "active", reason: "Employer fixed the pay" });
    expect(up.body.vacancy).toMatchObject({ status: "active" });
    expect((await db.query.postings.findFirst({ where: eq(postings.id, p.postingId) }))!.reviewReason).toBeNull();
    const notes = await db.select().from(notifications).where(eq(notifications.userId, p.owner.user.id));
    expect(notes.map((n) => (n.data as { decision: string }).decision).sort()).toEqual(["removed", "restored"]);
    const candidate = await account();
    expect((await candidate.client.req("GET", `/api/v1/vacancies/${p.vacancyId}`)).status).toBe(200);
  });

  it("the daily employer job leaves a taken-down posting for the admin", async () => {
    const admin = await account("admin");
    const p = await livePosting();
    await admin.client.req("POST", `${A}/vacancies/${p.vacancyId}/status`, { status: "removed", reason: "check" });
    const { runEmployerMaintenance } = await import("../src/modules/employers/maintenance.js");
    expect((await runEmployerMaintenance()).closed).toBe(0);
    expect((await db.query.postings.findFirst({ where: eq(postings.id, p.postingId) }))!.status).toBe("published");
  });

  it("renders the takedown messages in three languages", () => {
    const base = {
      kind: "employer_posting_reviewed" as const,
      companyId: randomUUID(),
      companyName: "Oila",
      postingId: randomUUID(),
      title: "Buxgalter",
      reason: null,
    };
    expect(renderText("en", { ...base, decision: "removed" })?.text).toBe(
      'A moderator took "Buxgalter" out of the feed. Candidates no longer see it.',
    );
    expect(renderText("ru", { ...base, decision: "restored" })?.text).toContain("вернул");
    expect(renderText("uz", { ...base, decision: "restored" })?.text).toContain("qaytardi");
    expect(missingTranslations()).toEqual([]);
  });
});

describe("suspending an account", () => {
  const telegramId = 880001;
  const token = "123456:safety-token";
  const miniApp = (id: number) => {
    const fields: Record<string, string> = {
      auth_date: String(Math.floor(Date.now() / 1000)),
      user: JSON.stringify({ id, first_name: "Aziz" }),
    };
    const dcs = Object.keys(fields)
      .sort()
      .map((k) => `${k}=${fields[k]}`)
      .join("\n");
    const secret = createHmac("sha256", "WebAppData").update(token).digest();
    return new URLSearchParams({ ...fields, hash: createHmac("sha256", secret).update(dcs).digest("hex") }).toString();
  };

  /** A person with every sign-in method: password, Telegram, Google and a verified phone. */
  async function person() {
    const a = await account();
    await db
      .update(users)
      .set({ telegramId, telegramUsername: "aziz", googleSub: "google-safety", phone: "+998901112233", phoneVerifiedAt: new Date() })
      .where(eq(users.id, a.user.id));
    return a;
  }

  it("only admins suspend, never an admin, and suspending needs a reason", async () => {
    const admin = await account("admin");
    const other = await account("admin");
    const target = await account();
    const url = (id: string) => `${A}/users/${id}/suspension`;
    expect((await target.client.req("POST", url(admin.user.id), { suspended: true, reason: "abuse" })).status).toBe(403);
    expect((await admin.client.req("POST", url(target.user.id), { suspended: true })).body.error.code).toBe("reason_required");
    expect((await admin.client.req("POST", url(target.user.id), { suspended: true, reason: "bad" })).status).toBe(400);
    expect((await admin.client.req("POST", url(other.user.id), { suspended: true, reason: "abuse" })).body.error.code).toBe(
      "admin_account",
    );
    expect((await admin.client.req("POST", url(admin.user.id), { suspended: true, reason: "abuse" })).body.error.code).toBe(
      "admin_account",
    );
    expect((await admin.client.req("POST", url(randomUUID()), { suspended: true, reason: "abuse" })).status).toBe(404);
  });

  it("signs the account out everywhere and refuses every sign-in method until restored", async () => {
    const admin = await account("admin");
    const p = await person();
    const second = new Client(app);
    expect((await second.req("POST", "/api/v1/auth/login", { email: p.email, password: PASSWORD })).status).toBe(200);
    const native = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      headers: { "x-client": "native", "x-requested-with": "fetch", "content-type": "application/json" },
      payload: JSON.stringify({ email: p.email, password: PASSWORD }),
    });
    const bearer = native.json().session.token as string;
    const pendingLink = await createOneTimeCode(p.user.id, "login", 15);
    // A Telegram confirmation started before the suspension.
    const confirm = new Client(app);
    const started = (await confirm.req("POST", "/api/v1/auth/telegram/start")).body;

    const res = await admin.client.req("POST", `${A}/users/${p.user.id}/suspension`, { suspended: true, reason: "fraud" });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "suspended", suspendedReason: "fraud", sessionsEnded: 3 });

    // Every session is gone: cookie and bearer token.
    expect((await p.client.req("GET", "/api/v1/auth/me")).status).toBe(401);
    expect((await second.req("GET", "/api/v1/auth/me")).status).toBe(401);
    const byToken = await app.inject({ method: "GET", url: "/api/v1/auth/me", headers: { authorization: `Bearer ${bearer}` } });
    expect(byToken.statusCode).toBe(401);

    const refused = (r: { status: number; body: { error: { code: string } } }) => {
      expect(r.status).toBe(403);
      expect(r.body.error.code).toBe("account_suspended");
    };
    const fresh = new Client(app);
    refused(await fresh.req("POST", "/api/v1/auth/login", { email: p.email, password: PASSWORD }));
    // Unused sign-in links made before the suspension are deleted with it.
    expect((await fresh.req("POST", "/api/v1/auth/magic", { code: pendingLink })).body.error.code).toBe("invalid_code");
    refused(await fresh.req("POST", "/api/v1/auth/magic", { code: await createOneTimeCode(p.user.id, "login", 15) }));
    refused(await fresh.req("POST", "/api/v1/auth/telegram", { initData: miniApp(telegramId) }));
    expect(await answerLoginRequest(started.requestId, await userForTelegram({ id: telegramId, first_name: "Aziz" }), true)).toBe(true);
    refused(await confirm.req("POST", "/api/v1/auth/telegram/poll", { requestId: started.requestId, pollToken: started.pollToken }));
    expect((await fresh.req("POST", "/api/v1/auth/phone/start", { phone: "+998901112233" })).status).toBe(202);
    const code = /(\d{6})/.exec(sms.at(-1)!.text)![1]!;
    refused(await fresh.req("POST", "/api/v1/auth/phone/verify", { phone: "+998901112233", code }));
    // Google returns to the web app with the code instead of a session.
    const jar: string[] = [];
    const start = await app.inject({ method: "GET", url: "/api/v1/auth/google/start" });
    for (const c of [start.headers["set-cookie"]].flat()) if (c) jar.push(String(c).split(";")[0]!);
    const state = new URL(String(start.headers.location)).searchParams.get("state")!;
    const back = await app.inject({
      method: "GET",
      url: `/api/v1/auth/google/callback?code=abc&state=${encodeURIComponent(state)}`,
      headers: { cookie: jar.join("; ") },
    });
    expect(new URL(String(back.headers.location)).searchParams.get("code")).toBe("account_suspended");
    expect(String(back.headers["set-cookie"] ?? "")).not.toMatch(/session=[^;]/);
    expect(await db.$count(sessions, eq(sessions.userId, p.user.id))).toBe(0);

    // The admin sees it in the account's detail.
    const detail = await admin.client.req("GET", `${A}/users/${p.user.id}/detail`);
    expect(detail.body.account).toMatchObject({ status: "suspended", suspendedReason: "fraud" });
    const audit = await admin.client.req("GET", `${A}/audit`);
    expect(audit.body.items.find((i: { type: string }) => i.type === "admin.user_suspension").details).toEqual({
      suspended: true,
      reason: "fraud",
    });

    // Restored: signing in works again.
    const back2 = await admin.client.req("POST", `${A}/users/${p.user.id}/suspension`, { suspended: false });
    expect(back2.body).toEqual({ status: "active", suspendedReason: null, sessionsEnded: 0 });
    expect((await fresh.req("POST", "/api/v1/auth/login", { email: p.email, password: PASSWORD })).status).toBe(200);
  });

  it("returns scheduled sends to review and stops notifications", async () => {
    const admin = await account("admin");
    const { userId, vacancyId } = await candidateWithMatch(app);
    const [scheduled] = await db
      .insert(applications)
      .values({
        userId,
        vacancyId,
        channel: "email",
        target: "hr@anorbank.uz",
        status: "approved",
        language: "uz",
        sendAt: new Date(Date.now() + 60_000),
      })
      .returning();
    await admin.client.req("POST", `${A}/users/${userId}/suspension`, { suspended: true, reason: "spam" });
    const after = await db.query.applications.findFirst({ where: eq(applications.id, scheduled!.id) });
    expect(after).toMatchObject({ status: "prepared", sendAt: null });
    expect(await notify(userId, { kind: "weekly_report", matched: 1, applied: 0, responses: 0, interviews: 0 })).toBeNull();
  });

  it("the bot answers a suspended person once and does nothing else", async () => {
    const admin = await account("admin");
    const p = await person();
    await admin.client.req("POST", `${A}/users/${p.user.id}/suspension`, { suspended: true, reason: "abuse" });
    const sent: Array<Record<string, unknown>> = [];
    const bot = createBot();
    bot.botInfo = {
      id: 123456,
      is_bot: true,
      first_name: "ISH",
      username: "ish_test_bot",
      can_join_groups: false,
      can_read_all_group_messages: false,
      supports_inline_queries: false,
      can_connect_to_business: false,
      has_main_web_app: false,
    } as typeof bot.botInfo;
    bot.api.config.use(async (_prev, method, payload) => {
      sent.push({ method, ...(payload as Record<string, unknown>) });
      return { ok: true, result: { message_id: 1, date: 0, chat: { id: 1, type: "private" } } } as never;
    });
    const from = { id: telegramId, is_bot: false, first_name: "Aziz", language_code: "en" };
    const update = (text: string, id: number) => ({
      update_id: id,
      message: {
        message_id: id,
        date: Math.floor(Date.now() / 1000),
        chat: { id: telegramId, type: "private" as const, first_name: "Aziz" },
        from,
        text,
        ...(text.startsWith("/") ? { entities: [{ type: "bot_command" as const, offset: 0, length: text.split(" ")[0]!.length }] } : {}),
      },
    });
    await bot.handleUpdate(update("/login", 1));
    await bot.handleUpdate(update("/feed", 2));
    await bot.handleUpdate(update("Sotuvchi kerak, maosh 5 mln", 3));
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      method: "sendMessage",
      text: "Your account is suspended. If you think this is a mistake, contact support.",
    });
  });
});
