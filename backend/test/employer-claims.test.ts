/**
 * Claiming collected vacancies (EMPLOYER_ADMIN_PLAN.md M8): the proof (a member's Telegram username or verified phone),
 * who may claim, what a claim keeps (the vacancy id, matches, other contacts), new applications reaching the inbox,
 * later collected copies, and the admin's unclaim. Telegram is a fake transport; no AI provider is configured.
 */
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { setAiProvider } from "../src/ai/index.js";
import { config } from "../src/config.js";
import { db, sqlClient } from "../src/db/client.js";
import {
  companies,
  events,
  listings,
  matches,
  notifications,
  postings,
  sources,
  submissions,
  users,
  vacancies,
  vacancyListings,
  type ApplyMethod,
  type PostingContent,
} from "../src/db/schema.js";
import type { App } from "../src/http/server.js";
import { missingTranslations, t } from "../src/i18n.js";
import { stopQueue } from "../src/jobs/queue.js";
import { sendApplication } from "../src/modules/applications/sending.js";
import { prepareApplication } from "../src/modules/applications/service.js";
import { claimProof, contentFromVacancy, memberIdentities, telegramHandle } from "../src/modules/employers/claims.js";
import { setJobsChannelTransport, type JobsChannelTransport } from "../src/modules/employers/jobs-channel.js";
import { toVacancy } from "../src/modules/employers/posting-content.js";
import { matchVacancy } from "../src/modules/matching/service.js";
import { renderText } from "../src/modules/notifications/telegram-channel.js";
import { upsertVacancy } from "../src/modules/vacancies/pipeline.js";
import { Client, newApp, resetDb } from "./helpers.js";

let app: App;
const saved = { web: config.WEB_APP_URL, channel: config.TELEGRAM_JOBS_CHANNEL, limit: config.EMPLOYER_MAX_ACTIVE_VERIFIED };
beforeAll(async () => {
  app = await newApp();
  config.WEB_APP_URL = "https://app.example.uz";
});
beforeEach(async () => {
  config.EMPLOYER_SIDE = "on";
  config.TELEGRAM_JOBS_CHANNEL = "";
  config.EMPLOYER_MAX_ACTIVE_VERIFIED = saved.limit;
  setAiProvider(null);
  setJobsChannelTransport(null);
  await resetDb();
});
afterAll(async () => {
  config.EMPLOYER_SIDE = "off";
  config.WEB_APP_URL = saved.web;
  config.TELEGRAM_JOBS_CHANNEL = saved.channel;
  config.EMPLOYER_MAX_ACTIVE_VERIFIED = saved.limit;
  setJobsChannelTransport(null);
  await app.close();
  await stopQueue();
  await sqlClient.end();
});

const E = "/api/v1/employer";
const PASSWORD = "Employer-claims-test-42!";
const later = (minutes: number) => new Date(Date.now() + minutes * 60_000);

const POST: PostingContent = {
  title: "Buxgalter",
  description: "Oila Market do‘konlar tarmog‘iga tajribali buxgalter kerak. Birlamchi hujjatlar, 1C da hisob yuritish va oylik hisobotlar.",
  responsibilities: ["1C da hisob yuritish"],
  requirements: ["2 yil tajriba", "1C va Excel"],
  skills: ["1C", "Excel"],
  languagesRequired: ["Russian"],
  salaryMin: 7_000_000,
  salaryMax: 9_000_000,
  salaryCurrency: "UZS",
  salaryPeriod: "month",
  city: "Toshkent",
  workFormat: "office",
};

async function account(name: string | null = null) {
  const client = new Client(app);
  const email = `${randomUUID()}@example.com`;
  const res = await client.req("POST", "/api/v1/auth/register", { email, password: PASSWORD, locale: "en" });
  expect(res.status).toBe(201);
  const [user] = await db.update(users).set({ displayName: name }).where(eq(users.email, email)).returning();
  return { client, user: user! };
}

