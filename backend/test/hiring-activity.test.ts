/** HIRING_PLAN.md H1: the vacancy page's numbers, opens and link opens, `answered_at` (D19) and the activity purge. */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { setAiProvider } from "../src/ai/index.js";
import { config } from "../src/config.js";
import { db, sqlClient } from "../src/db/client.js";
import {
  applications,
  events,
  matches,
  postings,
  submissions,
  users,
  vacancyLinkOpens,
  vacancyViews,
  type SubmissionStage,
} from "../src/db/schema.js";
import type { App } from "../src/http/server.js";
import { stopQueue } from "../src/jobs/queue.js";
import { localDay, purgeActivity } from "../src/modules/employers/activity.js";
import { clearReplyDaysCache, replyDays } from "../src/modules/employers/company-card.js";
import { createInvite } from "../src/modules/employers/invites.js";
import { runApplicantMaintenance } from "../src/modules/employers/maintenance.js";
import { changeStage } from "../src/modules/employers/submissions.js";
import { Client, newApp, resetDb } from "./helpers.js";

let app: App;
beforeAll(async () => {
  app = await newApp();
});
beforeEach(async () => {
  config.EMPLOYER_SIDE = "on";
  config.EMPLOYER_REVIEW_UNVERIFIED = true;
  setAiProvider(null);
  clearReplyDaysCache();
  await resetDb();
});
afterAll(async () => {
  config.EMPLOYER_SIDE = "off";
  await app.close();
  await stopQueue();
  await sqlClient.end();
});

const E = "/api/v1/employer";
const DAY = 86_400_000;
const HOUR = 3_600_000;

const CONTENT = {
  title: "Buxgalter",
  description: "Oila Market do‘konlar tarmog‘iga tajribali buxgalter kerak. Birlamchi hujjatlar, 1C da hisob yuritish va oylik hisobotlar.",
  responsibilities: ["1C da hisob yuritish"],
  mustHaves: ["2 yil tajriba"],
  skills: ["1C", "Excel"],
  salaryMin: 7_000_000,
  salaryMax: 9_000_000,
  salaryCurrency: "UZS",
  salaryPeriod: "month",
  city: "Toshkent",
  workFormat: "office",
  extraContacts: [{ type: "phone", value: "+998901234567" }],
};

async function account(role: "candidate" | "admin" = "candidate") {
  const client = new Client(app);
  const email = `${randomUUID()}@example.com`;
  const res = await client.req("POST", "/api/v1/auth/register", { email, password: "Hiring-activity-test-42!", locale: "en" });
  expect(res.status).toBe(201);
  const [user] = await db.update(users).set({ role }).where(eq(users.email, email)).returning();
  return { client, user: user! };
}

