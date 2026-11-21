/**
 * Working as a team (HIRING_PLAN.md H12): the route × role matrix, what an interviewer sees, who hears about a
 * vacancy, the notes thread with mentions, its migration and its removal.
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { and, eq, sql, TransactionRollbackError } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.TELEGRAM_BOT_TOKEN = "123456:test-token";
  process.env.TELEGRAM_BOT_USERNAME = "ish_test_bot";
});
import { setAiProvider } from "../src/ai/index.js";
import { config } from "../src/config.js";
import { db, sqlClient } from "../src/db/client.js";
import {
  applications,
  companyMembers,
  events,
  interviewInvites,
  notifications,
  postings,
  submissionNotes,
  submissions,
  users,
  type CompanyRole,
} from "../src/db/schema.js";
import type { App } from "../src/http/server.js";
import { stopQueue } from "../src/jobs/queue.js";
import { needsYou } from "../src/modules/employers/brief.js";
import { resetCompanyQuotas } from "../src/modules/employers/company-rate.js";
import { sendEmployerInterviewReminders } from "../src/modules/employers/interviews.js";
import { runApplicantMaintenance } from "../src/modules/employers/maintenance.js";
import { notifyNewApplicant } from "../src/modules/employers/submission-notices.js";
import { withdrawSubmission } from "../src/modules/employers/submissions.js";
import { redactForInterviewer } from "../src/modules/employers/team.js";
import { botApi } from "../src/modules/notifications/telegram.js";
import { Client, newApp, resetDb } from "./helpers.js";

type Call = { method: string; payload: Record<string, unknown> };
const calls: Call[] = [];
let messageId = 100;

let app: App;
const saved = { web: config.WEB_APP_URL, retention: config.EMPLOYER_SNAPSHOT_RETENTION_DAYS };
beforeAll(async () => {
  app = await newApp();
  botApi()!.config.use(async (_prev, method, payload) => {
    calls.push({ method, payload: payload as Record<string, unknown> });
    const result =
      method === "sendMessage"
        ? { message_id: ++messageId, date: 0, chat: { id: Number((payload as { chat_id: unknown }).chat_id), type: "private" } }
        : true;
    return { ok: true, result } as never;
  });
});
beforeEach(async () => {
  config.EMPLOYER_SIDE = "on";
  config.EMPLOYER_SNAPSHOT_RETENTION_DAYS = 180;
  config.WEB_APP_URL = "https://app.example.uz";
  setAiProvider(null);
  resetCompanyQuotas();
  calls.length = 0;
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
const PASSWORD = "Hiring-team-test-42!";
let tgId = 950_000;

const CONTENT = {
  title: "Buxgalter",
  description: "Oila Market do‘konlar tarmog‘iga tajribali buxgalter kerak. Birlamchi hujjatlar, 1C da hisob yuritish va oylik hisobotlar.",
  responsibilities: ["1C da hisob yuritish"],
  mustHaves: ["1C va Excel", "Soliq hisobotlari"],
  salaryMin: 7_000_000,
  salaryMax: 9_000_000,
  salaryCurrency: "UZS",
  salaryPeriod: "month",
  city: "Toshkent",
  workFormat: "office",
  extraContacts: [{ type: "phone", value: "+998901234567" }],
};

/** A signed-in account with Telegram linked. */
async function account(name: string) {
  const client = new Client(app);
  const email = `${randomUUID()}@example.com`;
  expect((await client.req("POST", "/api/v1/auth/register", { email, password: PASSWORD, locale: "en" })).status).toBe(201);
  const telegramId = ++tgId;
  const [user] = await db.update(users).set({ displayName: name, telegramId, locale: "en" }).where(eq(users.email, email)).returning();
  return { client, user: user!, telegramId };
}

/** A verified company with one live vacancy. */
async function employer() {
  const owner = await account("Aziz Rahimov");
  const r = await owner.client.req("POST", `${E}/companies`, { name: "Oila Market", kind: "company", city: "toshkent" });
  expect(r.status).toBe(201);
  const companyId = r.body.company.id as string;
  await db.execute(sql`update companies set verification = 'verified', verified_at = now() where id = ${companyId}`);
  const base = `${E}/companies/${companyId}`;
  const d = await owner.client.req("POST", `${base}/postings`, { content: CONTENT });
  const p = await owner.client.req("POST", `${base}/postings/${d.body.posting.id}/publish`);
  expect(p.body.outcome).toBe("published");
  return { ...owner, companyId, base, postingId: d.body.posting.id as string, vacancyId: p.body.posting.vacancyId as string };
}
type Employer = Awaited<ReturnType<typeof employer>>;