/** A company whose owner signed in with Telegram as `telegram` and/or verified `phone`. */
async function employer(opts: { name?: string; verified?: boolean; telegram?: string | null; phone?: string | null } = {}) {
  const owner = await account("Owner Person");
  const r = await owner.client.req("POST", `${E}/companies`, { name: opts.name ?? "Oila Market", kind: "company", city: "toshkent" });
  expect(r.status).toBe(201);
  const companyId = r.body.company.id as string;
  if (opts.verified !== false) {
    await db.update(companies).set({ verification: "verified", verifiedAt: new Date() }).where(eq(companies.id, companyId));
  }
  const telegram = opts.telegram === undefined ? "Oila_HR" : opts.telegram;
  const identity = {
    ...(telegram ? { telegramId: Math.floor(Math.random() * 1e12), telegramUsername: telegram } : {}),
    ...(opts.phone ? { phone: opts.phone, phoneVerifiedAt: new Date() } : {}),
  };
  if (Object.keys(identity).length) await db.update(users).set(identity).where(eq(users.id, owner.user.id));
  return { ...owner, companyId, base: `${E}/companies/${companyId}` };
}

async function admin() {
  const a = await account("Admin Person");
  await db.update(users).set({ role: "admin" }).where(eq(users.id, a.user.id));
  return a;
}

async function source(kind: "telegram_channel" | "hh" | "manual" = "telegram_channel") {
  const [row] = await db
    .insert(sources)
    .values({ kind, handle: `${kind}_${randomUUID().slice(0, 8)}` })
    .returning();
  return row!;
}

/** How a channel post writes its contacts: "@handle" or a t.me link, the phone and the email as typed. */
const contactLines = (methods: ApplyMethod[]) => methods.map((m) => `Murojaat: ${m.value}`).join("\n");

/**
 * A vacancy collected from a channel, through the real pipeline, with these ways to apply written in the post (or
 * `text` instead, for a post that does not show them).
 */
async function collected(
  applyMethods: ApplyMethod[],
  opts: { title?: string; company?: string | null; kind?: "telegram_channel" | "hh" | "manual"; text?: string } = {},
) {
  const src = await source(opts.kind);
  const built = toVacancy({ ...POST, title: opts.title ?? POST.title }, "unused", opts.company ?? "Oila Market MChJ");
  const { vacancy } = built;
  const rawText = opts.text ?? `${built.rawText}\n${contactLines(applyMethods)}`;
  const [listing] = await db.insert(listings).values({ sourceId: src.id, externalId: randomUUID(), rawText }).returning();
  const v = { ...vacancy, applyMethods, company: opts.company === undefined ? "Oila Market MChJ" : opts.company };
  const { id } = await upsertVacancy(v, { postedAt: new Date(), rawText, extractedBy: "heuristic", listingId: listing!.id });
  return id;
}

const vacancyOf = async (id: string) => (await db.query.vacancies.findFirst({ where: eq(vacancies.id, id) }))!;
const claimable = (c: { client: Client; base: string }) => c.client.req("GET", `${c.base}/claimable`);
const claim = (c: { client: Client; base: string }, vacancyId: string) => c.client.req("POST", `${c.base}/claims`, { vacancyId });

const OWN_TELEGRAM: ApplyMethod = { type: "telegram", value: "https://t.me/oila_hr" };
const OWN_EMAIL: ApplyMethod = { type: "email", value: "hr@oilamarket.uz" };

describe("proof", () => {
  it("reads Telegram usernames in every form, ignoring case", () => {
    for (const v of ["@Oila_HR", "oila_hr", "t.me/oila_hr", "https://t.me/Oila_HR", "https://telegram.me/oila_hr/"]) {
      expect(telegramHandle(v)).toBe("oila_hr");
    }
    expect(telegramHandle("https://t.me/oila_hr/123")).toBeNull();
    expect(telegramHandle("hr@oilamarket.uz")).toBeNull();
  });

  it("accepts a member's Telegram username or verified phone, never an email", () => {
    const ids = { telegram: new Set(["oila_hr"]), phones: new Set(["+998901234567"]) };
    expect(claimProof([{ type: "telegram", value: "@OILA_HR" }], ids)).toBe("telegram");
    expect(claimProof([{ type: "phone", value: "90 123-45-67" }], ids)).toBe("phone");
    expect(claimProof([{ type: "email", value: "oila_hr@gmail.com" }], ids)).toBeNull();
    expect(claimProof([{ type: "url", value: "https://t.me/oila_hr" }], ids)).toBeNull();
    expect(claimProof([{ type: "phone", value: "+7 901 234 56 67" }], ids)).toBeNull();
  });
});

