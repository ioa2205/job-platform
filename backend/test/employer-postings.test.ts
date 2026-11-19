/** Vacancy postings (EMPLOYER_ADMIN_PLAN.md M3): create, publish or review, live in the feed, pause, close, extend. */
import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setAiProvider, type AiProvider } from "../src/ai/index.js";
import type { GenerateObjectRequest } from "../src/ai/types.js";
import { config } from "../src/config.js";
import { db, sqlClient } from "../src/db/client.js";
import {
  aiUsage,
  companies,
  listings,
  matches,
  notifications,
  postings,
  sources,
  users,
  vacancies,
  vacancyListings,
} from "../src/db/schema.js";
import { missingTranslations } from "../src/i18n.js";
import type { App } from "../src/http/server.js";
import { stopQueue } from "../src/jobs/queue.js";
import { ApplicationError, createApplication } from "../src/modules/applications/service.js";
import { runEmployerMaintenance } from "../src/modules/employers/maintenance.js";
import { matchVacancy } from "../src/modules/matching/service.js";
import { renderText } from "../src/modules/notifications/telegram-channel.js";
import { deterministicExtract } from "../src/modules/vacancies/extract.js";
import { upsertVacancy } from "../src/modules/vacancies/pipeline.js";
import { Client, newApp, resetDb } from "./helpers.js";

let app: App;
const saved = {
  review: config.EMPLOYER_REVIEW_UNVERIFIED,
  unverified: config.EMPLOYER_MAX_ACTIVE_UNVERIFIED,
  verified: config.EMPLOYER_MAX_ACTIVE_VERIFIED,
  web: config.WEB_APP_URL,
};
beforeAll(async () => {
  app = await newApp();
  config.WEB_APP_URL = "https://app.example.uz";
});
beforeEach(async () => {
  config.EMPLOYER_SIDE = "on";
  config.EMPLOYER_REVIEW_UNVERIFIED = true;
  config.EMPLOYER_MAX_ACTIVE_UNVERIFIED = 3;
  config.EMPLOYER_MAX_ACTIVE_VERIFIED = 20;
  setAiProvider(null);
  await resetDb();
});
afterAll(async () => {
  config.EMPLOYER_SIDE = "off";
  config.EMPLOYER_REVIEW_UNVERIFIED = saved.review;
  config.EMPLOYER_MAX_ACTIVE_UNVERIFIED = saved.unverified;
  config.EMPLOYER_MAX_ACTIVE_VERIFIED = saved.verified;
  config.WEB_APP_URL = saved.web;
  setAiProvider(null);
  await app.close();
  await stopQueue();
  await sqlClient.end();
});

const E = "/api/v1/employer";
const A = "/api/v1/admin";
const DAY = 86_400_000;

const CONTENT = {
  title: "Buxgalter",
  description: "Oila Market do‘konlar tarmog‘iga tajribali buxgalter kerak. Birlamchi hujjatlar, 1C da hisob yuritish va oylik hisobotlar.",
  responsibilities: ["1C da hisob yuritish", "Oylik hisobotlarni tayyorlash"],
  requirements: ["2 yil tajriba", "1C va Excel"],
  skills: ["1C", "Excel"],
  salaryMin: 7_000_000,
  salaryMax: 9_000_000,
  salaryCurrency: "UZS",
  salaryPeriod: "month",
  city: "Toshkent",
  workFormat: "office",
  extraContacts: [{ type: "phone", value: "+998 90 123 45 67" }],
};

async function account(role: "admin" | "candidate" = "candidate") {
  const client = new Client(app);
  const email = `${randomUUID()}@example.com`;
  const res = await client.req("POST", "/api/v1/auth/register", { email, password: "Employer-postings-test-42!", locale: "en" });
  expect(res.status).toBe(201);
  const [user] = await db.update(users).set({ role }).where(eq(users.email, email)).returning();
  return { client, user: user! };
}

async function company(verification: "unverified" | "verified" = "unverified", name = "Oila Market") {
  const owner = await account();
  const r = await owner.client.req("POST", `${E}/companies`, { name, kind: "company", city: "toshkent" });
  expect(r.status).toBe(201);
  const companyId = r.body.company.id as string;
  if (verification === "verified")
    await db.update(companies).set({ verification, verifiedAt: new Date() }).where(eq(companies.id, companyId));
  return { ...owner, companyId, base: `${E}/companies/${companyId}/postings` };
}

async function draft(c: Awaited<ReturnType<typeof company>>, content: Record<string, unknown> = CONTENT) {
  const r = await c.client.req("POST", c.base, { content });
  expect(r.status).toBe(201);
  return r.body.posting.id as string;
}