async function member(emp: Employer, role: CompanyRole, name: string) {
  const m = await account(name);
  await db.insert(companyMembers).values({ companyId: emp.companyId, userId: m.user.id, role, notify: "instant" });
  return m;
}

async function applicant(emp: Employer, name = "Karimova Dilnoza") {
  const [u] = await db
    .insert(users)
    .values({ email: `${randomUUID()}@example.com` })
    .returning();
  const [a] = await db
    .insert(applications)
    .values({ userId: u!.id, vacancyId: emp.vacancyId, channel: "platform", target: "", language: "uz", status: "submitted" })
    .returning();
  const [row] = await db
    .insert(submissions)
    .values({
      applicationId: a!.id,
      vacancyId: emp.vacancyId,
      companyId: emp.companyId,
      postingId: emp.postingId,
      candidateUserId: u!.id,
      stage: "new",
      deliveredAt: new Date(),
      snapshot: {
        fullName: name,
        headline: "Buxgalter",
        language: "uz",
        cv: {
          fullName: name,
          headline: "Buxgalter",
          contacts: [
            { type: "phone", value: "+998901112233" },
            { type: "telegram", value: "@dilnoza_k" },
          ],
          summary: { text: "1C va Excel. Yozing: dilnoza@example.com yoki +998 90 111 22 33, t.me/dilnoza_k" },
          experience: [],
          education: [],
          skills: [],
          languages: [],
          certificates: [],
        },
        message: { subject: null, body: "Salom! Telegram: @dilnoza_k" },
        coverage: { skills: { mentioned: [], notMentioned: [] }, languages: { mentioned: [], notMentioned: [] } },
      } as never,
    })
    .returning();
  return { id: row!.id, applicationId: a!.id, userId: u!.id };
}

async function invite(submissionId: string, createdBy: string, interviewerIds: string[], startsAt = new Date(Date.now() + 90 * 60_000)) {
  const [row] = await db
    .insert(interviewInvites)
    .values({
      submissionId,
      createdBy,
      status: "accepted",
      startsAt,
      durationMinutes: 45,
      slots: [{ startsAt: startsAt.toISOString(), durationMinutes: 45 }],
      chosenSlot: 0,
      format: "in_person",
      location: "Chilonzor 5",
      interviewerIds,
    })
    .returning();
  return row!;
}

const kinds = async (userId: string, kind: string) =>
  db
    .select()
    .from(notifications)
    .where(and(eq(notifications.userId, userId), eq(notifications.kind, kind)));
const sentTo = (chatId: number) => calls.filter((c) => c.method === "sendMessage" && Number(c.payload.chat_id) === chatId);

