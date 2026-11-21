/**
 * Trust and reach (EMPLOYER_ADMIN_PLAN.md M7): the company card and reply time, the anonymous public vacancy page,
 * the admin summary, and the optional channel of verified vacancies (with a fake Telegram transport).
 */
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { setAiProvider } from "../src/ai/index.js";
import { config } from "../src/config.js";
import { db, sqlClient } from "../src/db/client.js";
import { applications, companies, listings, postings, sources, submissions, users, vacancies, vacancyListings } from "../src/db/schema.js";
import { buildServer, type App } from "../src/http/server.js";
import { missingTranslations } from "../src/i18n.js";
import { stopQueue } from "../src/jobs/queue.js";
import { employerSummary } from "../src/modules/admin/employers.js";
import { clearReplyDaysCache, REPLY_MIN_SAMPLE } from "../src/modules/employers/company-card.js";
import {
  channelText,
  DESCRIPTION_LIMIT,
  setJobsChannelTransport,
  withdrawFromJobsChannel,
  withdrawnText,
  type JobsChannelTransport,
} from "../src/modules/employers/jobs-channel.js";
import { runEmployerMaintenance } from "../src/modules/employers/maintenance.js";
import { assignSlug } from "../src/modules/employers/slug.js";
import { Client, resetDb } from "./helpers.js";

