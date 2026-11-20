/**
 * HIRING_PLAN.md H4 — answering everyone: many at once, closing that answers the people waiting, the 14-day rule,
 * ready messages and review mode's queue. Fake providers only; never a real model.
 */
import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setAiProvider, type AiProvider } from "../src/ai/index.js";
import type { GenerateObjectRequest } from "../src/ai/types.js";
import { config } from "../src/config.js";
import { db, sqlClient } from "../src/db/client.js";
import {
  applicantReviews,
  applications,
  events,
  interviewInvites,
  notifications,
  postings,
  submissions,
  users,
  type ApplicationStatus,
  type ReviewBand,
  type SubmissionStage,
} from "../src/db/schema.js";
import type { App } from "../src/http/server.js";
import { stopQueue } from "../src/jobs/queue.js";
import { draftProblems, templateMessage } from "../src/modules/employers/assistant/message.js";
import { CLOSE_WAITING_AFTER_DAYS, closeWaitingApplicants } from "../src/modules/employers/closing.js";
import { resetCompanyQuotas } from "../src/modules/employers/company-rate.js";
import { runApplicantMaintenance, runEmployerMaintenance } from "../src/modules/employers/maintenance.js";
import { EXTEND_GRACE_DAYS } from "../src/modules/employers/publish.js";
import { Client, newApp, resetDb } from "./helpers.js";

let app: App;
const saved = { ai: config.EMPLOYER_AI };
beforeAll(async () => {
  app = await newApp();
});
beforeEach(async () => {
  config.EMPLOYER_SIDE = "on";
  config.EMPLOYER_REVIEW_UNVERIFIED = true;
  config.EMPLOYER_AI = "off";
  setAiProvider(null);
  resetCompanyQuotas();
  await resetDb();
});
afterAll(async () => {
  config.EMPLOYER_SIDE = "off";
  config.EMPLOYER_AI = saved.ai;
  setAiProvider(null);
  await app.close();
  await stopQueue();
  await sqlClient.end();
});

const E = "/api/v1/employer";
const DAY = 86_400_000;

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

async function employer(name = "Oila Market") {
  const client = new Client(app);
  const email = `${randomUUID()}@example.com`;
  expect((await client.req("POST", "/api/v1/auth/register", { email, password: "Hiring-answer-test-42!", locale: "en" })).status).toBe(201);
  const r = await client.req("POST", `${E}/companies`, { name, kind: "company", city: "toshkent" });
  expect(r.status).toBe(201);
  const companyId = r.body.company.id as string;
  await db.execute(sql`update companies set verification = 'verified', verified_at = now() where id = ${companyId}`);
  const base = `${E}/companies/${companyId}`;
  const d = await client.req("POST", `${base}/postings`, { content: CONTENT });
  const p = await client.req("POST", `${base}/postings/${d.body.posting.id}/publish`);
  expect(p.body.outcome).toBe("published");
  return { client, companyId, base, postingId: d.body.posting.id as string, vacancyId: p.body.posting.vacancyId as string };
}
type Employer = Awaited<ReturnType<typeof employer>>;

const APP_STATUS: Partial<Record<SubmissionStage, ApplicationStatus>> = {
  viewed: "viewed",
  shortlisted: "viewed",
  contacted: "responded",
  interview: "interview",
  offer: "offer",
};