describe("the route × role matrix", () => {
  it("lets each role do what its row says and refuses the rest", async () => {
    const emp = await employer();
    const recruiter = await member(emp, "recruiter", "Dilnoza Yusupova");
    const interviewer = await member(emp, "interviewer", "Bekzod Aliyev");
    const a = await applicant(emp);
    const s = `${emp.base}/submissions/${a.id}`;
    const p = `${emp.base}/postings/${emp.postingId}`;
    const deciding = [
      ["GET", `${emp.base}/overview`, undefined],
      ["GET", `${emp.base}/today`, undefined],
      ["GET", `${emp.base}/reports`, undefined],
      ["GET", `${emp.base}/postings`, undefined],
      ["GET", p, undefined],
      ["GET", `${p}/submissions`, undefined],
      ["GET", `${p}/submissions.csv`, undefined],
      ["GET", `${p}/activity`, undefined],
      ["PUT", `${p}/team`, { ownerUserId: null, team: [] }],
      ["POST", `${s}/stage`, { stage: "shortlisted" }],
      ["POST", `${emp.base}/submissions/bulk`, { ids: [a.id], stage: "shortlisted" }],
      ["PUT", `${s}/assignee`, { userId: null }],
      ["GET", `${s}/cv.pdf`, undefined],
      [
        "POST",
        `${s}/invites`,
        { format: "phone", slots: [{ startsAt: new Date(Date.now() + 86_400_000).toISOString(), durationMinutes: 30 }] },
      ],
      ["POST", `${s}/offers`, { amount: 1, currency: "UZS", period: "month", answerBy: "2099-01-01" }],
    ] as const;
    const owners = [
      ["POST", `${emp.base}/invites`, { role: "recruiter" }],
      ["PATCH", `${emp.base}/members/${recruiter.user.id}`, { role: "interviewer" }],
      ["DELETE", `${emp.base}/members/${emp.user.id}`, undefined],
    ] as const;
    for (const [method, url, body] of deciding) {
      const r = await interviewer.client.req(method, url, body);
      expect(r.status, `${method} ${url}`).toBe(403);
      expect(r.body.error.code).toBe("role_not_allowed");
      expect((await recruiter.client.req(method, url, body)).status, `recruiter ${method} ${url}`).not.toBe(403);
    }
    for (const [method, url, body] of owners) {
      for (const who of [interviewer, recruiter]) {
        const r = await who.client.req(method, url, body);
        expect(r.status, `${method} ${url}`).toBe(403);
        expect(r.body.error.code).toBe("owner_only");
      }
    }
    for (const url of [emp.base, `${emp.base}/members`, `${emp.base}/me/notifications`, `${emp.base}/submissions`]) {
      expect((await interviewer.client.req("GET", url)).status, url).toBe(200);
    }
    // Leaving is always allowed.
    expect((await interviewer.client.req("DELETE", `${emp.base}/members/${interviewer.user.id}`)).status).toBeLessThan(300);
  });

  it("invites and turns colleagues into interviewers", async () => {
    const emp = await employer();
    const created = await emp.client.req("POST", `${emp.base}/invites`, { role: "interviewer" });
    expect(created.status).toBe(201);
    const joiner = await account("Bekzod Aliyev");
    const code = new URL(created.body.url).searchParams.get("code")!;
    const joined = await joiner.client.req("POST", `${E}/invites/accept`, { code });
    expect(joined.status, JSON.stringify(joined.body)).toBe(200);
    const row = await db.query.companyMembers.findFirst({ where: eq(companyMembers.userId, joiner.user.id) });
    expect(row!.role).toBe("interviewer");
  });
});