const onActivity = vi.fn();
let app: App;
const saved = { web: config.WEB_APP_URL, channel: config.TELEGRAM_JOBS_CHANNEL };
beforeAll(async () => {
  app = await buildServer({ onActivity });
  await app.ready();
  config.WEB_APP_URL = "https://app.example.uz";
});
beforeEach(async () => {
  config.EMPLOYER_SIDE = "on";
  config.EMPLOYER_REVIEW_UNVERIFIED = true;
  config.TELEGRAM_JOBS_CHANNEL = "";
  setAiProvider(null);
  setJobsChannelTransport(null);
  clearReplyDaysCache();
  onActivity.mockClear();
  await resetDb();
});
afterAll(async () => {
  config.EMPLOYER_SIDE = "off";
  config.WEB_APP_URL = saved.web;
  config.TELEGRAM_JOBS_CHANNEL = saved.channel;
  setJobsChannelTransport(null);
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
  mustHaves: ["2 yil tajriba"],
  benefits: ["Bepul tushlik"],
  skills: ["1C", "Excel"],
  languagesRequired: [],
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
  const res = await client.req("POST", "/api/v1/auth/register", { email, password: "Employer-trust-test-42!", locale: "en" });
  expect(res.status).toBe(201);
  const [user] = await db.update(users).set({ role }).where(eq(users.email, email)).returning();
  return { client, user: user! };
}

async function company(opts: { verified?: boolean; name?: string } = {}) {
  const owner = await account();
  const r = await owner.client.req("POST", `${E}/companies`, { name: opts.name ?? "Oila Market", kind: "company", city: "toshkent" });
  expect(r.status).toBe(201);
  const companyId = r.body.company.id as string;
  await owner.client.req("PATCH", `${E}/companies/${companyId}`, {
    about: "Oziq-ovqat do‘konlari tarmog‘i.",
    size: "51-200",
    website: "https://oilamarket.uz",
    telegram: "@oilamarket",
    phone: "+998712000000",
  });
  if (opts.verified !== false) {
    await db.update(companies).set({ verification: "verified", verifiedAt: new Date() }).where(eq(companies.id, companyId));
  }
  return { ...owner, companyId, base: `${E}/companies/${companyId}` };
}

async function posted(c: Awaited<ReturnType<typeof company>>, content: Record<string, unknown> = CONTENT) {
  const d = await c.client.req("POST", `${c.base}/postings`, { content });
  expect(d.status).toBe(201);
  const p = await c.client.req("POST", `${c.base}/postings/${d.body.posting.id}/publish`);
  expect(p.status, JSON.stringify(p.body)).toBe(200);
  return { postingId: d.body.posting.id as string, vacancyId: p.body.posting.vacancyId as string | null, outcome: p.body.outcome };
}

const pub = (id: string) => new Client(app).req("GET", `/api/v1/public/vacancies/${id}`);

async function collected() {
  const [source] = await db
    .insert(sources)
    .values({ kind: "telegram_channel", handle: `jobs_${Date.now()}` })
    .returning();
  const [v] = await db
    .insert(vacancies)
    .values({
      title: "Kassir",
      company: "Some Shop",
      description: "Kassir kerak. Tel: +998901112233",
      applyMethods: [{ type: "phone", value: "+998901112233" }],
      fingerprint: randomUUID(),
      searchText: "kassir",
    })
    .returning();
  const [listing] = await db.insert(listings).values({ sourceId: source!.id, externalId: randomUUID(), rawText: "x" }).returning();
  await db.insert(vacancyListings).values({ vacancyId: v!.id, listingId: listing!.id });
  return v!;
}

/** Submissions written directly: the reply-time rule reads only their times. */
async function submission(companyId: string, vacancyId: string, deliveredDaysAgo: number, answeredAfterDays: number | null) {
  const [u] = await db
    .insert(users)
    .values({ email: `${randomUUID()}@example.com` })
    .returning();
  const [a] = await db
    .insert(applications)
    .values({ userId: u!.id, vacancyId, channel: "platform", target: "", language: "uz", status: "submitted" })
    .returning();
  const deliveredAt = new Date(Date.now() - deliveredDaysAgo * DAY);
  const [row] = await db
    .insert(submissions)
    .values({
      applicationId: a!.id,
      vacancyId,
      companyId,
      candidateUserId: u!.id,
      stage: answeredAfterDays === null ? "new" : "contacted",
      deliveredAt,
      firstActionAt: answeredAfterDays === null ? null : new Date(deliveredAt.getTime() + answeredAfterDays * DAY + 3_600_000),
      answeredAt: answeredAfterDays === null ? null : new Date(deliveredAt.getTime() + answeredAfterDays * DAY + 3_600_000),
    })
    .returning({ id: submissions.id });
  return row!.id;
}

describe("public vacancy page", () => {
  it("shows a live direct vacancy to anyone, with the company card and nothing private", async () => {
    const c = await company();
    const { vacancyId } = await posted(c);
    const r = await pub(vacancyId!);
    expect(r.status).toBe(200);
    expect(r.headers["cache-control"]).toBe("public, max-age=60");
    const v = r.body.vacancy;
    expect(Object.keys(v).sort()).toEqual(
      [
        "benefits",
        "city",
        "company",
        "description",
        "id",
        "locationText",
        // H9: the employer's screening questions (no answers).
        "questions",
        "requirements",
        "responsibilities",
        "salaryCurrency",
        "salaryGross",
        "salaryMax",
        "salaryMin",
        "salaryNegotiable",
        "salaryPeriod",
        "schedule",
        "title",
        // H10: the second language, when it is current.
        "translations",
        "workFormat",
      ].sort(),
    );
    expect(Object.keys(v.company).sort()).toEqual(
      // H11: the answer rate, the logo and the public page address (verified companies only).
      [
        "about",
        "answerRate",
        "city",
        "kind",
        "logoUrl",
        "name",
        "replyDays",
        "since",
        "size",
        "slug",
        "telegram",
        "verified",
        "website",
      ].sort(),
    );
    expect(v.company).toMatchObject({ name: "Oila Market", verified: true, size: "51-200", replyDays: null });
    // No contact of any kind: the extra phone, the company phone, apply methods.
    const text = JSON.stringify(r.body);
    expect(text).not.toContain("+998901234567");
    expect(text).not.toContain("+998712000000");
    expect(text).not.toContain("platform");
    expect(text).not.toContain(c.user.email!);
    // H11: the public company page and the link preview carry no contact either.
    const slug = await assignSlug(c.companyId);
    const page = await new Client(app).req("GET", `/api/v1/public/companies/${slug}`);
    expect(page.status).toBe(200);
    const preview = await app.inject({ method: "GET", url: `/api/v1/public/share/v/${vacancyId}` });
    for (const body of [JSON.stringify(page.body), preview.body]) {
      for (const secret of ["+998901234567", "+998712000000", c.user.email!, c.user.id, c.companyId, "storageKey"]) {
        expect(body, secret).not.toContain(secret);
      }
    }
    // A signed-in visitor reading it does not wake collection or matching.
    const reader = await account();
    onActivity.mockClear();
    expect((await reader.client.req("GET", `/api/v1/public/vacancies/${vacancyId}`)).status).toBe(200);
    expect(onActivity).not.toHaveBeenCalled();
  });

  it("answers 404 for collected, paused, pending, removed, suspended and unknown vacancies, and 410 once closed", async () => {
    const other = await collected();
    expect((await pub(other.id)).status).toBe(404);
    expect((await pub(randomUUID())).status).toBe(404);

    const unverified = await company({ verified: false, name: "New Shop" });
    const pending = await posted(unverified);
    expect(pending.outcome).toBe("pending_review");
    const pendingVacancy = (await db.query.postings.findFirst({ where: eq(postings.id, pending.postingId) }))!.vacancyId;
    expect(pendingVacancy).toBeNull();

    const c = await company();
    const live = await posted(c);
    expect((await c.client.req("POST", `${c.base}/postings/${live.postingId}/pause`)).status).toBe(200);
    expect((await pub(live.vacancyId!)).status).toBe(404);
    expect((await c.client.req("POST", `${c.base}/postings/${live.postingId}/resume`)).status).toBe(200);
    expect((await pub(live.vacancyId!)).status).toBe(200);

    await db.update(companies).set({ suspendedAt: new Date(), suspendedReason: "fraud" }).where(eq(companies.id, c.companyId));
    expect((await pub(live.vacancyId!)).status).toBe(404);
    await db.update(companies).set({ suspendedAt: null, suspendedReason: null }).where(eq(companies.id, c.companyId));

    await db.update(vacancies).set({ status: "removed" }).where(eq(vacancies.id, live.vacancyId!));
    expect((await pub(live.vacancyId!)).status).toBe(404);
    await db.update(vacancies).set({ status: "active" }).where(eq(vacancies.id, live.vacancyId!));

    expect((await c.client.req("POST", `${c.base}/postings/${live.postingId}/close`, { reason: "filled" })).status).toBe(200);
    const closed = await pub(live.vacancyId!);
    expect(closed.status).toBe(410);
    expect(closed.body.error.code).toBe("vacancy_closed");
  });

  it("is unknown while the employer side is off", async () => {
    const c = await company();
    const { vacancyId } = await posted(c);
    config.EMPLOYER_SIDE = "off";
    expect((await pub(vacancyId!)).status).toBe(404);
  });
});

describe("company card on the vacancy detail", () => {
  it("is null for collected vacancies and carries the verified mark only for a verified company", async () => {
    const reader = await account();
    const other = await collected();
    const r0 = await reader.client.req("GET", `/api/v1/vacancies/${other.id}`);
    expect(r0.status).toBe(200);
    expect(r0.body.vacancy.companyCard).toBeNull();

    config.EMPLOYER_REVIEW_UNVERIFIED = false;
    const plain = await company({ verified: false, name: "Plain Shop" });
    const p = await posted(plain);
    expect(p.outcome).toBe("published");
    const r1 = await reader.client.req("GET", `/api/v1/vacancies/${p.vacancyId}`);
    expect(r1.body.vacancy.company).toBe("Plain Shop");
    expect(r1.body.vacancy.companyCard).toMatchObject({ name: "Plain Shop", verified: false, website: "https://oilamarket.uz" });
    expect(r1.body.vacancy.companyCard).not.toHaveProperty("phone");

    await db.update(companies).set({ verification: "verified" }).where(eq(companies.id, plain.companyId));
    const r2 = await reader.client.req("GET", `/api/v1/vacancies/${p.vacancyId}`);
    expect(r2.body.vacancy.companyCard.verified).toBe(true);
  });

  it("shows the reply time only with at least five answered applications in the last 90 days", async () => {
    const reader = await account();
    const c = await company();
    const { vacancyId } = await posted(c);
    const card = async () => {
      clearReplyDaysCache();
      return (await reader.client.req("GET", `/api/v1/vacancies/${vacancyId}`)).body.vacancy.companyCard.replyDays;
    };
    for (const days of [1, 2, 2, 4]) await submission(c.companyId, vacancyId!, 10, days);
    // Unanswered and old applications do not count toward the five.
    await submission(c.companyId, vacancyId!, 5, null);
    await submission(c.companyId, vacancyId!, 120, 0);
    // A silent shortlist is a first action but not an answer (D19): it does not count either.
    const silent = await submission(c.companyId, vacancyId!, 10, 0);
    await db.update(submissions).set({ stage: "shortlisted", answeredAt: null }).where(eq(submissions.id, silent));
    expect(REPLY_MIN_SAMPLE).toBe(5);
    expect(await card()).toBeNull();
    await submission(c.companyId, vacancyId!, 20, 9);
    // 1, 2, 2, 4, 9 → median 2 whole days.
    expect(await card()).toBe(2);
  });

  it("caches the reply time for an hour", async () => {
    const reader = await account();
    const c = await company();
    const { vacancyId } = await posted(c);
    const read = async () => (await reader.client.req("GET", `/api/v1/vacancies/${vacancyId}`)).body.vacancy.companyCard.replyDays;
    expect(await read()).toBeNull();
    for (let i = 0; i < 5; i++) await submission(c.companyId, vacancyId!, 10, 3);
    expect(await read()).toBeNull();
    clearReplyDaysCache();
    expect(await read()).toBe(3);
  });
});

describe("admin employers summary", () => {
  it("counts companies, live postings and applications answered in time, for admins only", async () => {
    const c = await company();
    const { vacancyId } = await posted(c);
    await company({ verified: false, name: "Second" });
    await submission(c.companyId, vacancyId!, 10, 2);
    await submission(c.companyId, vacancyId!, 9, 8);
    await submission(c.companyId, vacancyId!, 8, null);
    await submission(c.companyId, vacancyId!, 2, null); // too recent to count as late
    await submission(c.companyId, vacancyId!, 40, 1); // outside 30 days

    const admin = await account("admin");
    const r = await admin.client.req("GET", "/api/v1/admin/employers/summary?days=30");
    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      days: 30,
      companies: { unverified: 1, pending: 0, verified: 1, rejected: 0, suspended: 0 },
      liveDirectPostings: 1,
      platformApplications: 4,
      answeredWithin7d: 1 / 3,
      medianDaysToFirstAction: 2,
    });
    // In the last 7 days only the recent, unanswered application: nothing is due yet, so no share and no median.
    const empty = await employerSummary(7);
    expect(empty).toMatchObject({ platformApplications: 1, answeredWithin7d: null, medianDaysToFirstAction: null });
    const candidate = await account();
    expect((await candidate.client.req("GET", "/api/v1/admin/employers/summary")).status).toBe(403);
  });
});