/** A verified company with one live posting. */
async function employer(name = "Oila Market") {
  const owner = await account();
  const r = await owner.client.req("POST", `${E}/companies`, { name, kind: "company", city: "toshkent" });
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

async function person() {
  const [u] = await db
    .insert(users)
    .values({ email: `${randomUUID()}@example.com` })
    .returning();
  return u!;
}

/** An applicant written directly: the counts read only stages and times. */
async function applicant(
  emp: Employer,
  opts: { stage?: SubmissionStage; daysAgo?: number; answeredAfterDays?: number | null } = {},
): Promise<string> {
  const u = await person();
  const [a] = await db
    .insert(applications)
    .values({ userId: u.id, vacancyId: emp.vacancyId, channel: "platform", target: "", language: "uz", status: "submitted" })
    .returning();
  const deliveredAt = new Date(Date.now() - (opts.daysAgo ?? 0) * DAY);
  const answered = opts.answeredAfterDays ?? null;
  const [row] = await db
    .insert(submissions)
    .values({
      applicationId: a!.id,
      vacancyId: emp.vacancyId,
      companyId: emp.companyId,
      postingId: emp.postingId,
      candidateUserId: u.id,
      stage: opts.stage ?? "new",
      deliveredAt,
      answeredAt: answered === null ? null : new Date(deliveredAt.getTime() + answered * DAY + HOUR),
      snapshot: {
        fullName: "Some Person",
        headline: null,
        language: "uz",
        cv: {
          fullName: "Some Person",
          headline: null,
          contacts: [],
          summary: null,
          experience: [],
          education: [],
          skills: [],
          languages: [],
          certificates: [],
        },
        message: null,
        coverage: { skills: { mentioned: [], notMentioned: [] }, languages: { mentioned: [], notMentioned: [] } },
      } as never,
    })
    .returning();
  return row!.id;
}

const listCounts = async (emp: Employer) => {
  const r = await emp.client.req("GET", `${emp.base}/postings`);
  expect(r.status).toBe(200);
  return r.body.items.find((p: { id: string }) => p.id === emp.postingId).counts;
};
const pub = (id: string, client = new Client(app)) => client.req("GET", `/api/v1/public/vacancies/${id}`);

describe("counts on each posting", () => {
  it("counts applicants, new, waiting after three days and every stage, without withdrawn ones", async () => {
    const emp = await employer();
    await applicant(emp, { stage: "new", daysAgo: 2 });
    await applicant(emp, { stage: "viewed", daysAgo: 4 });
    await applicant(emp, { stage: "new", daysAgo: 3.1 });
    await applicant(emp, { stage: "shortlisted", daysAgo: 10 });
    await applicant(emp, { stage: "interview", daysAgo: 6, answeredAfterDays: 1 });
    await applicant(emp, { stage: "withdrawn", daysAgo: 5 });
    const c = await listCounts(emp);
    expect(c).toMatchObject({
      applicants: 5,
      new: 3,
      waiting: 2,
      byStage: { new: 2, viewed: 1, shortlisted: 1, interview: 1, withdrawn: 1, contacted: 0, offer: 0, hired: 0, rejected: 0 },
      openedBy: 0,
      linkOpens: 0,
      // 5 applicants is enough for the share; 1 answered is not enough for a time.
      answeredShare: 0.2,
      medianAnswerDays: null,
    });
    expect(c.daysLeft).toBeGreaterThan(25);
    expect(Object.keys(c).sort()).toEqual(
      [
        "answeredShare",
        "applicants",
        "byStage",
        "daysLeft",
        "linkOpens",
        "medianAnswerDays",
        "new",
        "openedBy",
        "suggestedTo",
        "waiting",
      ].sort(),
    );
  });

  it("hides the answer share below 5 applicants and the answer time below 5 answered", async () => {
    const emp = await employer();
    for (const days of [1, 2, 2, 4]) await applicant(emp, { stage: "contacted", daysAgo: 10, answeredAfterDays: days });
    // A withdrawn person's answer counts nowhere.
    await applicant(emp, { stage: "withdrawn", daysAgo: 10, answeredAfterDays: 0 });
    expect(await listCounts(emp)).toMatchObject({ applicants: 4, answeredShare: null, medianAnswerDays: null });
    await applicant(emp, { stage: "rejected", daysAgo: 20, answeredAfterDays: 9 });
    // 1, 2, 2, 4, 9 → median 2 whole days.
    expect(await listCounts(emp)).toMatchObject({ applicants: 5, answeredShare: 1, medianAnswerDays: 2 });
  });

  it("shows suggestedTo only from 10 people, rounded down to tens", async () => {
    const emp = await employer();
    const suggest = async (n: number, score = 60) => {
      for (let i = 0; i < n; i++) {
        const u = await person();
        await db.insert(matches).values({ userId: u.id, vacancyId: emp.vacancyId, score, level: "good" });
      }
    };
    await suggest(9);
    // Below the feed's shortlist rule: never counted.
    await suggest(5, 10);
    expect((await listCounts(emp)).suggestedTo).toBeNull();
    await suggest(4);
    expect((await listCounts(emp)).suggestedTo).toBe(10);
    // A vacancy that is no longer live is suggested to no one.
    await emp.client.req("POST", `${emp.base}/postings/${emp.postingId}/close`, { reason: "filled" });
    expect(await listCounts(emp)).toMatchObject({ suggestedTo: null, daysLeft: null });
  });

  it("gives drafts zero counts and no days left", async () => {
    const emp = await employer();
    const d = await emp.client.req("POST", `${emp.base}/postings`, { content: { title: "Draft" } });
    const r = await emp.client.req("GET", `${emp.base}/postings`);
    const draft = r.body.items.find((p: { id: string }) => p.id === d.body.posting.id);
    expect(draft.counts).toMatchObject({ applicants: 0, new: 0, waiting: 0, suggestedTo: null, openedBy: 0, linkOpens: 0, daysLeft: null });
  });

  it("returns one posting's counts with 30 days of opens, link opens and applications", async () => {
    const emp = await employer();
    await applicant(emp, { daysAgo: 0 });
    await applicant(emp, { daysAgo: 2 });
    await applicant(emp, { daysAgo: 40 });
    const reader = await account();
    expect((await reader.client.req("GET", `/api/v1/vacancies/${emp.vacancyId}`)).status).toBe(200);
    expect((await pub(emp.vacancyId)).status).toBe(200);
    const r = await emp.client.req("GET", `${emp.base}/postings/${emp.postingId}`);
    expect(r.status).toBe(200);
    expect(r.body.posting.id).toBe(emp.postingId);
    expect(r.body.counts).toMatchObject({ applicants: 3, openedBy: 1, linkOpens: 1 });
    expect(r.body.series).toHaveLength(30);
    const today = r.body.series.at(-1);
    expect(today).toEqual({ day: localDay(new Date()), opens: 1, linkOpens: 1, applied: 1 });
    expect(r.body.series.at(-3).applied).toBe(1);
    expect(r.body.series.reduce((sum: number, d: { applied: number }) => sum + d.applied, 0)).toBe(2);
  });

  it("filters a posting's applicants by one exact stage for the pipeline strip", async () => {
    const emp = await employer();
    const contacted = await applicant(emp, { stage: "contacted", answeredAfterDays: 0 });
    await applicant(emp, { stage: "shortlisted" });
    const r = await emp.client.req("GET", `${emp.base}/postings/${emp.postingId}/submissions?exact=contacted`);
    expect(r.status).toBe(200);
    expect(r.body.items.map((s: { id: string }) => s.id)).toEqual([contacted]);
    expect(r.body.total).toBe(1);
    // The group pills still count every applicant.
    expect(r.body.counts).toMatchObject({ all: 2, shortlisted: 2 });
  });

  it("answers 404 to another company, for the list row and the posting", async () => {
    const emp = await employer();
    const other = await employer("Other Shop");
    expect((await other.client.req("GET", `${other.base}/postings/${emp.postingId}`)).status).toBe(404);
    expect((await other.client.req("GET", `${emp.base}/postings/${emp.postingId}`)).status).toBe(404);
    expect((await other.client.req("GET", `${emp.base}/postings`)).status).toBe(404);
    const mine = await other.client.req("GET", `${other.base}/postings`);
    expect(mine.body.items.map((p: { id: string }) => p.id)).toEqual([other.postingId]);
  });

  it("returns nothing about the candidates' accounts", async () => {
    const emp = await employer();
    await applicant(emp);
    const one = await emp.client.req("GET", `${emp.base}/postings/${emp.postingId}`);
    const list = await emp.client.req("GET", `${emp.base}/postings`);
    for (const body of [one.body, list.body]) {
      const text = JSON.stringify(body);
      expect(text).not.toContain("candidateUserId");
      expect(text).not.toContain("@example.com");
    }
  });
});

describe("opens", () => {
  it("counts a signed-in open once per person, never members or admins", async () => {
    const emp = await employer();
    const reader = await account();
    const admin = await account("admin");
    for (let i = 0; i < 3; i++) await reader.client.req("GET", `/api/v1/vacancies/${emp.vacancyId}`);
    expect((await emp.client.req("GET", `/api/v1/vacancies/${emp.vacancyId}`)).status).toBe(200);
    await admin.client.req("GET", `/api/v1/vacancies/${emp.vacancyId}`);
    const rows = await db.select().from(vacancyViews);
    expect(rows.map((r) => r.userId)).toEqual([reader.user.id]);
    expect((await listCounts(emp)).openedBy).toBe(1);
  });

  it("counts nothing for collected vacancies", async () => {
    const emp = await employer();
    const reader = await account();
    // A collected vacancy has no company.
    await db.execute(sql`update vacancies set company_id = null where id = ${emp.vacancyId}`);
    await reader.client.req("GET", `/api/v1/vacancies/${emp.vacancyId}`);
    expect(await db.select().from(vacancyViews)).toEqual([]);
  });

  it("counts a link open only when the page answers 200, and not for members or admins", async () => {
    const emp = await employer();
    const admin = await account("admin");
    expect((await pub(emp.vacancyId)).status).toBe(200);
    expect((await pub(emp.vacancyId)).status).toBe(200);
    expect((await pub(emp.vacancyId, emp.client)).status).toBe(200);
    expect((await pub(emp.vacancyId, admin.client)).status).toBe(200);
    expect((await listCounts(emp)).linkOpens).toBe(2);
    const [row] = await db.select().from(vacancyLinkOpens);
    expect(row).toMatchObject({ vacancyId: emp.vacancyId, day: localDay(new Date()), count: 2 });

    await emp.client.req("POST", `${emp.base}/postings/${emp.postingId}/pause`);
    expect((await pub(emp.vacancyId)).status).toBe(404);
    await emp.client.req("POST", `${emp.base}/postings/${emp.postingId}/close`, { reason: "filled" });
    expect((await pub(emp.vacancyId)).status).toBe(410);
    expect((await listCounts(emp)).linkOpens).toBe(2);
  });

  it("never fails the page when recording fails", async () => {
    const emp = await employer();
    const reader = await account();
    const spy = vi.spyOn(db, "execute").mockRejectedValueOnce(new Error("database busy"));
    expect((await pub(emp.vacancyId)).status).toBe(200);
    spy.mockRejectedValueOnce(new Error("database busy"));
    expect((await reader.client.req("GET", `/api/v1/vacancies/${emp.vacancyId}`)).status).toBe(200);
    spy.mockRestore();
    expect(await db.select().from(vacancyLinkOpens)).toEqual([]);
  });

  it("shows openedBy and a hidden suggestedTo on the Overview", async () => {
    const emp = await employer();
    const reader = await account();
    await reader.client.req("GET", `/api/v1/vacancies/${emp.vacancyId}`);
    const r = await emp.client.req("GET", `${emp.base}/overview`);
    expect(r.body.funnel7d).toMatchObject({ suggestedTo: null, openedBy: 1 });
    expect(r.body.funnel7d).not.toHaveProperty("shown");
  });
});

describe("answered_at (D19)", () => {
  const load = async (id: string) => (await db.query.submissions.findFirst({ where: eq(submissions.id, id) }))!;

  it("is set the first time a change reaches the candidate, and only then", async () => {
    const emp = await employer();
    const id = await applicant(emp);
    let s = await changeStage(await load(id), "shortlisted", undefined, emp.user.id);
    expect(s.answeredAt).toBeNull();
    expect(s.firstActionAt).not.toBeNull();
    const first = new Date(Date.now() - HOUR);
    s = await changeStage(s, "contacted", undefined, emp.user.id, first);
    expect(s.answeredAt).toEqual(first);
    s = await changeStage(s, "interview", undefined, emp.user.id);
    expect(s.answeredAt).toEqual(first);

    for (const stage of ["offer", "hired", "rejected"] as const) {
      const other = await applicant(emp);
      const moved = await changeStage(await load(other), stage, stage === "rejected" ? "position_filled" : undefined, emp.user.id);
      expect(moved.answeredAt, stage).not.toBeNull();
    }
  });

  it("is set by an interview invitation", async () => {
    const emp = await employer();
    const id = await applicant(emp, { stage: "viewed" });
    await createInvite(
      await load(id),
      { startsAt: new Date(Date.now() + 2 * DAY), durationMinutes: 60, format: "online" } as never,
      emp.user.id,
    );
    expect((await load(id)).answeredAt).not.toBeNull();
  });

  it("drives the reply time on the company card", async () => {
    const emp = await employer();
    for (let i = 0; i < 5; i++) await applicant(emp, { stage: "contacted", daysAgo: 10, answeredAfterDays: 3 });
    // Shortlisted only: a first action, not an answer.
    for (let i = 0; i < 3; i++) {
      const id = await applicant(emp, { stage: "shortlisted", daysAgo: 10 });
      await db
        .update(submissions)
        .set({ firstActionAt: new Date(Date.now() - 9.9 * DAY) })
        .where(eq(submissions.id, id));
    }
    expect(await replyDays(emp.companyId)).toBe(3);
  });

  it("is filled for existing rows by the migration", async () => {
    const emp = await employer();
    const base = Date.now() - 20 * DAY;
    const fromEvent = await applicant(emp, { stage: "rejected", daysAgo: 20 });
    const fromInvite = await applicant(emp, { stage: "interview", daysAgo: 20 });
    const fromFirstAction = await applicant(emp, { stage: "offer", daysAgo: 20 });
    const shortlisted = await applicant(emp, { stage: "shortlisted", daysAgo: 20 });
    const firstAction = new Date(base + 5 * DAY);
    await db.update(submissions).set({ firstActionAt: firstAction });
    const event = (entityId: string, type: string, at: Date, to?: string) =>
      db.insert(events).values({ actor: "employer", type, entityType: "submission", entityId, data: to ? { to } : {}, createdAt: at });
    await event(fromEvent, "submission.stage_changed", new Date(base + 1 * DAY), "shortlisted");
    await event(fromEvent, "submission.stage_changed", new Date(base + 2 * DAY), "contacted");
    await event(fromEvent, "submission.stage_changed", new Date(base + 4 * DAY), "rejected");
    await event(fromInvite, "submission.invite_created", new Date(base + 3 * DAY));
    await event(shortlisted, "submission.stage_changed", new Date(base + 1 * DAY), "shortlisted");

    const migration = readFileSync(new URL("../src/db/migrations/0031_vacancy_activity.sql", import.meta.url), "utf8");
    const backfill = migration.split("--> statement-breakpoint").find((part) => part.includes('UPDATE "submissions"'))!;
    await db.execute(sql.raw(backfill));

    expect((await load(fromEvent)).answeredAt).toEqual(new Date(base + 2 * DAY));
    expect((await load(fromInvite)).answeredAt).toEqual(new Date(base + 3 * DAY));
    expect((await load(fromFirstAction)).answeredAt).toEqual(firstAction);
    expect((await load(shortlisted)).answeredAt).toBeNull();
  });
});

describe("purge", () => {
  it("removes views 90 days after the posting closed and link counts after 400 days", async () => {
    const emp = await employer();
    const reader = await account();
    await reader.client.req("GET", `/api/v1/vacancies/${emp.vacancyId}`);
    await db.insert(vacancyLinkOpens).values([
      { vacancyId: emp.vacancyId, day: localDay(new Date(Date.now() - 401 * DAY)), count: 3 },
      { vacancyId: emp.vacancyId, day: localDay(new Date(Date.now() - 399 * DAY)), count: 4 },
    ]);
    await emp.client.req("POST", `${emp.base}/postings/${emp.postingId}/close`, { reason: "filled" });
    await db
      .update(postings)
      .set({ updatedAt: new Date(Date.now() - 89 * DAY) })
      .where(eq(postings.id, emp.postingId));
    expect(await purgeActivity()).toEqual({ views: 0, linkOpens: 1 });
    expect((await db.select().from(vacancyViews)).length).toBe(1);
    await db
      .update(postings)
      .set({ updatedAt: new Date(Date.now() - 91 * DAY) })
      .where(eq(postings.id, emp.postingId));
    const run = await runApplicantMaintenance();
    expect(run.activityPurged).toEqual({ views: 1, linkOpens: 0 });
    const left = await db
      .select()
      .from(vacancyLinkOpens)
      .where(and(eq(vacancyLinkOpens.vacancyId, emp.vacancyId)));
    expect(left.map((r) => r.count)).toEqual([4]);
  });

  it("removes a person's views with their account", async () => {
    const emp = await employer();
    const reader = await account();
    await reader.client.req("GET", `/api/v1/vacancies/${emp.vacancyId}`);
    await db.delete(users).where(eq(users.id, reader.user.id));
    expect(await db.select().from(vacancyViews)).toEqual([]);
  });
});