async function applicant(
  emp: Employer,
  opts: { stage?: SubmissionStage; daysAgo?: number; name?: string; language?: "uz" | "uz_cyrl" | "ru" | "en" } = {},
) {
  const stage = opts.stage ?? "new";
  const [u] = await db
    .insert(users)
    .values({ email: `${randomUUID()}@example.com` })
    .returning();
  const [a] = await db
    .insert(applications)
    .values({
      userId: u!.id,
      vacancyId: emp.vacancyId,
      channel: "platform",
      target: "",
      language: "uz",
      status: APP_STATUS[stage] ?? "submitted",
    })
    .returning();
  const name = opts.name ?? "Dilnoza Karimova";
  const [row] = await db
    .insert(submissions)
    .values({
      applicationId: a!.id,
      vacancyId: emp.vacancyId,
      companyId: emp.companyId,
      postingId: emp.postingId,
      candidateUserId: u!.id,
      stage,
      deliveredAt: new Date(Date.now() - (opts.daysAgo ?? 0) * DAY),
      snapshot: {
        fullName: name,
        headline: "Buxgalter",
        language: opts.language ?? "uz",
        cv: {
          fullName: name,
          headline: "Buxgalter",
          contacts: [
            { type: "phone", value: "+998901112233" },
            { type: "telegram", value: "@dilnoza_k" },
          ],
          summary: { text: "1C va Excel dasturlarida ishlayman. Soliq hisobotlarini topshirganman." },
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
  return { id: row!.id, applicationId: a!.id, userId: u!.id };
}

const stageOf = async (id: string) => (await db.query.submissions.findFirst({ where: eq(submissions.id, id) }))!;
const statusOf = async (applicationId: string) =>
  (await db.query.applications.findFirst({ where: eq(applications.id, applicationId) }))!.status;
const updates = (userId: string) =>
  db
    .select({ data: notifications.data })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), eq(notifications.kind, "employer_update")));

async function invite(emp: Employer, submissionId: string) {
  const r = await emp.client.req("POST", `${emp.base}/submissions/${submissionId}/invites`, {
    startsAt: new Date(Date.now() + 3 * DAY).toISOString(),
    durationMinutes: 45,
    format: "online",
    meetingUrl: "https://meet.example.com/abc-defg-hij",
  });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.invite.id as string;
}

describe("answering many at once", () => {
  it("moves each row through the normal change, skips final ones and hides other companies' ids", async () => {
    const emp = await employer();
    const other = await employer("Boshqa MChJ");
    const a = await applicant(emp);
    const b = await applicant(emp, { stage: "viewed" });
    const hired = await applicant(emp, { stage: "hired" });
    const theirs = await applicant(other);
    const missing = randomUUID();

    const noReason = await emp.client.req("POST", `${emp.base}/submissions/bulk`, { ids: [a.id], stage: "rejected" });
    expect(noReason.status).toBe(400);
    expect(noReason.body.error.code).toBe("reason_required");

    const r = await emp.client.req("POST", `${emp.base}/submissions/bulk`, {
      ids: [a.id, b.id, hired.id, theirs.id, missing, a.id],
      stage: "rejected",
      rejectionReason: "unreachable",
    });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.results).toEqual([
      { id: a.id, ok: true },
      { id: b.id, ok: true },
      { id: hired.id, ok: false, code: "final" },
      { id: theirs.id, ok: false, code: "not_found" },
      { id: missing, ok: false, code: "not_found" },
    ]);
    expect(JSON.stringify(r.body)).not.toContain("candidateUserId");
    for (const p of [a, b]) {
      const row = await stageOf(p.id);
      expect(row.stage).toBe("rejected");
      expect(row.rejectionReason).toBe("unreachable");
      expect(row.answeredAt).not.toBeNull();
      expect(await statusOf(p.applicationId)).toBe("rejected");
      expect(await updates(p.userId)).toHaveLength(1);
    }
    expect((await stageOf(theirs.id)).stage).toBe("new");
    const changed = await db
      .select({ id: events.id })
      .from(events)
      .where(and(eq(events.type, "submission.stage_changed"), sql`${events.data}->>'to' = 'rejected'`));
    expect(changed).toHaveLength(2);
  });

  it("allows 30 calls an hour per company, counted for every member", async () => {
    const emp = await employer();
    const a = await applicant(emp);
    await db.insert(events).values(
      Array.from({ length: 30 }, () => ({
        userId: null,
        actor: "employer" as const,
        type: "employer.bulk_answered",
        entityType: "company",
        entityId: emp.companyId,
        data: {},
      })),
    );
    const r = await emp.client.req("POST", `${emp.base}/submissions/bulk`, { ids: [a.id], stage: "shortlisted" });
    expect(r.status).toBe(429);
    expect(r.body.error.code).toBe("rate_limited");
    expect((await stageOf(a.id)).stage).toBe("new");
    // An hour later the allowance is back.
    await db.execute(sql`update events set created_at = now() - interval '61 minutes' where type = 'employer.bulk_answered'`);
    expect((await emp.client.req("POST", `${emp.base}/submissions/bulk`, { ids: [a.id], stage: "shortlisted" })).status).toBe(200);
  });
});