describe("claimable vacancies", () => {
  it("lists collected vacancies naming a member's Telegram username or verified phone, newest first", async () => {
    const emp = await employer({ phone: "+998901234567" });
    const byTelegram = await collected([OWN_TELEGRAM, OWN_EMAIL]);
    await new Promise((r) => setTimeout(r, 5));
    const byPhone = await collected([{ type: "phone", value: "+998 90 123 45 67" }], { title: "Kassir", company: null });
    // Not theirs, or nothing that proves it.
    await collected([{ type: "telegram", value: "@someone_else" }], { title: "Haydovchi" });
    await collected([{ type: "email", value: "hr@oilamarket.uz" }], { title: "Omborchi" });
    // A candidate's own manual copy is never public.
    await collected([OWN_TELEGRAM], { title: "Sotuvchi", kind: "manual" });

    const r = await claimable(emp);
    expect(r.status).toBe(200);
    expect(r.body.items.map((i: { vacancyId: string }) => i.vacancyId)).toEqual([byPhone, byTelegram]);
    expect(r.body.items[0]).toMatchObject({ title: "Kassir", proof: "phone", sources: ["telegram_channel"] });
    expect(r.body.items[1]).toMatchObject({ title: "Buxgalter", company: "Oila Market MChJ", proof: "telegram", salaryMin: 7_000_000 });
  });

  it("does not count a username typed without signing in with Telegram, an unverified phone or a suspended member", async () => {
    const emp = await employer({ telegram: null });
    await db
      .update(users)
      .set({ telegramUsername: "oila_hr", phone: "+998901234567", phoneVerifiedAt: null })
      .where(eq(users.id, emp.user.id));
    await collected([OWN_TELEGRAM, { type: "phone", value: "+998901234567" }]);
    expect((await claimable(emp)).body.items).toEqual([]);

    // A suspended member proves nothing for the company (their own requests are refused anyway).
    const other = await employer({ name: "Boshqa", phone: "+998901234568" });
    expect((await memberIdentities(other.companyId)).telegram).toEqual(new Set(["oila_hr"]));
    await db.update(users).set({ status: "suspended", suspendedReason: "other" }).where(eq(users.id, other.user.id));
    expect(await memberIdentities(other.companyId)).toEqual({ telegram: new Set(), phones: new Set() });
  });

  it("leaves out expired, flagged, hidden and already claimed vacancies", async () => {
    const emp = await employer();
    const expired = await collected([OWN_TELEGRAM], { title: "Kassir" });
    await db.update(vacancies).set({ status: "expired" }).where(eq(vacancies.id, expired));
    const flagged = await collected([OWN_TELEGRAM], { title: "Omborchi" });
    await db
      .update(vacancies)
      .set({ flags: [{ code: "asks_for_money", severity: "danger" }] })
      .where(eq(vacancies.id, flagged));
    const hidden = await collected([OWN_TELEGRAM], { title: "Haydovchi" });
    await db.update(vacancies).set({ scamScore: 100 }).where(eq(vacancies.id, hidden));
    const theirs = await collected([OWN_TELEGRAM]);
    expect((await claim(emp, theirs)).status).toBe(201);
    expect((await claimable(emp)).body.items).toEqual([]);
    for (const id of [expired, flagged, hidden]) expect((await claim(emp, id)).status).toBe(404);
  });
});