async function published(c: Awaited<ReturnType<typeof company>>, content: Record<string, unknown> = CONTENT) {
  const id = await draft(c, content);
  const r = await c.client.req("POST", `${c.base}/${id}/publish`);
  expect(r.status).toBe(200);
  expect(r.body.outcome).toBe("published");
  return { id, vacancyId: r.body.posting.vacancyId as string };
}

/** A signed-in candidate looking for accountant jobs, ready to be matched. */
async function candidate() {
  const c = await account();
  for (const [kind, text, data] of [
    ["experience", "Buxgalter — Korzinka", { title: "Buxgalter", company: "Korzinka", start: "2020-01", current: true }],
    ["skill", "1C", { name: "1C" }],
    ["skill", "Excel", { name: "Excel" }],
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
  return c;
}

/** Whether a candidate or a visitor can reach the vacancy anywhere: feed, detail page, landing teaser. */
async function reachable(vacancyId: string, viewer: Client) {
  const feed = await viewer.req("GET", "/api/v1/feed?tab=explore&limit=50");
  const detail = await viewer.req("GET", `/api/v1/vacancies/${vacancyId}`);
  const pub = await new Client(app).req("GET", "/api/v1/public/jobs");
  return {
    feed: (feed.body.items as Array<{ vacancy: { id: string } }>).some((i) => i.vacancy.id === vacancyId),
    detail: detail.status === 200,
    public: (pub.body.items as Array<{ id: string }>).some((i) => i.id === vacancyId),
  };
}

async function matchJobs(vacancyId: string) {
  return db
    .select({ id: sql<string>`id` })
    .from(sql`pgboss.job`)
    .where(sql`name = 'match-vacancy' and data->>'vacancyId' = ${vacancyId}`);
}

describe("drafts", () => {
  it("saves incomplete content, validates fields, and keeps it from candidates", async () => {
    const c = await company();
    const r = await c.client.req("POST", c.base, { content: { title: "Buxgalter" } });
    expect(r.status).toBe(201);
    expect(r.body.posting).toMatchObject({ status: "draft", vacancyId: null });
    expect(r.body.posting.missing).toEqual(expect.arrayContaining(["description", "salary", "place"]));
    expect(r.body.posting.checks).toEqual(
      expect.arrayContaining(["salary_not_stated", "no_city", "no_requirements", "no_responsibilities", "short_description"]),
    );

    for (const content of [
      { title: "x".repeat(121) },
      { salaryMin: 9, salaryMax: 5 },
      { extraContacts: [{ type: "phone", value: "123" }] },
      { extraContacts: [{ type: "email", value: "a@b.uz" }] },
      { skills: Array.from({ length: 31 }, (_, i) => `s${i}`) },
      { deadline: "17.11.2026" },
    ]) {
      expect((await c.client.req("POST", c.base, { content })).status, JSON.stringify(content)).toBe(400);
    }

    const id = r.body.posting.id;
    const patched = await c.client.req("PATCH", `${c.base}/${id}`, { content: { ...CONTENT, city: "toshkent" } });
    expect(patched.status).toBe(200);
    // Cities are stored under their canonical name, like collected vacancies.
    expect(patched.body.posting.content.city).toBe("Tashkent");
    expect(patched.body.posting.content.extraContacts).toEqual([{ type: "phone", value: "+998901234567" }]);
    expect(patched.body.posting.missing).toEqual([]);
    expect(await db.select().from(vacancies)).toHaveLength(0);

    expect((await c.client.req("DELETE", `${c.base}/${id}`)).status).toBe(204);
    expect((await c.client.req("GET", `${c.base}/${id}`)).status).toBe(404);
  });

  it("refuses to publish until the required parts are there", async () => {
    const c = await company("verified");
    const id = await draft(c, { title: "Buxgalter", description: "Qisqa" });
    const r = await c.client.req("POST", `${c.base}/${id}/publish`);
    expect(r.status).toBe(422);
    expect(r.body.error.code).toBe("posting_incomplete");
    expect(r.body.error.details.fields).toEqual(["description", "salary", "place"]);

    // Negotiable pay and remote work are enough on their own.
    await c.client.req("PATCH", `${c.base}/${id}`, {
      content: { title: "Buxgalter", description: CONTENT.description, salaryNegotiable: true, workFormat: "remote" },
    });
    expect((await c.client.req("POST", `${c.base}/${id}/publish`)).body.outcome).toBe("published");

    const late = await draft(c, { ...CONTENT, deadline: new Date(Date.now() + 70 * DAY).toISOString().slice(0, 10) });
    expect((await c.client.req("POST", `${c.base}/${late}/publish`)).body.error.details.fields).toEqual(["deadline"]);
  });
});

describe("publishing", () => {
  it("sends an unverified company's posting to an admin, who approves it; a candidate then finds it", async () => {
    const c = await company();
    const admin = await account("admin");
    const id = await draft(c);
    const r = await c.client.req("POST", `${c.base}/${id}/publish`);
    expect(r.status).toBe(200);
    expect(r.body.outcome).toBe("pending_review");
    expect(r.body.posting).toMatchObject({ status: "pending_review", reviewReason: "first_check", vacancyId: null });
    // Admins hear about the queue.
    expect(await db.select().from(notifications).where(eq(notifications.userId, admin.user.id))).toHaveLength(1);

    const queue = await admin.client.req("GET", `${A}/postings`);
    expect(queue.status).toBe(200);
    expect(queue.body.items).toHaveLength(1);
    expect(queue.body.items[0]).toMatchObject({
      id,
      reviewReason: "first_check",
      content: { title: "Buxgalter" },
      company: { name: "Oila Market", verification: "unverified", approvedBefore: 0 },
    });
    const overview = await admin.client.req("GET", `${A}/analytics?days=7`);
    expect(overview.body.current.postingsPending).toBe(1);

    const viewer = await candidate();
    const version = queue.body.items[0].submittedAt as string;
    expect((await admin.client.req("POST", `${A}/postings/${id}/review`, { decision: "approve" })).status).toBe(400);
    const approve = await admin.client.req("POST", `${A}/postings/${id}/review`, { decision: "approve", version });
    expect(approve.status).toBe(200);
    expect(approve.body.posting.status).toBe("published");
    const posting = (await db.query.postings.findFirst({ where: eq(postings.id, id) }))!;
    expect(posting.vacancyId).not.toBeNull();
    const vacancy = (await db.query.vacancies.findFirst({ where: eq(vacancies.id, posting.vacancyId!) }))!;
    expect(vacancy).toMatchObject({
      companyId: c.companyId,
      company: "Oila Market",
      ownerUserId: null,
      status: "active",
      extractedBy: "employer",
      description: CONTENT.description,
    });
    expect(vacancy.applyMethods).toEqual([
      { type: "platform", value: id },
      { type: "phone", value: "+998901234567" },
    ]);
    expect(await matchJobs(vacancy.id)).toHaveLength(1);

    // The member hears the decision; the admin's review is in the audit log with codes only.
    const inbox = (await c.client.req("GET", "/api/v1/notifications")).body.items;
    expect(inbox[0]).toMatchObject({ kind: "employer_posting_reviewed", data: { decision: "approved", postingId: id } });
    const audit = (await admin.client.req("GET", `${A}/audit`)).body.items;
    expect(audit.find((a: { type: string }) => a.type === "admin.posting_review").details).toEqual({ decision: "approve" });

    await matchVacancy(vacancy.id);
    expect(await db.select().from(matches).where(eq(matches.userId, viewer.user.id))).toHaveLength(1);
    const feed = await viewer.client.req("GET", "/api/v1/feed?tab=explore");
    const item = feed.body.items.find((i: { vacancy: { id: string } }) => i.vacancy.id === vacancy.id);
    expect(item.vacancy.employer).toEqual({ name: "Oila Market", verified: false });
    const detail = await viewer.client.req("GET", `/api/v1/vacancies/${vacancy.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.vacancy.employer).toEqual({ name: "Oila Market", verified: false });
    expect(detail.body.vacancy.sources[0]).toEqual({
      kind: "employer",
      sourceTitle: "Oila Market",
      url: null,
      postedAt: posting.publishedAt!.toISOString(),
    });
    // Only verified employers appear on the public landing page.
    expect((await reachable(vacancy.id, viewer.client)).public).toBe(false);
  });

  it("publishes a verified company's posting at once, and an unverified one when the review switch is off", async () => {
    const verified = await company("verified", "Anor Bank");
    const viewer = await candidate();
    const { vacancyId } = await published(verified);
    await matchVacancy(vacancyId);
    expect(await reachable(vacancyId, viewer.client)).toEqual({ feed: true, detail: true, public: true });
    const detail = await viewer.client.req("GET", `/api/v1/vacancies/${vacancyId}`);
    expect(detail.body.vacancy.employer).toEqual({ name: "Anor Bank", verified: true });

    config.EMPLOYER_REVIEW_UNVERIFIED = false;
    const unverified = await company();
    await published(unverified);
  });

  it("sends risky text to review even for a verified company", async () => {
    const c = await company("verified");
    const id = await draft(c, { ...CONTENT, description: `${CONTENT.description} Ishga kirish uchun oldindan to‘lov qilish kerak.` });
    const draftView = (await c.client.req("GET", `${c.base}/${id}`)).body.posting;
    expect(draftView.checks).toContain("risk_flags");
    const r = await c.client.req("POST", `${c.base}/${id}/publish`);
    expect(r.body).toMatchObject({ outcome: "pending_review", posting: { reviewReason: "risk_flags" } });

    // Every field candidates read is checked, not only the description.
    const listed = await draft(c, { ...CONTENT, benefits: ["Ishga kirishdan oldin kafolat puli olinadi"] });
    expect((await c.client.req("POST", `${c.base}/${listed}/publish`)).body.posting.reviewReason).toBe("risk_flags");
  });

  it("refuses an admin decision on a version the employer changed after the admin read it", async () => {
    const c = await company();
    const admin = await account("admin");
    const id = await draft(c);
    await c.client.req("POST", `${c.base}/${id}/publish`);
    const read = (await admin.client.req("GET", `${A}/postings`)).body.items[0];
    await new Promise((resolve) => setTimeout(resolve, 5));
    const edit = await c.client.req("PATCH", `${c.base}/${id}`, { content: { ...CONTENT, title: "Bosh buxgalter" } });
    expect(edit.status).toBe(200);
    for (const body of [{ decision: "approve" }, { decision: "reject", reason: "misleading" }]) {
      const r = await admin.client.req("POST", `${A}/postings/${id}/review`, { ...body, version: read.submittedAt });
      expect(r.status, body.decision).toBe(409);
      expect(r.body.error.code).toBe("posting_changed");
    }
    expect((await db.query.postings.findFirst({ where: eq(postings.id, id) }))!.status).toBe("pending_review");
    const fresh = (await admin.client.req("GET", `${A}/postings`)).body.items[0];
    expect(fresh.content.title).toBe("Bosh buxgalter");
    expect((await admin.client.req("POST", `${A}/postings/${id}/review`, { decision: "approve", version: fresh.submittedAt })).status).toBe(
      200,
    );
  });

  it("limits live postings by verification state", async () => {
    config.EMPLOYER_MAX_ACTIVE_UNVERIFIED = 1;
    config.EMPLOYER_REVIEW_UNVERIFIED = false;
    const c = await company();
    await published(c);
    const second = await draft(c);
    const refused = await c.client.req("POST", `${c.base}/${second}/publish`);
    expect(refused.status).toBe(409);
    expect(refused.body.error).toMatchObject({ code: "posting_limit", details: { limit: 1 } });

    config.EMPLOYER_MAX_ACTIVE_VERIFIED = 2;
    await db.update(companies).set({ verification: "verified" }).where(eq(companies.id, c.companyId));
    expect((await c.client.req("POST", `${c.base}/${second}/publish`)).body.outcome).toBe("published");
  });

  it("updates the same vacancy when a live posting is edited, and matches it again", async () => {
    const c = await company("verified");
    const { id, vacancyId } = await published(c);
    await db.execute(sql`delete from pgboss.job where name = 'match-vacancy'`);
    const r = await c.client.req("PATCH", `${c.base}/${id}`, { content: { ...CONTENT, title: "Bosh buxgalter", salaryMax: 12_000_000 } });
    expect(r.status).toBe(200);
    expect(r.body.posting).toMatchObject({ status: "published", vacancyId });
    const vacancy = (await db.query.vacancies.findFirst({ where: eq(vacancies.id, vacancyId) }))!;
    expect(vacancy).toMatchObject({ title: "Bosh buxgalter", salaryMax: 12_000_000, status: "active" });
    expect(await db.select().from(vacancies)).toHaveLength(1);
    expect(await matchJobs(vacancyId)).toHaveLength(1);

    // An incomplete edit is refused and changes nothing.
    const incomplete = await c.client.req("PATCH", `${c.base}/${id}`, { content: { title: "Bosh buxgalter" } });
    expect(incomplete.status).toBe(422);
    expect((await db.query.vacancies.findFirst({ where: eq(vacancies.id, vacancyId) }))!.title).toBe("Bosh buxgalter");
  });
});

describe("states", () => {
  it("pauses, resumes, closes and extends, keeping the vacancy in step", async () => {
    const c = await company("verified");
    const { id, vacancyId } = await published(c);
    const status = async () => ({
      posting: (await db.query.postings.findFirst({ where: eq(postings.id, id) }))!.status,
      vacancy: (await db.query.vacancies.findFirst({ where: eq(vacancies.id, vacancyId) }))!.status,
    });
    const post = (action: string, body?: unknown) => c.client.req("POST", `${c.base}/${id}/${action}`, body);

    expect((await post("resume")).status).toBe(409);
    expect((await post("pause")).status).toBe(200);
    expect(await status()).toEqual({ posting: "paused", vacancy: "expired" });
    expect((await post("pause")).status).toBe(409);
    expect((await post("extend")).status).toBe(409);
    expect((await post("resume")).body.outcome).toBe("published");
    expect(await status()).toEqual({ posting: "published", vacancy: "active" });

    // Extend: another 30 days from now.
    await db
      .update(postings)
      .set({ expiresAt: new Date(Date.now() + DAY) })
      .where(eq(postings.id, id));
    const extended = await post("extend");
    expect(extended.status).toBe(200);
    expect(new Date(extended.body.posting.expiresAt).getTime()).toBeGreaterThan(Date.now() + 29 * DAY);

    expect((await post("close", {})).status).toBe(400);
    expect((await post("close", { reason: "filled" })).status).toBe(200);
    expect(await status()).toEqual({ posting: "closed", vacancy: "expired" });
    for (const action of ["pause", "resume", "extend", "publish"]) expect((await post(action)).status, action).toBe(409);
    expect((await c.client.req("PATCH", `${c.base}/${id}`, { content: CONTENT })).status).toBe(409);
    expect((await c.client.req("DELETE", `${c.base}/${id}`)).status).toBe(409);
  });

  it("closes expired postings once, warns three days ahead once, and reopens within 14 days", async () => {
    const c = await company("verified");
    const ending = await published(c);
    const soon = await published(c, { ...CONTENT, title: "Kassir" });
    await db
      .update(postings)
      .set({ expiresAt: new Date(Date.now() - DAY) })
      .where(eq(postings.id, ending.id));
    await db
      .update(postings)
      .set({ expiresAt: new Date(Date.now() + 2 * DAY) })
      .where(eq(postings.id, soon.id));

    expect(await runEmployerMaintenance()).toEqual({ closed: 1, warned: 1 });
    expect(await runEmployerMaintenance()).toEqual({ closed: 0, warned: 0 });
    const ended = (await db.query.postings.findFirst({ where: eq(postings.id, ending.id) }))!;
    expect(ended).toMatchObject({ status: "closed", closedReason: "expired" });
    expect((await db.query.vacancies.findFirst({ where: eq(vacancies.id, ending.vacancyId) }))!.status).toBe("expired");
    const inbox = (await c.client.req("GET", "/api/v1/notifications")).body.items;
    expect(inbox.filter((n: { kind: string }) => n.kind === "employer_posting_expiring")).toHaveLength(1);

    const view = (await c.client.req("GET", `${c.base}/${ending.id}`)).body.posting;
    expect(view.canExtend).toBe(true);
    expect((await c.client.req("POST", `${c.base}/${ending.id}/extend`)).status).toBe(200);
    expect((await db.query.vacancies.findFirst({ where: eq(vacancies.id, ending.vacancyId) }))!.status).toBe("active");

    // Too late to reopen after 14 days.
    await db
      .update(postings)
      .set({ status: "closed", closedReason: "expired", expiresAt: new Date(Date.now() - 15 * DAY) })
      .where(eq(postings.id, soon.id));
    expect((await c.client.req("POST", `${c.base}/${soon.id}/extend`)).status).toBe(409);
  });

  it("hides every posting that is not published from candidates and visitors", async () => {
    const c = await company("verified");
    const admin = await account("admin");
    const viewer = await candidate();
    const { id, vacancyId } = await published(c);
    await matchVacancy(vacancyId);
    expect(await reachable(vacancyId, viewer.client)).toEqual({ feed: true, detail: true, public: true });
    const hidden = { feed: false, detail: false, public: false };

    await c.client.req("POST", `${c.base}/${id}/pause`);
    expect(await reachable(vacancyId, viewer.client)).toEqual(hidden);
    await c.client.req("POST", `${c.base}/${id}/resume`);
    expect(await reachable(vacancyId, viewer.client)).toEqual({ feed: true, detail: true, public: true });

    // Back to review after a risky edit: hidden until an admin decides; refused stays hidden.
    await c.client.req("PATCH", `${c.base}/${id}`, {
      content: { ...CONTENT, description: `${CONTENT.description} Karta raqamingizni yuboring.` },
    });
    expect((await db.query.postings.findFirst({ where: eq(postings.id, id) }))!.status).toBe("pending_review");
    expect(await reachable(vacancyId, viewer.client)).toEqual(hidden);
    const version = (await admin.client.req("GET", `${A}/postings`)).body.items[0].submittedAt;
    const refused = await admin.client.req("POST", `${A}/postings/${id}/review`, { decision: "reject", version });
    expect(refused.status).toBe(400);
    expect(refused.body.error.code).toBe("reason_required");
    const rejected = await admin.client.req("POST", `${A}/postings/${id}/review`, {
      decision: "reject",
      reason: "asks_for_money",
      version,
    });
    expect(rejected.status).toBe(200);
    expect(await reachable(vacancyId, viewer.client)).toEqual(hidden);
    const inbox = (await c.client.req("GET", "/api/v1/notifications")).body.items;
    expect(inbox[0]).toMatchObject({ kind: "employer_posting_reviewed", data: { decision: "rejected", reason: "asks_for_money" } });
    const after = rejected.body.posting.submittedAt;
    expect((await admin.client.req("POST", `${A}/postings/${id}/review`, { decision: "approve", version: after })).status).toBe(409);

    // Closed, and a suspended company's live posting.
    const second = await published(c, { ...CONTENT, title: "Kassir" });
    await matchVacancy(second.vacancyId);
    expect((await reachable(second.vacancyId, viewer.client)).feed).toBe(true);
    const suspend = await admin.client.req("POST", `${A}/companies/${c.companyId}/suspension`, { suspended: true, reason: "fraud" });
    expect(suspend.status).toBe(200);
    expect(await reachable(second.vacancyId, viewer.client)).toEqual(hidden);
    expect((await db.query.postings.findFirst({ where: eq(postings.id, second.id) }))!.status).toBe("paused");
    expect((await c.client.req("POST", `${c.base}/${second.id}/resume`)).body.error.code).toBe("company_suspended");
    await admin.client.req("POST", `${A}/companies/${c.companyId}/suspension`, { suspended: false });
    expect(await reachable(second.vacancyId, viewer.client)).toEqual(hidden);
    await c.client.req("POST", `${c.base}/${second.id}/close`, { reason: "cancelled" });
    expect(await reachable(second.vacancyId, viewer.client)).toEqual(hidden);

    // Drafts have no vacancy at all.
    await draft(c);
    expect(await db.select().from(vacancies)).toHaveLength(2);
  });
});

describe("access", () => {
  it("is for members only; others get 404, and the flag hides it all", async () => {
    const c = await company("verified");
    const { id } = await published(c);
    const stranger = await account();
    const other = await company("verified", "Boshqa");
    expect((await stranger.client.req("GET", `${c.base}/${id}`)).status).toBe(404);
    expect((await stranger.client.req("GET", c.base)).status).toBe(404);
    expect((await stranger.client.req("POST", `${c.base}/${id}/pause`)).status).toBe(404);
    // A posting id of another company is not found under a company the caller belongs to.
    expect((await other.client.req("GET", `${other.base}/${id}`)).status).toBe(404);
    expect((await other.client.req("POST", `${other.base}/${id}/pause`)).status).toBe(404);
    expect((await other.client.req("PATCH", `${other.base}/${id}`, { content: CONTENT })).status).toBe(404);
    expect((await c.client.req("POST", `${c.base}/${id}/pause`, undefined, { "x-requested-with": "" })).status).toBe(403);
    expect((await stranger.client.req("GET", `${A}/postings`)).status).toBe(403);

    config.EMPLOYER_SIDE = "off";
    expect((await c.client.req("GET", c.base)).status).toBe(404);
  });

  it("removes a company's vacancies when deleting the account deletes the company", async () => {
    const c = await company("verified");
    const { vacancyId } = await published(c);
    const r = await c.client.req("DELETE", "/api/v1/auth/me", { confirm: "DELETE", password: "Employer-postings-test-42!" });
    expect(r.status).toBe(204);
    // Without its company the vacancy would read as a collected one, so it is removed rather than left behind.
    expect(await db.query.vacancies.findFirst({ where: eq(vacancies.id, vacancyId) })).toMatchObject({
      status: "removed",
      companyId: null,
    });
    expect(await db.select().from(postings)).toHaveLength(0);
  });

  it("refuses an application from a member of the vacancy's company", async () => {
    const c = await company("verified");
    const { vacancyId } = await published(c);
    const [match] = await db.insert(matches).values({ userId: c.user.id, vacancyId, score: 80, level: "good" }).returning();
    await expect(createApplication(c.user.id, match!.id)).rejects.toMatchObject({ code: "own_company" });
    await expect(createApplication(c.user.id, match!.id)).rejects.toBeInstanceOf(ApplicationError);
  });
});

describe("collection", () => {
  it("links a collected copy of a direct vacancy without changing it", async () => {
    const c = await company("verified");
    const { vacancyId } = await published(c);
    const before = (await db.query.vacancies.findFirst({ where: eq(vacancies.id, vacancyId) }))!;
    const [source] = await db.insert(sources).values({ kind: "telegram_channel", handle: "jobs_uz" }).returning();
    const [listing] = await db.insert(listings).values({ sourceId: source!.id, externalId: "77", rawText: "copy" }).returning();
    const result = await upsertVacancy(
      {
        title: "Buxgalter",
        company: "Oila Market",
        salaryMin: 5_000_000,
        salaryMax: null,
        salaryCurrency: "UZS",
        salaryPeriod: "month",
        salaryGross: null,
        salaryNegotiable: false,
        salaryText: null,
        city: "Tashkent",
        locationText: null,
        workFormat: null,
        schedule: null,
        experienceYearsMin: null,
        requirements: [],
        responsibilities: [],
        benefits: [],
        skills: [],
        languagesRequired: [],
        applyMethods: [{ type: "telegram", value: "someone_else" }],
        deadline: new Date(Date.now() + 90 * DAY),
        postLanguage: "uz_latn",
        redFlags: [],
      },
      { listingId: listing!.id, postedAt: new Date(), rawText: "copy", extractedBy: "heuristic" },
    );
    expect(result).toEqual({ id: vacancyId, isNew: false });
    const after = (await db.query.vacancies.findFirst({ where: eq(vacancies.id, vacancyId) }))!;
    expect({ ...after, lastCheckedAt: null }).toEqual({ ...before, lastCheckedAt: null });
    expect(after.lastCheckedAt.getTime()).toBeGreaterThanOrEqual(before.lastCheckedAt.getTime());
    expect(
      await db
        .select()
        .from(vacancyListings)
        .where(and(eq(vacancyListings.vacancyId, vacancyId), eq(vacancyListings.listingId, listing!.id))),
    ).toHaveLength(1);

    // The copy is not shown as a source of the employer's vacancy: only the employer's own posting is.
    const viewer = await candidate();
    const detail = await viewer.client.req("GET", `/api/v1/vacancies/${vacancyId}`);
    expect(detail.body.vacancy.sources.map((s: { kind: string }) => s.kind)).toEqual(["employer"]);
  });

  it("keeps an unverified company off the landing page even when a public channel carries a copy", async () => {
    config.EMPLOYER_REVIEW_UNVERIFIED = false;
    const c = await company();
    const { vacancyId } = await published(c);
    const [source] = await db.insert(sources).values({ kind: "telegram_channel", handle: "jobs_uz" }).returning();
    const [listing] = await db.insert(listings).values({ sourceId: source!.id, externalId: "78", rawText: "copy" }).returning();
    await db.insert(vacancyListings).values({ vacancyId, listingId: listing!.id });
    const pub = await new Client(app).req("GET", "/api/v1/public/jobs");
    expect(pub.body.items.map((j: { id: string }) => j.id)).not.toContain(vacancyId);
  });
});

describe("paste a post", () => {
  const TEMPLATE = [
    "Xodim kerak!",
    "Kompaniya: Oila Market",
    "Lavozim: Buxgalter",
    "Maosh: 7-9 mln so'm",
    "Manzil: Toshkent, Yunusobod",
    "Talablar:",
    "- 2 yil tajriba",
    "- 1C, Excel",
    "Murojaat: +998 90 123 45 67",
  ].join("\n");
  const PROSE =
    "Assalomu alaykum! Do‘konimiz kengaymoqda, shuning uchun mehribon va xushmuomala sotuvchi qizlarni jamoamizga taklif qilamiz. " +
    "Tajriba bo‘lmasa ham o‘rgatamiz, asosiysi xohish. Batafsil @oila_hr ga yozing.";

  it("fills the form from a template post with no AI call", async () => {
    expect(deterministicExtract({ text: TEMPLATE, images: [], url: null })).not.toBeNull();
    const c = await company();
    const r = await c.client.req("POST", `${c.base}/parse`, { text: TEMPLATE });
    expect(r.status).toBe(200);
    expect(r.body.more).toBe(0);
    expect(r.body.content).toMatchObject({ title: "Buxgalter", salaryMin: 7_000_000, salaryMax: 9_000_000, salaryCurrency: "UZS" });
    expect(r.body.content.extraContacts).toEqual([{ type: "phone", value: "+998901234567" }]);
    expect(r.body.content.description).toBe(TEMPLATE);
    expect(await db.select().from(aiUsage)).toHaveLength(0);
  });

  it("uses one AI call for prose, recorded under the employer; no AI means fill it yourself", async () => {
    expect(deterministicExtract({ text: PROSE, images: [], url: null })).toBeNull();
    const c = await company();
    const none = await c.client.req("POST", `${c.base}/parse`, { text: PROSE });
    expect(none.body).toEqual({ content: null, more: 0 });

    let calls = 0;
    const fake: AiProvider = {
      name: "custom",
      supportsImages: false,
      supportsPdf: false,
      modelFor: () => "fake-flash-lite",
      async generateObject<T>(req: GenerateObjectRequest<T>) {
        calls++;
        const vacancy = {
          title: "Sotuvchi",
          company: null,
          salary_text: null,
          salary_min: null,
          salary_max: null,
          salary_currency: null,
          salary_period: null,
          salary_gross: null,
          salary_negotiable: false,
          city: null,
          location_text: null,
          work_format: null,
          schedule: null,
          experience_years_min: 0,
          requirements: ["Xushmuomala"],
          responsibilities: [],
          benefits: ["O‘rgatamiz"],
          skills: [],
          languages_required: [],
          apply_methods: [{ type: "telegram", value: "oila_hr" }],
          deadline: null,
          red_flags: [],
        };
        const data = { kind: "vacancy", vacancies: [vacancy, { ...vacancy, title: "Kassir" }] };
        return { data: req.schema.parse(data), model: "fake-flash-lite", usage: { inputTokens: 10, outputTokens: 10 } };
      },
    };
    setAiProvider(fake);
    const r = await c.client.req("POST", `${c.base}/parse`, { text: PROSE });
    expect(r.status).toBe(200);
    expect(calls).toBe(1);
    expect(r.body.more).toBe(1);
    expect(r.body.content).toMatchObject({
      title: "Sotuvchi",
      requirements: ["Xushmuomala"],
      extraContacts: [{ type: "telegram", value: "@oila_hr" }],
    });
    const usage = await db.select().from(aiUsage);
    expect(usage).toHaveLength(1);
    expect(usage[0]!.userId).toBe(c.user.id);
    // HIRING_PLAN.md H0: hiring work is counted in the employer budget, against the company, not the member's own.
    expect(usage[0]).toMatchObject({ scope: "employer", companyId: c.companyId, task: "vacancy_extract", reason: "employer_posting" });

    // EMPLOYER_AI=off: only the rules run, no provider call.
    config.EMPLOYER_AI = "off";
    try {
      const off = await c.client.req("POST", `${c.base}/parse`, { text: `${PROSE} 3` });
      expect(off.body).toEqual({ content: null, more: 0 });
      expect(calls).toBe(1);
    } finally {
      config.EMPLOYER_AI = "on";
    }

    // A model failure is not an error for the employer.
    setAiProvider({ ...fake, generateObject: async () => Promise.reject(new Error("boom")) });
    expect((await c.client.req("POST", `${c.base}/parse`, { text: `${PROSE} 2` })).body).toEqual({ content: null, more: 0 });
  });
});

describe("messages", () => {
  it("renders the review and expiry messages in every language", () => {
    expect(missingTranslations()).toEqual([]);
    for (const locale of ["uz", "ru", "en"] as const) {
      const approved = renderText(locale, {
        kind: "employer_posting_reviewed",
        companyId: randomUUID(),
        companyName: "Oila Market",
        postingId: "p1",
        title: "Buxgalter",
        decision: "approved",
        reason: null,
      });
      expect(approved?.text).toContain("Buxgalter");
      const refused = renderText(locale, {
        kind: "employer_posting_reviewed",
        companyId: randomUUID(),
        companyName: "Oila Market",
        postingId: "p1",
        title: "Buxgalter",
        decision: "rejected",
        reason: "outside_scope",
      });
      expect(refused?.text).not.toContain("posting_reason");
      const expiring = renderText(locale, {
        kind: "employer_posting_expiring",
        companyId: randomUUID(),
        postingId: "p1",
        title: "Buxgalter",
        expiresAt: "2026-11-20T10:00:00Z",
      });
      expect(expiring?.text).toContain("20.11.2026");
      expect(expiring?.keyboard).toBeDefined();
    }
  });
});