describe("channel of verified vacancies", () => {
  function fakeChannel() {
    const sent: Array<{ chat: string; html: string; button: { text: string; url: string } | null }> = [];
    const edited: Array<{ chat: string; messageId: number; html: string }> = [];
    const removed: number[] = [];
    let next = 100;
    const transport: JobsChannelTransport = {
      send: vi.fn(async (chat, html, button) => {
        sent.push({ chat, html, button });
        return next++;
      }),
      edit: vi.fn(async (chat, messageId, html) => {
        edited.push({ chat, messageId, html });
      }),
      remove: vi.fn(async (_chat, messageId) => {
        removed.push(messageId);
      }),
    };
    setJobsChannelTransport(transport);
    return { sent, edited, removed };
  }

  it("posts nothing while TELEGRAM_JOBS_CHANNEL is empty", async () => {
    const fake = fakeChannel();
    const c = await company();
    const { postingId } = await posted(c);
    expect(fake.sent).toHaveLength(0);
    expect((await db.query.postings.findFirst({ where: eq(postings.id, postingId) }))!.channelMessageId).toBeNull();
  });

  it("sends one message per verified live posting, and marks it closed when the posting closes", async () => {
    config.TELEGRAM_JOBS_CHANNEL = "@ish_vakansiyalar";
    const fake = fakeChannel();
    const c = await company();
    const long = { ...CONTENT, description: `${"Ishonchli jamoa. ".repeat(60)}<b>oxiri</b>` };
    const { postingId, vacancyId } = await posted(c, long);
    expect(fake.sent).toHaveLength(1);
    const [msg] = fake.sent;
    expect(msg!.chat).toBe("@ish_vakansiyalar");
    expect(msg!.button).toEqual({ text: "Batafsil va ariza berish", url: `https://app.example.uz/v/${vacancyId}` });
    expect(msg!.html).toContain("<b>Buxgalter</b>");
    expect(msg!.html).toContain("Oila Market");
    expect(msg!.html).not.toContain("+998");
    expect(msg!.html).not.toContain("oxiri");
    expect((await db.query.postings.findFirst({ where: eq(postings.id, postingId) }))!.channelMessageId).toBe(100);

    // Editing, pausing and resuming the live posting does not post again.
    const edit = await c.client.req("PATCH", `${c.base}/postings/${postingId}`, { content: { ...long, title: "Bosh buxgalter" } });
    expect(edit.status, JSON.stringify(edit.body)).toBe(200);
    await c.client.req("POST", `${c.base}/postings/${postingId}/pause`);
    await c.client.req("POST", `${c.base}/postings/${postingId}/resume`);
    expect(fake.sent).toHaveLength(1);

    expect((await c.client.req("POST", `${c.base}/postings/${postingId}/close`, { reason: "filled" })).status).toBe(200);
    expect(fake.edited).toHaveLength(1);
    expect(fake.edited[0]).toMatchObject({ chat: "@ish_vakansiyalar", messageId: 100 });
    expect(fake.edited[0]!.html).toContain("Bu vakansiya yopildi.");
  });

  it("skips unverified companies, even after an admin approves their posting", async () => {
    config.TELEGRAM_JOBS_CHANNEL = "@ish_vakansiyalar";
    const fake = fakeChannel();
    const c = await company({ verified: false });
    const { postingId, outcome } = await posted(c);
    expect(outcome).toBe("pending_review");
    const admin = await account("admin");
    const queue = await admin.client.req("GET", "/api/v1/admin/postings?status=pending_review");
    const item = queue.body.items.find((i: { id: string }) => i.id === postingId);
    const r = await admin.client.req("POST", `/api/v1/admin/postings/${postingId}/review`, {
      decision: "approve",
      version: item.submittedAt,
    });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect((await db.query.postings.findFirst({ where: eq(postings.id, postingId) }))!.status).toBe("published");
    expect(fake.sent).toHaveLength(0);
  });

  it("keeps the posting live when Telegram fails, and tries again on the next publication", async () => {
    config.TELEGRAM_JOBS_CHANNEL = "-1001234567890";
    let fail = true;
    const sent: string[] = [];
    setJobsChannelTransport({
      send: async (chat) => {
        if (fail) throw new Error("Bad Request: chat not found");
        sent.push(chat);
        return 7;
      },
      edit: async () => {
        throw new Error("message is not modified");
      },
      remove: async () => {
        throw new Error("message can't be deleted");
      },
    });
    const c = await company();
    const { postingId } = await posted(c);
    const row = await db.query.postings.findFirst({ where: eq(postings.id, postingId) });
    expect(row!.status).toBe("published");
    expect(row!.channelMessageId).toBeNull();
    fail = false;
    await c.client.req("POST", `${c.base}/postings/${postingId}/pause`);
    await c.client.req("POST", `${c.base}/postings/${postingId}/resume`);
    expect(sent).toEqual(["-1001234567890"]);
    // A failing edit on close is logged, not an error.
    expect((await c.client.req("POST", `${c.base}/postings/${postingId}/close`, { reason: "cancelled" })).status).toBe(200);
  });

  it("marks postings closed by the daily job", async () => {
    config.TELEGRAM_JOBS_CHANNEL = "@ish_vakansiyalar";
    const fake = fakeChannel();
    const c = await company();
    const { postingId } = await posted(c);
    await db
      .update(postings)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(postings.id, postingId));
    expect((await runEmployerMaintenance()).closed).toBe(1);
    expect(fake.edited).toHaveLength(1);
    expect((await runEmployerMaintenance()).closed).toBe(0);
    expect(fake.edited).toHaveLength(1);
  });

  it("withdraws the message when an admin takes the vacancy down, suspends the company or it loses verification", async () => {
    config.TELEGRAM_JOBS_CHANNEL = "@ish_vakansiyalar";
    const fake = fakeChannel();
    const admin = await account("admin");
    const message = async (postingId: string) =>
      (await db.query.postings.findFirst({ where: eq(postings.id, postingId) }))!.channelMessageId;

    const a = await company({ name: "Taken Down" });
    const down = await posted(a);
    const r1 = await admin.client.req("POST", `/api/v1/admin/vacancies/${down.vacancyId}/status`, { status: "removed", reason: "fake" });
    expect(r1.status, JSON.stringify(r1.body)).toBe(200);
    expect(await message(down.postingId)).toBe(-1);

    const b = await company({ name: "Suspended" });
    const sus = await posted(b);
    const r2 = await admin.client.req("POST", `/api/v1/admin/companies/${b.companyId}/suspension`, { suspended: true, reason: "fraud" });
    expect(r2.status, JSON.stringify(r2.body)).toBe(200);
    expect(await message(sus.postingId)).toBe(-1);

    const c = await company({ name: "Renamed" });
    const ren = await posted(c);
    expect((await c.client.req("PATCH", c.base, { name: "Renamed Group" })).status).toBe(200);
    expect(await message(ren.postingId)).toBe(-1);

    expect(fake.sent).toHaveLength(3);
    expect(fake.removed).toEqual([100, 101, 102]);
    // A withdrawn message is never edited or posted again.
    const r3 = await admin.client.req("POST", `/api/v1/admin/vacancies/${down.vacancyId}/status`, { status: "active", reason: "ok" });
    expect(r3.status, JSON.stringify(r3.body)).toBe(200);
    await c.client.req("POST", `${c.base}/postings/${ren.postingId}/close`, { reason: "filled" });
    expect(fake.sent).toHaveLength(3);
    expect(fake.edited).toHaveLength(0);
  });

  it("takes a message down again when the company is suspended while it is being sent", async () => {
    config.TELEGRAM_JOBS_CHANNEL = "@ish_vakansiyalar";
    const removed: number[] = [];
    const edits: string[] = [];
    let companyId = "";
    setJobsChannelTransport({
      send: async () => {
        // The admin suspends the company while Telegram is still answering.
        await db.update(companies).set({ suspendedAt: new Date(), suspendedReason: "fraud" }).where(eq(companies.id, companyId));
        await withdrawFromJobsChannel({ companyId });
        return 55;
      },
      edit: async (_chat, _id, html) => {
        edits.push(html);
      },
      remove: async (_chat, id) => {
        removed.push(id);
        if (removed.length > 1) throw new Error("message can't be deleted");
      },
    });
    const c = await company();
    companyId = c.companyId;
    const { postingId } = await posted(c);
    expect(removed).toEqual([55]);
    expect((await db.query.postings.findFirst({ where: eq(postings.id, postingId) }))!.channelMessageId).toBe(-1);

    // When Telegram refuses a deletion, the fallback edit names neither the company nor the badge.
    const html = withdrawnText({ title: "Buxgalter" });
    expect(html).toContain("Bu vakansiya endi mavjud emas.");
    expect(html).not.toContain("Oila Market");
    expect(html).not.toContain("Tasdiqlangan");
    expect(edits).toEqual([]);
  });

  it("never lets the channel become a collection source", async () => {
    config.TELEGRAM_JOBS_CHANNEL = "@Ish_Vakansiyalar";
    const admin = await account("admin");
    const r = await admin.client.req("POST", "/api/v1/admin/sources", { handle: "https://t.me/ish_vakansiyalar" });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe("jobs_channel_source");
  });

  it("escapes employer text and shortens the description", () => {
    const html = channelText(
      {
        title: "<script>",
        description: "x".repeat(DESCRIPTION_LIMIT + 50),
        salaryMin: null,
        salaryMax: null,
        salaryCurrency: null,
        salaryNegotiable: true,
        city: "Toshkent",
        locationText: null,
        workFormat: "remote",
      } as never,
      "A & B",
    );
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("A &amp; B");
    expect(html).toContain("Toshkent · Masofaviy");
    expect(html).toContain(`${"x".repeat(DESCRIPTION_LIMIT)}…`);
    expect(html).not.toContain("x".repeat(DESCRIPTION_LIMIT + 1));
    expect(missingTranslations()).toEqual([]);
  });
});