describe("closing a vacancy", () => {
  it("tells everyone waiting, leaves interview and offer alone and lists them", async () => {
    const emp = await employer();
    const fresh = await applicant(emp);
    const shortlisted = await applicant(emp, { stage: "shortlisted" });
    const contacted = await applicant(emp, { stage: "contacted" });
    const interview = await applicant(emp, { stage: "interview", name: "Aziz Rahimov" });
    const offer = await applicant(emp, { stage: "offer", name: "Bobur Aliyev" });

    const preview = await emp.client.req("GET", `${emp.base}/postings/${emp.postingId}/close-preview`);
    expect(preview.body).toEqual({
      waiting: 3,
      // H6: added applicants are counted apart (there are none here).
      added: 0,
      kept: [
        { id: interview.id, fullName: "Aziz Rahimov", stage: "interview" },
        { id: offer.id, fullName: "Bobur Aliyev", stage: "offer" },
      ],
      interviews: 0,
    });

    const r = await emp.client.req("POST", `${emp.base}/postings/${emp.postingId}/close`, { reason: "filled", tellWaiting: true });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.told).toBe(3);
    expect(r.body.kept.map((k: { id: string }) => k.id)).toEqual([interview.id, offer.id]);
    expect(r.body.posting.status).toBe("closed");
    expect(JSON.stringify(r.body)).not.toContain("candidateUserId");
    const posting = await db.query.postings.findFirst({ where: eq(postings.id, emp.postingId) });
    expect(posting!.closedAt).not.toBeNull();

    for (const p of [fresh, shortlisted, contacted]) {
      const row = await stageOf(p.id);
      expect([row.stage, row.rejectionReason]).toEqual(["rejected", "position_filled"]);
      expect(await updates(p.userId)).toHaveLength(1);
    }
    expect((await stageOf(interview.id)).stage).toBe("interview");
    expect((await stageOf(offer.id)).stage).toBe("offer");
    expect(await updates(interview.userId)).toHaveLength(0);
  });

  it("says vacancy_closed when hiring was cancelled, and cancels planned interviews when asked", async () => {
    const emp = await employer();
    const waiting = await applicant(emp, { stage: "viewed" });
    const proposed = await applicant(emp, { stage: "interview" });
    const accepted = await applicant(emp, { stage: "interview" });
    const proposedId = await invite(emp, proposed.id);
    const acceptedId = await invite(emp, accepted.id);
    await db.update(interviewInvites).set({ status: "accepted" }).where(eq(interviewInvites.id, acceptedId));

    expect((await emp.client.req("GET", `${emp.base}/postings/${emp.postingId}/close-preview`)).body.interviews).toBe(2);
    const r = await emp.client.req("POST", `${emp.base}/postings/${emp.postingId}/close`, {
      reason: "cancelled",
      tellWaiting: true,
      cancelInterviews: true,
    });
    expect(r.status).toBe(200);
    expect(r.body.interviewsCancelled).toBe(2);
    expect((await stageOf(waiting.id)).rejectionReason).toBe("vacancy_closed");
    const invites = await db.select({ id: interviewInvites.id, status: interviewInvites.status }).from(interviewInvites);
    expect(invites.map((i) => i.status).sort()).toEqual(["cancelled", "cancelled"]);
    expect((await stageOf(proposed.id)).stage).toBe("interview");
    for (const p of [proposed, accepted]) {
      const told = await db
        .select({ id: notifications.id })
        .from(notifications)
        .where(and(eq(notifications.userId, p.userId), eq(notifications.kind, "interview_invite_cancelled")));
      expect(told).toHaveLength(1);
    }
    expect(proposedId).not.toBe(acceptedId);
  });

  it("without telling, changes nobody now and closes the people waiting 14 days later, once", async () => {
    const emp = await employer();
    const fresh = await applicant(emp);
    const viewed = await applicant(emp, { stage: "viewed" });
    const contacted = await applicant(emp, { stage: "contacted" });
    const interview = await applicant(emp, { stage: "interview" });
    const r = await emp.client.req("POST", `${emp.base}/postings/${emp.postingId}/close`, { reason: "other" });
    expect(r.status).toBe(200);
    expect(r.body.told).toBe(0);
    expect((await stageOf(fresh.id)).stage).toBe("new");

    expect(await closeWaitingApplicants()).toBe(0);
    await db
      .update(postings)
      .set({ closedAt: new Date(Date.now() - (CLOSE_WAITING_AFTER_DAYS * DAY + 60_000)) })
      .where(eq(postings.id, emp.postingId));
    expect((await runApplicantMaintenance()).closedWaiting).toBe(3);
    expect(await closeWaitingApplicants()).toBe(0);

    for (const p of [fresh, viewed, contacted]) {
      const row = await stageOf(p.id);
      expect(row.stage).toBe("closed");
      expect(row.answeredAt).toBeNull();
      const told = await updates(p.userId);
      expect(told).toHaveLength(1);
      expect(told[0]!.data.stage).toBe("closed");
    }
    // People who never heard back see "no response"; someone the employer contacted keeps "responded".
    expect(await statusOf(fresh.applicationId)).toBe("no_response");
    expect(await statusOf(viewed.applicationId)).toBe("no_response");
    expect(await statusOf(contacted.applicationId)).toBe("responded");
    expect((await stageOf(interview.id)).stage).toBe("interview");

    // Closed is final: nothing more can be done, and it has its own filter.
    const again = await emp.client.req("POST", `${emp.base}/submissions/${fresh.id}/stage`, { stage: "shortlisted" });
    expect(again.status).toBe(409);
    const list = await emp.client.req("GET", `${emp.base}/postings/${emp.postingId}/submissions?stage=closed`);
    expect(list.body.total).toBe(3);
    expect(list.body.counts.closed).toBe(3);
  });

  it("waits out the extension window of an expired vacancy, and an extension starts over", async () => {
    const emp = await employer();
    const fresh = await applicant(emp);
    await db
      .update(postings)
      .set({ expiresAt: new Date(Date.now() - 60_000) })
      .where(eq(postings.id, emp.postingId));
    expect((await runEmployerMaintenance()).closed).toBe(1);
    const closed = await db.query.postings.findFirst({ where: eq(postings.id, emp.postingId) });
    expect(closed!.closedAt).not.toBeNull();
    expect(CLOSE_WAITING_AFTER_DAYS).toBe(EXTEND_GRACE_DAYS);

    // Day 13: still inside the window, nobody is closed.
    await db
      .update(postings)
      .set({ closedAt: new Date(Date.now() - 13 * DAY) })
      .where(eq(postings.id, emp.postingId));
    expect(await closeWaitingApplicants()).toBe(0);
    // Extended: published again and the close time is cleared.
    const ext = await emp.client.req("POST", `${emp.base}/postings/${emp.postingId}/extend`);
    expect(ext.status, JSON.stringify(ext.body)).toBe(200);
    const live = await db.query.postings.findFirst({ where: eq(postings.id, emp.postingId) });
    expect(live!.closedAt).toBeNull();
    expect(await closeWaitingApplicants(new Date(Date.now() + 30 * DAY))).toBe(0);
    expect((await stageOf(fresh.id)).stage).toBe("new");
  });

  it("the expiry warning says how many are still waiting", async () => {
    const emp = await employer();
    await applicant(emp);
    await applicant(emp, { stage: "contacted" });
    await applicant(emp, { stage: "interview" });
    await db
      .update(postings)
      .set({ expiresAt: new Date(Date.now() + 2 * DAY) })
      .where(eq(postings.id, emp.postingId));
    expect((await runEmployerMaintenance()).warned).toBe(1);
    const [warning] = await db
      .select({ data: notifications.data })
      .from(notifications)
      .where(eq(notifications.kind, "employer_posting_expiring"));
    expect(warning!.data.waiting).toBe(2);
  });

  it("another company's vacancy is not found", async () => {
    const emp = await employer();
    const other = await employer("Boshqa MChJ");
    expect((await other.client.req("GET", `${other.base}/postings/${emp.postingId}/close-preview`)).status).toBe(404);
    expect(
      (await other.client.req("POST", `${other.base}/postings/${emp.postingId}/close`, { reason: "filled", tellWaiting: true })).status,
    ).toBe(404);
    expect((await other.client.req("GET", `${emp.base}/postings/${emp.postingId}/close-preview`)).status).toBe(404);
  });
});