describe("claiming", () => {
  it("by Telegram: a live posting on the same vacancy, platform first, other contacts kept, matches untouched", async () => {
    const emp = await employer();
    const vacancyId = await collected([OWN_TELEGRAM, OWN_EMAIL]);
    const c = await candidate(vacancyId);
    const before = await vacancyOf(vacancyId);

    const r = await claim(emp, vacancyId);
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const posting = r.body.posting;
    expect(posting).toMatchObject({ origin: "claimed", status: "published", vacancyId, missing: [] });
    expect(posting.content).toMatchObject({
      title: "Buxgalter",
      salaryMin: 7_000_000,
      city: "Toshkent",
      extraContacts: [{ type: "telegram", value: "@oila_hr" }],
    });

    const after = await vacancyOf(vacancyId);
    expect(after.id).toBe(before.id);
    expect(after.companyId).toBe(emp.companyId);
    expect(after.company).toBe("Oila Market");
    expect(after.applyMethods).toEqual([{ type: "platform", value: posting.id }, OWN_TELEGRAM, OWN_EMAIL]);
    expect(after.title).toBe(before.title);
    expect(after.firstSeenAt).toEqual(before.firstSeenAt);
    const match = await db.query.matches.findFirst({ where: eq(matches.id, c.matchId) });
    expect(match?.vacancyId).toBe(vacancyId);

    const [event] = await db.select().from(events).where(eq(events.type, "company.vacancy_claimed"));
    expect(event).toMatchObject({ actor: "employer", entityType: "company", entityId: emp.companyId });
    expect(event!.data).toEqual({ vacancyId, postingId: posting.id, claimProof: "telegram" });

    // The posting behaves like any other: listed with the company's postings.
    const list = await emp.client.req("GET", `${emp.base}/postings`);
    expect(list.body.items.map((p: { id: string }) => p.id)).toEqual([posting.id]);
  });

  it("by a member's verified phone", async () => {
    const emp = await employer({ telegram: null, phone: "+998901234567" });
    const vacancyId = await collected([{ type: "phone", value: "(90) 123-45-67" }]);
    const r = await claim(emp, vacancyId);
    expect(r.status).toBe(201);
    const [event] = await db.select().from(events).where(eq(events.type, "company.vacancy_claimed"));
    expect(event!.data.claimProof).toBe("phone");
  });

  it("sends new applications to the company's inbox", async () => {
    const emp = await employer();
    const vacancyId = await collected([OWN_TELEGRAM, OWN_EMAIL]);
    const c = await candidate(vacancyId);
    expect((await claim(emp, vacancyId)).status).toBe(201);

    const created = await c.client.req("POST", `/api/v1/matches/${c.matchId}/applications`, {});
    expect(created.status).toBe(202);
    expect(created.body.application.channel).toBe("platform");
    const id = created.body.application.id as string;
    await prepareApplication(id);
    expect((await c.client.req("POST", `/api/v1/applications/${id}/approve`)).status).toBe(202);
    expect(await sendApplication(id, later(11))).toBe("sent");

    const row = await db.query.submissions.findFirst({ where: eq(submissions.applicationId, id) });
    expect(row).toMatchObject({ companyId: emp.companyId, vacancyId });
    const inbox = await emp.client.req("GET", `${emp.base}/submissions`);
    expect(inbox.status).toBe(200);
    expect(inbox.body.items.map((s: { id: string }) => s.id)).toEqual([row!.id]);
  });

  it("is refused to a company that is not verified (403) or suspended (403), and unknown with the flag off", async () => {
    const unverified = await employer({ verified: false });
    const vacancyId = await collected([OWN_TELEGRAM]);
    expect((await claim(unverified, vacancyId)).body.error.code).toBe("company_not_verified");
    expect((await claim(unverified, vacancyId)).status).toBe(403);
    expect((await claimable(unverified)).status).toBe(403);

    await db
      .update(companies)
      .set({ verification: "verified", suspendedAt: new Date(), suspendedReason: "fraud" })
      .where(eq(companies.id, unverified.companyId));
    expect((await claim(unverified, vacancyId)).body.error.code).toBe("company_suspended");
    expect((await claimable(unverified)).status).toBe(403);

    config.EMPLOYER_SIDE = "off";
    expect((await claim(unverified, vacancyId)).status).toBe(404);
    config.EMPLOYER_SIDE = "on";
    expect((await vacancyOf(vacancyId)).companyId).toBeNull();
  });

  it("needs the contact in every collected post: a copy merged in cannot lend another company its username", async () => {
    const owner = await employer();
    const rival = await employer({ name: "Rival Market", telegram: "rival_hr" });
    const vacancyId = await collected([OWN_TELEGRAM]);
    // Someone posts the same job, under the same company name, with their own contact; collection merges it.
    const copy = await collected([{ type: "telegram", value: "@rival_hr" }]);
    expect(copy).toBe(vacancyId);
    expect((await vacancyOf(vacancyId)).applyMethods.map((m) => m.value)).toEqual(["https://t.me/oila_hr", "@rival_hr"]);
    expect((await claimable(rival)).body.items).toEqual([]);
    expect((await claim(rival, vacancyId)).status).toBe(404);
    // The posts disagree on who posted it, so nobody can take it over; the employer can still post it directly.
    expect((await claimable(owner)).body.items).toEqual([]);
    expect((await claim(owner, vacancyId)).status).toBe(404);
    expect((await vacancyOf(vacancyId)).companyId).toBeNull();
  });

  it("is refused when the contact came from the post's picture rather than its text", async () => {
    const emp = await employer();
    const vacancyId = await collected([OWN_TELEGRAM], { text: "Buxgalter kerak. Batafsil rasmda." });
    expect((await claimable(emp)).body.items).toEqual([]);
    expect((await claim(emp, vacancyId)).status).toBe(404);
  });

  it("is 404 without proof, and no other company can claim a vacancy once it is claimed", async () => {
    const owner = await employer();
    const stranger = await employer({ name: "Boshqa Market", telegram: "boshqa_hr" });
    const vacancyId = await collected([OWN_TELEGRAM]);
    expect((await claim(stranger, vacancyId)).status).toBe(404);
    expect((await claim(stranger, randomUUID())).status).toBe(404);
    expect((await claimable(stranger)).body.items).toEqual([]);

    expect((await claim(owner, vacancyId)).status).toBe(201);
    // Even a company whose member has the same username (they joined it too) cannot take it over now.
    const rival = await employer({ name: "Rival", telegram: "oila_hr" });
    expect((await claim(rival, vacancyId)).status).toBe(404);
    expect((await claim(owner, vacancyId)).status).toBe(404);
    expect((await vacancyOf(vacancyId)).companyId).toBe(owner.companyId);
    expect(await db.select().from(postings).where(eq(postings.vacancyId, vacancyId))).toHaveLength(1);
  });

  it("respects the live-vacancy limit", async () => {
    config.EMPLOYER_MAX_ACTIVE_VERIFIED = 1;
    const emp = await employer();
    const first = await collected([OWN_TELEGRAM]);
    const second = await collected([OWN_TELEGRAM], { title: "Kassir" });
    expect((await claim(emp, first)).status).toBe(201);
    const r = await claim(emp, second);
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe("posting_limit");
    expect((await vacancyOf(second)).companyId).toBeNull();
  });

  it("is not changed by later collected copies of the same post", async () => {
    const emp = await employer();
    const vacancyId = await collected([OWN_TELEGRAM, OWN_EMAIL]);
    expect((await claim(emp, vacancyId)).status).toBe(201);
    const claimed = await vacancyOf(vacancyId);

    const again = await collected([OWN_TELEGRAM, { type: "phone", value: "+998712000000" }], { company: "Oila Market MChJ" });
    expect(again).toBe(vacancyId);
    const after = await vacancyOf(vacancyId);
    expect(after.applyMethods).toEqual(claimed.applyMethods);
    expect(after.company).toBe("Oila Market");
    expect(after.companyId).toBe(emp.companyId);
    const links = await db.select().from(vacancyListings).where(eq(vacancyListings.vacancyId, vacancyId));
    expect(links).toHaveLength(2);
  });

  it("keeps the original email and links when the employer edits the claimed posting", async () => {
    const emp = await employer();
    const url: ApplyMethod = { type: "url", value: "https://oilamarket.uz/jobs" };
    const vacancyId = await collected([OWN_TELEGRAM, OWN_EMAIL, url]);
    const posting = (await claim(emp, vacancyId)).body.posting;
    const content = { ...posting.content, title: "Bosh buxgalter", extraContacts: [{ type: "phone", value: "+998901234567" }] };
    const r = await emp.client.req("PATCH", `${emp.base}/postings/${posting.id}`, { content });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const after = await vacancyOf(vacancyId);
    expect(after.title).toBe("Bosh buxgalter");
    expect(after.applyMethods).toEqual([
      { type: "platform", value: posting.id },
      { type: "phone", value: "+998901234567" },
      OWN_EMAIL,
      url,
    ]);
  });

  it("derives only what the vacancy said; an incomplete one is published and shows what is missing", async () => {
    const emp = await employer();
    const vacancyId = await collected([OWN_TELEGRAM]);
    await db
      .update(vacancies)
      .set({ salaryMin: null, salaryMax: null, salaryCurrency: null, salaryNegotiable: false })
      .where(eq(vacancies.id, vacancyId));
    const r = await claim(emp, vacancyId);
    expect(r.status).toBe(201);
    expect(r.body.posting.status).toBe("published");
    expect(r.body.posting.missing).toEqual(["salary"]);
    const content = contentFromVacancy(await vacancyOf(vacancyId));
    expect(content.salaryMin).toBeNull();
    expect(content.extraContacts).toEqual([{ type: "telegram", value: "@oila_hr" }]);
  });

  it("posts a claimed vacancy to the jobs channel once, and takes it down on unclaim", async () => {
    config.TELEGRAM_JOBS_CHANNEL = "@ish_vakansiyalar";
    const sent: string[] = [];
    const removed: number[] = [];
    const transport: JobsChannelTransport = {
      send: vi.fn(async (_chat, html) => {
        sent.push(html);
        return 501;
      }),
      edit: vi.fn(async () => {}),
      remove: vi.fn(async (_chat, messageId) => {
        removed.push(messageId);
      }),
    };
    setJobsChannelTransport(transport);
    const emp = await employer();
    const vacancyId = await collected([OWN_TELEGRAM]);
    expect((await claim(emp, vacancyId)).status).toBe(201);
    expect(sent).toHaveLength(1);
    const a = await admin();
    expect((await a.client.req("POST", `/api/v1/admin/vacancies/${vacancyId}/unclaim`, { reason: "Wrong company" })).status).toBe(200);
    expect(removed).toEqual([501]);
  });
});