describe("what an interviewer sees", () => {
  it("only the applicants assigned to them or on an interview they take part in, without contacts", async () => {
    const emp = await employer();
    const iv = await member(emp, "interviewer", "Bekzod Aliyev");
    const [a1, a2, a3] = [
      await applicant(emp, "Karimova Dilnoza"),
      await applicant(emp, "Toshmatov Ali"),
      await applicant(emp, "Rustamova Zarina"),
    ];
    const list = async (query = "") =>
      (await iv.client.req("GET", `${emp.base}/submissions${query}`)).body.items.map((i: { id: string }) => i.id);
    expect(await list()).toEqual([]);
    expect((await iv.client.req("GET", `${emp.base}/submissions/${a1.id}`)).status).toBe(404);

    const assigned = await emp.client.req("PUT", `${emp.base}/submissions/${a1.id}/assignee`, { userId: iv.user.id });
    expect(assigned.body).toEqual({ assigneeUserId: iv.user.id });
    expect(await list()).toEqual([a1.id]);
    expect(await list("?assigned=me")).toEqual([a1.id]);
    expect((await emp.client.req("GET", `${emp.base}/submissions?assigned=me`)).body.items).toEqual([]);
    expect((await emp.client.req("GET", `${emp.base}/submissions`)).body.items).toHaveLength(3);

    const detail = await iv.client.req("GET", `${emp.base}/submissions/${a1.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.submission).toMatchObject({
      fullName: "Karimova Dilnoza",
      contacts: [],
      seenBefore: [],
      original: null,
      assigneeUserId: iv.user.id,
    });
    expect(detail.body.submission.cv.contacts).toEqual([]);
    const text = JSON.stringify(detail.body);
    for (const secret of ["+998901112233", "@dilnoza_k", "dilnoza@example.com", "111 22 33", "t.me/"])
      expect(text, secret).not.toContain(secret);
    expect(text).toContain("1C va Excel");
    // An interviewer opening the applicant doesn't mark it viewed for the team.
    expect((await db.query.submissions.findFirst({ where: eq(submissions.id, a1.id) }))!.stage).toBe("new");

    for (const url of [`/submissions/${a2.id}`, `/submissions/${a2.id}/interviewing`]) {
      expect((await iv.client.req("GET", `${emp.base}${url}`)).status, url).toBe(404);
    }
    expect((await iv.client.req("POST", `${emp.base}/submissions/${a2.id}/notes`, { body: "x" })).status).toBe(404);

    // On an interview they take part in: visible while it is agreed, in their calendar, not once it is cancelled.
    const theirs = await invite(a2.id, emp.user.id, [iv.user.id]);
    const others = await invite(a3.id, emp.user.id, []);
    expect(await list()).toEqual(expect.arrayContaining([a1.id, a2.id]));
    expect(await list()).not.toContain(a3.id);
    const from = encodeURIComponent(new Date().toISOString());
    const to = encodeURIComponent(new Date(Date.now() + 86_400_000).toISOString());
    const calendar = (await iv.client.req("GET", `${emp.base}/interviews?from=${from}&to=${to}`)).body.interviews;
    expect(calendar.map((c: { invite: { id: string } }) => c.invite.id)).toEqual([theirs.id]);
    expect(calendar[0].invite.interviewerIds).toEqual([iv.user.id]);
    expect((await iv.client.req("GET", `${emp.base}/interviews/${others.id}/calendar.ics`)).status).toBe(404);
    expect((await iv.client.req("GET", `${emp.base}/interviews/${theirs.id}/calendar.ics`)).status).toBe(200);
    const interviewing = await iv.client.req("GET", `${emp.base}/submissions/${a2.id}/interviewing`);
    expect(interviewing.body.offers).toEqual([]);
    await db.update(interviewInvites).set({ status: "cancelled" }).where(eq(interviewInvites.id, theirs.id));
    expect(await list()).toEqual([a1.id]);

    // Setting interviewers on an invite, by owners and recruiters, for current members only.
    const set = await emp.client.req("PUT", `${emp.base}/submissions/${a3.id}/invites/${others.id}/interviewers`, {
      userIds: [iv.user.id],
    });
    expect(set.body.invite.interviewerIds).toEqual([iv.user.id]);
    expect(await list()).toContain(a3.id);
    const stranger = await emp.client.req("PUT", `${emp.base}/submissions/${a1.id}/assignee`, { userId: randomUUID() });
    expect(stranger).toMatchObject({ status: 400, body: { error: { code: "not_a_member" } } });

    // Leaving the company takes their assignments and interviewer places with it.
    expect((await emp.client.req("DELETE", `${emp.base}/members/${iv.user.id}`)).status).toBeLessThan(300);
    expect((await db.query.submissions.findFirst({ where: eq(submissions.id, a1.id) }))!.assigneeUserId).toBeNull();
    expect((await db.query.interviewInvites.findFirst({ where: eq(interviewInvites.id, others.id) }))!.interviewerIds).toEqual([]);
  });

  it("redacts contacts but keeps work links", () => {
    const { cv, message } = redactForInterviewer(
      {
        fullName: "Ali",
        headline: null,
        contacts: [{ type: "email", value: "ali@example.com" }],
        summary: { text: "Portfolio: https://github.com/ali — or write to ali@example.com, +998 90 123 45 67, @ali_dev" },
        experience: [],
        education: [],
        skills: [],
        languages: [],
        certificates: [],
        links: [
          { label: "GitHub", url: "https://github.com/ali" },
          { label: "Telegram", url: "https://t.me/ali_dev" },
        ],
      } as never,
      { subject: "Hi, @ali_dev", body: "wa.me/998901234567 or +7 916 123-45-67" },
    );
    const text = JSON.stringify({ cv, message });
    for (const secret of ["ali@example.com", "123 45 67", "@ali_dev", "t.me", "wa.me", "916"]) expect(text, secret).not.toContain(secret);
    expect(text).toContain("https://github.com/ali");
    expect(cv.contacts).toEqual([]);
  });
});

describe("who hears about a vacancy", () => {
  it("its owner and team, else every owner and recruiter; interviewers get reminders only", async () => {
    const emp = await employer();
    const mate = await member(emp, "recruiter", "Dilnoza Yusupova");
    const iv = await member(emp, "interviewer", "Bekzod Aliyev");
    const ref = (id: string) => ({ companyId: emp.companyId, postingId: emp.postingId, submissionId: id, title: "Buxgalter" });

    // New vacancies are owned by whoever made them.
    expect((await db.query.postings.findFirst({ where: eq(postings.id, emp.postingId) }))!.ownerUserId).toBe(emp.user.id);
    const refused = await emp.client.req("PUT", `${emp.base}/postings/${emp.postingId}/team`, { ownerUserId: null, team: [iv.user.id] });
    expect(refused).toMatchObject({ status: 400, body: { error: { code: "not_a_decider" } } });
    const team = await emp.client.req("PUT", `${emp.base}/postings/${emp.postingId}/team`, { ownerUserId: mate.user.id, team: [] });
    expect(team.body).toEqual({ ownerUserId: mate.user.id, team: [] });

    const a1 = await applicant(emp);
    await notifyNewApplicant(ref(a1.id));
    expect(await kinds(mate.user.id, "employer_new_applicant")).toHaveLength(1);
    expect(await kinds(emp.user.id, "employer_new_applicant")).toHaveLength(0);
    expect(await kinds(iv.user.id, "employer_new_applicant")).toHaveLength(0);

    // The brief counts only the member's own vacancies; the Overview stays company-wide.
    expect((await needsYou(emp.companyId, mate.user.id, new Date(), { ownVacancies: true })).newApplicants).toBe(1);
    expect((await needsYou(emp.companyId, emp.user.id, new Date(), { ownVacancies: true })).newApplicants).toBe(0);
    expect((await needsYou(emp.companyId, emp.user.id)).newApplicants).toBe(1);

    // The owner becomes an interviewer: the vacancy falls back to every owner and recruiter.
    expect((await emp.client.req("PATCH", `${emp.base}/members/${mate.user.id}`, { role: "interviewer" })).status).toBe(200);
    expect((await db.query.postings.findFirst({ where: eq(postings.id, emp.postingId) }))!.ownerUserId).toBeNull();
    const a2 = await applicant(emp, "Toshmatov Ali");
    await notifyNewApplicant(ref(a2.id));
    expect(await kinds(emp.user.id, "employer_new_applicant")).toHaveLength(1);
    expect(await kinds(mate.user.id, "employer_new_applicant")).toHaveLength(1);

    // An interview reminder reaches the arranger and the interviewers.
    await invite(a2.id, emp.user.id, [iv.user.id]);
    expect(await sendEmployerInterviewReminders()).toEqual({ reminders: 1, outcomes: 0 });
    expect(await kinds(emp.user.id, "employer_interview_reminder")).toHaveLength(1);
    expect(await kinds(iv.user.id, "employer_interview_reminder")).toHaveLength(1);
    expect(await kinds(mate.user.id, "employer_interview_reminder")).toHaveLength(0);
  });
});

describe("the notes thread", () => {
  it("mentions colleagues who can open the applicant, tells them without the note, and only the author deletes", async () => {
    const emp = await employer();
    const mate = await member(emp, "recruiter", "Dilnoza Yusupova");
    const iv = await member(emp, "interviewer", "Bekzod Aliyev");
    const a = await applicant(emp);
    const url = `${emp.base}/submissions/${a.id}/notes`;

    expect((await emp.client.req("POST", url, { body: "   " })).body.error.code).toBe("note_empty");
    const notAllowed = await emp.client.req("POST", url, { body: "Bekzod, look", mentions: [iv.user.id] });
    expect(notAllowed).toMatchObject({ status: 400, body: { error: { code: "mention_not_allowed" } } });
    expect((await emp.client.req("POST", url, { body: "x", mentions: [randomUUID()] })).status).toBe(400);

    const added = await emp.client.req("POST", url, { body: "Strong on 1C — please call her", mentions: [mate.user.id, emp.user.id] });
    expect(added.status).toBe(201);
    expect(added.body.notes).toEqual([
      expect.objectContaining({
        authorName: "Aziz Rahimov",
        mine: true,
        body: "Strong on 1C — please call her",
        mentions: [{ userId: mate.user.id, name: "Dilnoza Yusupova" }],
      }),
    ]);
    const [told] = await kinds(mate.user.id, "employer_mention");
    expect(JSON.stringify(told!.data)).not.toContain("Strong on 1C");
    expect(JSON.stringify(told!.data)).not.toContain("Karimova");
    expect(await kinds(emp.user.id, "employer_mention")).toHaveLength(0);
    const [sent] = sentTo(mate.telegramId).filter((c) => String(c.payload.text).includes("mentioned"));
    expect(String(sent!.payload.text)).toBe('Aziz Rahimov mentioned you in a note about Karimova Dilnoza for "Buxgalter".');

    // Once assigned, the interviewer can be mentioned, reads the thread and writes in it.
    await emp.client.req("PUT", `${emp.base}/submissions/${a.id}/assignee`, { userId: iv.user.id });
    expect((await emp.client.req("POST", url, { body: "Bekzod, interview her", mentions: [iv.user.id] })).status).toBe(201);
    const reply = await iv.client.req("POST", url, { body: "Done, she is good" });
    expect(reply.body.notes.map((n: { mine: boolean }) => n.mine)).toEqual([false, false, true]);

    const first = added.body.notes[0].id as string;
    expect((await mate.client.req("DELETE", `${url}/${first}`)).status).toBe(404);
    const left = await emp.client.req("DELETE", `${url}/${first}`);
    expect(left.body.notes).toHaveLength(2);

    // The vacancy's activity names what was done, never the note.
    const activity = (await emp.client.req("GET", `${emp.base}/postings/${emp.postingId}/activity`)).body.activity;
    expect(activity.map((x: { type: string }) => x.type)).toEqual(
      expect.arrayContaining(["submission.note_added", "submission.assigned", "posting.created"]),
    );
    expect(activity.find((x: { type: string }) => x.type === "submission.assigned")).toMatchObject({
      byName: "Aziz Rahimov",
      fullName: "Karimova Dilnoza",
    });
    expect(JSON.stringify(activity)).not.toContain("interview her");
    expect(JSON.stringify(await db.select().from(events))).not.toContain("interview her");
  });

  it("goes with the applicant: at withdrawal and at the retention purge", async () => {
    const emp = await employer();
    const [a1, a2] = [await applicant(emp), await applicant(emp, "Toshmatov Ali")];
    for (const a of [a1, a2]) {
      expect((await emp.client.req("POST", `${emp.base}/submissions/${a.id}/notes`, { body: "Call Monday" })).status).toBe(201);
    }
    const left = async (id: string) => (await db.select().from(submissionNotes).where(eq(submissionNotes.submissionId, id))).length;
    await withdrawSubmission(a1.applicationId);
    expect(await left(a1.id)).toBe(0);
    expect(await left(a2.id)).toBe(1);
    expect((await emp.client.req("POST", `${emp.base}/submissions/${a1.id}/notes`, { body: "late" })).status).toBe(409);

    await db
      .update(postings)
      .set({ status: "closed", closedReason: "filled", updatedAt: new Date(Date.now() - 181 * 86_400_000) })
      .where(eq(postings.id, emp.postingId));
    expect((await runApplicantMaintenance()).purged).toBeGreaterThanOrEqual(1);
    expect(await left(a2.id)).toBe(0);
  });

  it("migrates the old shared notes into the thread (0040)", async () => {
    const emp = await employer();
    const mate = await member(emp, "recruiter", "Dilnoza Yusupova");
    const [a1, a2, gone] = [await applicant(emp), await applicant(emp, "Toshmatov Ali"), await applicant(emp, "Rustamova Zarina")];
    const migration = readFileSync(new URL("../src/db/migrations/0040_h12_team.sql", import.meta.url), "utf8");
    const insert = migration.slice(migration.indexOf('INSERT INTO "submission_notes"'));
    const saved = new Date("2026-10-01T09:00:00Z");
    // Run in a transaction that is rolled back, so the old column never outlives the test.
    let rows: (typeof submissionNotes.$inferSelect)[] = [];
    await db
      .transaction(async (tx) => {
        await tx.execute(sql.raw(`alter table submissions add column internal_notes text`));
        await tx.execute(sql`update submissions set internal_notes = ${"  Strong on 1C  "} where id = ${a1.id}`);
        await tx.execute(sql`update submissions set internal_notes = ${"Call back"} where id = ${a2.id}`);
        await tx.execute(sql`update submissions set internal_notes = ${"old"}, snapshot = null where id = ${gone.id}`);
        await tx.insert(events).values({
          userId: mate.user.id,
          actor: "employer",
          type: "submission.notes_updated",
          entityType: "submission",
          entityId: a1.id,
          data: { companyId: emp.companyId },
          createdAt: saved,
        });
        await tx.execute(sql.raw(insert));
        rows = await tx.select().from(submissionNotes);
        tx.rollback();
      })
      .catch((e: unknown) => {
        if (!(e instanceof TransactionRollbackError)) throw e;
      });
    expect(rows).toHaveLength(2);
    const first = rows.find((r) => r.submissionId === a1.id)!;
    expect(first).toMatchObject({ body: "Strong on 1C", authorId: mate.user.id, companyId: emp.companyId, mentions: [] });
    expect(first.createdAt.toISOString()).toBe(saved.toISOString());
    expect(rows.find((r) => r.submissionId === a2.id)).toMatchObject({ body: "Call back", authorId: null });
  });
});