describe("ready messages", () => {
  it("uses the template in the applicant's language without AI, with the name, the company, the title and the details", async () => {
    const emp = await employer();
    const ru = await applicant(emp, { language: "ru", name: "Дильноза Каримова" });
    const r = await emp.client.req("POST", `${emp.base}/submissions/${ru.id}/message`, {
      purpose: "ask_for_document",
      details: "Копию диплома",
    });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.source).toBe("template");
    expect(r.body.text).toContain("Здравствуйте, Дильноза Каримова!");
    expect(r.body.text).toContain("«Buxgalter» в Oila Market");
    expect(r.body.text).toContain("Копию диплома");
    // Messages are not stored; only an event with ids and codes.
    const [event] = await db.select({ data: events.data }).from(events).where(eq(events.type, "employer.message_drafted"));
    expect(event!.data).toEqual({ submissionId: ru.id, purpose: "ask_for_document" });

    for (const language of ["uz", "uz_cyrl", "en"] as const) {
      const text = templateMessage({
        purpose: "not_selected",
        details: null,
        language,
        name: null,
        company: "Oila Market",
        title: "Buxgalter",
      });
      expect(text).toContain("Oila Market");
      expect(text).not.toContain("{");
    }
    expect(
      templateMessage({ purpose: "invite_to_talk", details: null, language: "uz_cyrl", name: "Азиз", company: "X", title: "Y" }),
    ).toMatch(/^Ассалому алайкум, Азиз!/);
  });

  it("asks the fast model with only the name, the company, the title and the details, and checks what comes back", async () => {
    config.EMPLOYER_AI = "on";
    const calls: GenerateObjectRequest<unknown>[] = [];
    let reply = "Assalomu alaykum, Dilnoza Karimova! Siz bilan gaplashmoqchimiz. Hurmat bilan, Oila Market";
    const provider: AiProvider = {
      name: "custom",
      supportsImages: false,
      supportsPdf: false,
      modelFor: () => "fake-flash-lite",
      async generateObject<T>(req: GenerateObjectRequest<T>) {
        calls.push(req as GenerateObjectRequest<unknown>);
        return { data: { text: reply } as T, model: "fake-flash-lite", usage: { inputTokens: 10, outputTokens: 10 } } as never;
      },
    };
    setAiProvider(provider);
    const emp = await employer();
    const a = await applicant(emp);
    const r = await emp.client.req("POST", `${emp.base}/submissions/${a.id}/message`, { purpose: "invite_to_talk" });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toEqual({ text: reply, source: "ai" });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.tier).toBe("fast");
    const prompt = calls[0]!.parts.map((p) => (p.type === "text" ? p.text : "")).join("\n");
    expect(prompt).toContain("Dilnoza Karimova");
    expect(prompt).not.toContain("+998901112233");
    expect(prompt).not.toContain("@dilnoza_k");
    expect(prompt).not.toContain("Soliq hisobotlarini");

    // An invented time falls back to the template.
    reply = "Assalomu alaykum! Ertaga soat 10 da keling.";
    const invented = await emp.client.req("POST", `${emp.base}/submissions/${a.id}/message`, { purpose: "invite_to_talk" });
    expect(invented.body.source).toBe("template");
    // The same number in the employer's details is fine.
    const allowed = await emp.client.req("POST", `${emp.base}/submissions/${a.id}/message`, {
      purpose: "invite_to_talk",
      details: "Ertaga soat 10 da",
    });
    expect(allowed.body.source).toBe("ai");
    expect(draftProblems("See https://example.com", { details: null, company: "X", title: "Y" })).toEqual(["link"]);
  });

  it("allows 60 an hour per company and is not found for another company", async () => {
    const emp = await employer();
    const other = await employer("Boshqa MChJ");
    const a = await applicant(emp);
    expect((await other.client.req("POST", `${other.base}/submissions/${a.id}/message`, { purpose: "offer_call" })).status).toBe(404);
    await db.insert(events).values(
      Array.from({ length: 60 }, () => ({
        userId: null,
        actor: "employer" as const,
        type: "employer.message_drafted",
        entityType: "company",
        entityId: emp.companyId,
        data: {},
      })),
    );
    const r = await emp.client.req("POST", `${emp.base}/submissions/${a.id}/message`, { purpose: "offer_call" });
    expect(r.status).toBe(429);
  });
});