describe("unclaim", () => {
  it("puts the collected vacancy back exactly, closes the posting and tells the company", async () => {
    const emp = await employer();
    const vacancyId = await collected([OWN_TELEGRAM, OWN_EMAIL]);
    const before = await vacancyOf(vacancyId);
    const posting = (await claim(emp, vacancyId)).body.posting;
    // An edit changes the vacancy's text; unclaiming undoes that too.
    await emp.client.req("PATCH", `${emp.base}/postings/${posting.id}`, { content: { ...posting.content, title: "Bosh buxgalter" } });

    const a = await admin();
    const r = await a.client.req("POST", `/api/v1/admin/vacancies/${vacancyId}/unclaim`, { reason: "The HR left the company" });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.vacancy).toMatchObject({
      id: vacancyId,
      companyId: null,
      status: "active",
      company: "Oila Market MChJ",
      title: "Buxgalter",
    });

    const after = await vacancyOf(vacancyId);
    for (const key of [
      "title",
      "company",
      "applyMethods",
      "description",
      "fingerprint",
      "searchText",
      "flags",
      "scamScore",
      "expiresAt",
      "extractedBy",
    ] as const) {
      expect(after[key], key).toEqual(before[key]);
    }
    expect(after.companyId).toBeNull();
    const closed = await db.query.postings.findFirst({ where: eq(postings.id, posting.id) });
    expect(closed).toMatchObject({ status: "closed", closedReason: "other", reviewReason: "unclaimed", vacancyId: null });
    expect(closed!.claimedFrom!.unclaimedAt).toBeTruthy();

    const notes = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, emp.user.id), eq(notifications.kind, "employer_posting_reviewed")));
    expect(notes.map((n) => n.data.decision)).toEqual(["unclaimed"]);
    const [audit] = await db.select().from(events).where(eq(events.type, "admin.vacancy_unclaimed"));
    expect(audit!.data).toMatchObject({ postingId: posting.id, companyId: emp.companyId });

    // The company's detail lists the claim, now reversed; it can be claimed again.
    const detail = await a.client.req("GET", `/api/v1/admin/companies/${emp.companyId}`);
    expect(detail.body.claims).toEqual([
      expect.objectContaining({
        postingId: posting.id,
        vacancyId,
        title: "Bosh buxgalter",
        proof: "telegram",
        postingStatus: "closed",
        claimedByName: "Owner Person",
      }),
    ]);
    expect(detail.body.claims[0].unclaimedAt).toBeTruthy();
    expect(detail.body.history.find((h: { type: string }) => h.type === "company.vacancy_claimed").details).toEqual({
      claimProof: "telegram",
    });
    expect((await claimable(emp)).body.items.map((i: { vacancyId: string }) => i.vacancyId)).toEqual([vacancyId]);
  });

  it("keeps delivered applications with the company and a removed vacancy removed", async () => {
    const emp = await employer();
    const vacancyId = await collected([OWN_TELEGRAM]);
    const c = await candidate(vacancyId);
    expect((await claim(emp, vacancyId)).status).toBe(201);
    const created = await c.client.req("POST", `/api/v1/matches/${c.matchId}/applications`, {});
    const id = created.body.application.id as string;
    await prepareApplication(id);
    await c.client.req("POST", `/api/v1/applications/${id}/approve`);
    expect(await sendApplication(id, later(11))).toBe("sent");

    const a = await admin();
    expect((await a.client.req("POST", `/api/v1/admin/vacancies/${vacancyId}/status`, { status: "removed", reason: "Check" })).status).toBe(
      200,
    );
    expect((await a.client.req("POST", `/api/v1/admin/vacancies/${vacancyId}/unclaim`, { reason: "Wrong company" })).status).toBe(200);
    expect((await vacancyOf(vacancyId)).status).toBe("removed");
    expect(await db.select().from(submissions).where(eq(submissions.companyId, emp.companyId))).toHaveLength(1);
  });

  it("is 409 for a vacancy nobody claimed, 404 for an unknown one, and admins only", async () => {
    const emp = await employer();
    const vacancyId = await collected([OWN_TELEGRAM]);
    const a = await admin();
    const unclaim = (client: Client, id: string) => client.req("POST", `/api/v1/admin/vacancies/${id}/unclaim`, { reason: "Check" });
    expect((await unclaim(a.client, vacancyId)).body.error.code).toBe("not_claimed");
    expect((await unclaim(a.client, randomUUID())).status).toBe(404);
    expect((await claim(emp, vacancyId)).status).toBe(201);
    expect((await unclaim(emp.client, vacancyId)).status).toBe(403);
    expect((await unclaim(a.client, vacancyId)).status).toBe(200);
    expect((await unclaim(a.client, vacancyId)).status).toBe(409);
  });

  it("has the company's notice in three languages", () => {
    expect(missingTranslations()).toEqual([]);
    for (const locale of ["uz", "ru", "en"] as const) {
      const text = renderText(locale, {
        kind: "employer_posting_reviewed",
        companyId: randomUUID(),
        companyName: "Oila Market",
        postingId: randomUUID(),
        title: "Buxgalter",
        decision: "unclaimed",
        reason: null,
      })?.text;
      expect(text).toContain("Buxgalter");
      expect(text).not.toContain("posting_unclaimed_note");
      expect(t(locale, "posting_unclaimed_note", { title: "X" })).toContain("X");
    }
  });
});

/** An accountant looking for work, matched with the vacancy. */
async function candidate(vacancyId: string) {
  const c = await account("Dilnoza Karimova");
  for (const [kind, text, data] of [
    ["experience", "Buxgalter — Korzinka", { title: "Buxgalter", company: "Korzinka", start: "2020-01", current: true }],
    ["skill", "1С", { name: "1С" }],
    ["skill", "Эксель", { name: "Эксель" }],
    ["language", "Русский язык", { name: "Русский язык" }],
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
  await matchVacancy(vacancyId);
  const match = await db.query.matches.findFirst({ where: and(eq(matches.userId, c.user.id), eq(matches.vacancyId, vacancyId)) });
  expect(match).toBeTruthy();
  return { ...c, matchId: match!.id };
}