describe("review order", () => {
  async function band(id: string, b: ReviewBand, mustMet: number, mustPartly = 0) {
    await db.insert(applicantReviews).values({
      submissionId: id,
      requirementsHash: "x",
      status: "ready",
      band: b,
      counts: { mustTotal: 2, mustMet, mustPartly, niceTotal: 0, niceMet: 0 },
    });
  }

  it("puts people waiting more than 3 days first (oldest first), then the fit order; only new and viewed", async () => {
    const emp = await employer();
    const waitedLong = await applicant(emp, { daysAgo: 9 });
    const waited = await applicant(emp, { stage: "viewed", daysAgo: 5 });
    const best = await applicant(emp, { daysAgo: 1 });
    const some = await applicant(emp, { daysAgo: 2 });
    const unread = await applicant(emp, { daysAgo: 2 });
    await applicant(emp, { stage: "shortlisted", daysAgo: 20 });
    await band(best.id, "all", 2);
    await band(some.id, "some", 1);
    await band(waitedLong.id, "none", 0);
    const r = await emp.client.req("GET", `${emp.base}/postings/${emp.postingId}/submissions/queue`);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ ids: [waitedLong.id, waited.id, best.id, some.id, unread.id], total: 5 });
    const other = await employer("Boshqa MChJ");
    expect((await other.client.req("GET", `${other.base}/postings/${emp.postingId}/submissions/queue`)).status).toBe(404);
  });
});
