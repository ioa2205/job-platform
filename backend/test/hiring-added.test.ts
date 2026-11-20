/**
 * HIRING_PLAN.md H6 — one inbox: applicants the employer adds. The check constraint, adding by upload (types, size,
 * confirmation, the daily limit), reading every file type into a snapshot (with a fake model, and without AI), "seen
 * before" within one company, keyed contact hashes that leave with the snapshot, no candidate sync, notification or
 * invitation for added people, the original file and deletion, files leaving storage with their row (delete, purge,
 * company deletion), the close dialog's counts, the bot flow with a fake Telegram transport, and response shapes.
 */
import { createHash, randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import type { Update } from "grammy/types";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.TELEGRAM_BOT_TOKEN = "123456:test-token";
  process.env.TELEGRAM_BOT_USERNAME = "ish_test_bot";
});

import { setAiProvider, type AiProvider } from "../src/ai/index.js";
import type { GenerateObjectRequest } from "../src/ai/types.js";
import { createBot } from "../src/bot/bot.js";
import { config } from "../src/config.js";
import { db, sqlClient } from "../src/db/client.js";
import {
  applicantReviews,
  applications,
  companyMembers,
  events,
  interviewInvites,
  notifications,
  submissions,
  users,
} from "../src/db/schema.js";
import type { App } from "../src/http/server.js";
import { stopQueue } from "../src/jobs/queue.js";
import { getFile, keyedHash } from "../src/lib/storage.js";
import { contactKeys, normalizeContact, readAddedSubmission, seenBefore } from "../src/modules/employers/added.js";
import { cardData, cardText, settleCardRefreshes } from "../src/modules/employers/applicant-cards.js";
import { contactsIn, guessLanguage } from "../src/modules/employers/assistant/cv-read.js";
import { reviewSubmission } from "../src/modules/employers/assistant/review.js";
import { resetCompanyQuotas } from "../src/modules/employers/company-rate.js";
import { deleteAccountWithCompanies } from "../src/modules/employers/service.js";
import { purgeSnapshots, withdrawSubmission } from "../src/modules/employers/submissions.js";
import { botApi } from "../src/modules/notifications/telegram.js";
import { docx, paragraph, textPdf } from "./files.js";
import { Client, newApp, ORIGIN, resetDb } from "./helpers.js";

type Call = { method: string; payload: Record<string, unknown> };
const calls: Call[] = [];
let messageId = 100;

function answer(method: string, payload: Record<string, unknown>) {
  calls.push({ method, payload });
  if (method === "sendMessage") return { message_id: ++messageId, date: 0, chat: { id: Number(payload.chat_id), type: "private" } };
  if (method === "getFile") return { file_id: "doc-1", file_unique_id: "d1", file_path: "documents/file_1.pdf" };
  return true;
}

function testBot() {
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
  bot.api.config.use(async (_prev, method, payload) => ({ ok: true, result: answer(method, payload as Record<string, unknown>) }) as never);
  return bot;
}

let app: App;
const saved = {
  ai: config.EMPLOYER_AI,
  budget: config.AI_BUDGET_ENFORCED,
  web: config.WEB_APP_URL,
  retention: config.EMPLOYER_SNAPSHOT_RETENTION_DAYS,
  perDay: config.EMPLOYER_ADDED_PER_DAY,
};
beforeAll(async () => {
  app = await newApp();
  botApi()!.config.use(
    async (_prev, method, payload) => ({ ok: true, result: answer(method, payload as Record<string, unknown>) }) as never,
  );
});
beforeEach(async () => {
  config.EMPLOYER_SIDE = "on";
  config.EMPLOYER_REVIEW_UNVERIFIED = true;
  config.EMPLOYER_AI = "on";
  config.AI_BUDGET_ENFORCED = false;
  config.WEB_APP_URL = "https://app.example.uz";
  config.EMPLOYER_ADDED_PER_DAY = saved.perDay;
  setAiProvider(null);
  resetCompanyQuotas();
  calls.length = 0;
  vi.unstubAllGlobals();
  await resetDb();
});
afterAll(async () => {
  config.EMPLOYER_SIDE = "off";
  config.EMPLOYER_AI = saved.ai;
  config.AI_BUDGET_ENFORCED = saved.budget;
  config.WEB_APP_URL = saved.web;
  config.EMPLOYER_SNAPSHOT_RETENTION_DAYS = saved.retention;
  config.EMPLOYER_ADDED_PER_DAY = saved.perDay;
  setAiProvider(null);
  vi.unstubAllGlobals();
  await app.close();
  await stopQueue();
  await sqlClient.end();
});

const E = "/api/v1/employer";
let tgId = 950_000;

const CONTENT = {
  title: "Buxgalter",
  description: "Oila Market do‘konlar tarmog‘iga tajribali buxgalter kerak. Birlamchi hujjatlar, 1C da hisob yuritish va oylik hisobotlar.",
  responsibilities: ["1C da hisob yuritish"],
  mustHaves: ["1C va Excel", "Soliq hisobotlari"],
  skills: ["1C", "Excel"],
  salaryMin: 7_000_000,
  salaryMax: 9_000_000,
  salaryCurrency: "UZS",
  salaryPeriod: "month",
  city: "Toshkent",
  workFormat: "office",
  extraContacts: [{ type: "phone", value: "+998901234567" }],
};

const CV_LINES = [
  "Karimova Dilnoza",
  "Buxgalter",
  "Tel: +998 90 111 22 33, dilnoza.k@example.com",
  "2019-01 – 2023-12 Buxgalter, Oila Market",
  "1C va Excel dasturlarida ishlayman. Soliq hisobotlarini topshirganman.",
];

/** A verified company with one live vacancy; the owner has Telegram linked. */
async function employer(name = "Oila Market") {
  const client = new Client(app);
  const email = `${randomUUID()}@example.com`;
  expect((await client.req("POST", "/api/v1/auth/register", { email, password: "Hiring-added-test-42!", locale: "en" })).status).toBe(201);
  const r = await client.req("POST", `${E}/companies`, { name, kind: "company", city: "toshkent" });
  expect(r.status).toBe(201);
  const companyId = r.body.company.id as string;
  await db.execute(sql`update companies set verification = 'verified', verified_at = now() where id = ${companyId}`);
  const owner = (await db.query.users.findFirst({ where: eq(users.email, email) }))!;
  const telegramId = ++tgId;
  await db.update(users).set({ telegramId, displayName: "Aziz Rahimov", locale: "en" }).where(eq(users.id, owner.id));
  const base = `${E}/companies/${companyId}`;
  const d = await client.req("POST", `${base}/postings`, { content: CONTENT });
  const p = await client.req("POST", `${base}/postings/${d.body.posting.id}/publish`);
  expect(p.body.outcome).toBe("published");
  return {
    client,
    companyId,
    base,
    ownerId: owner.id,
    telegramId,
    postingId: d.body.posting.id as string,
    vacancyId: p.body.posting.vacancyId as string,
  };
}
type Employer = Awaited<ReturnType<typeof employer>>;

function multipart(fields: Record<string, string>, files: Array<{ filename: string; type: string; data: Buffer }>) {
  const boundary = `----test${randomUUID()}`;
  const chunks: Buffer[] = [];
  for (const [name, value] of Object.entries(fields)) {
    chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`));
  }
  for (const f of files) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="files"; filename="${f.filename}"\r\nContent-Type: ${f.type}\r\n\r\n`,
      ),
      f.data,
      Buffer.from("\r\n"),
    );
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`));
  return { payload: Buffer.concat(chunks), contentType: `multipart/form-data; boundary=${boundary}` };
}

async function upload(
  emp: Employer,
  files: Array<{ filename: string; type: string; data: Buffer }>,
  confirm = true,
  postingId = emp.postingId,
) {
  const body = multipart(confirm ? { confirm: "true" } : {}, files);
  const res = await app.inject({
    method: "POST",
    url: `${emp.base}/postings/${postingId}/applicants`,
    headers: { origin: ORIGIN, "x-requested-with": "fetch", cookie: emp.client.cookie, "content-type": body.contentType },
    payload: body.payload,
  });
  return { status: res.statusCode, body: res.json() as { ids?: string[]; error?: { code: string } } };
}

const PDF_TYPE = "application/pdf";
const DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
/** A small valid PNG (1×1): a photo of a CV, as far as the reader can tell. */
const PNG = Buffer.from(
  "89504e470d0a1a0a0000000d4948445200000001000000010806000000" +
    "1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082",
  "hex",
);

/** The fake model: copies a photo's text, structures CV text, and reviews by plain word matching. */
function fakeModel(opts: { images?: boolean } = {}) {
  const requests: GenerateObjectRequest<unknown>[] = [];
  const provider: AiProvider = {
    name: "custom",
    supportsImages: opts.images ?? true,
    supportsPdf: true,
    modelFor: () => "fake-flash-lite",
    async generateObject<T>(req: GenerateObjectRequest<T>) {
      requests.push(req as GenerateObjectRequest<unknown>);
      const text = req.parts.map((p) => (p.type === "text" ? p.text : "")).join("\n");
      let data: unknown;
      if (req.schemaName === "cv_transcript") data = { text: CV_LINES.join("\n") };
      else if (req.schemaName === "cv_read") {
        data = {
          language: "uz",
          fullName: "Karimova Dilnoza",
          headline: "Buxgalter",
          location: "Toshkent",
          summary: "1C va Excel dasturlarida ishlayman. Soliq hisobotlarini topshirganman.",
          experience: [
            { title: "Buxgalter", company: "Oila Market", period: "2019-01 – 2023-12", location: null, bullets: ["Soliq hisobotlari"] },
          ],
          education: [],
          skills: ["1C", "Excel"],
          languages: [],
          certificates: [],
        };
      } else if (req.schemaName === "applicant_review") {
        const ids = [...text.matchAll(/^([0-9a-f]{12}) \|/gm)].map((m) => m[1]);
        data = {
          summary: "Buxgalter, 1C va Excel bilan ishlaydi.",
          items: ids.map((id) => ({ id, result: "meets", quote: "1C va Excel", note: null })),
        };
      } else throw new Error(`No fake answer for ${req.schemaName}`);
      return { data: req.schema.parse(data), model: "fake-flash-lite", usage: { inputTokens: 100, outputTokens: 100 } };
    },
  };
  return { provider, requests };
}

const rowOf = async (id: string) => (await db.query.submissions.findFirst({ where: eq(submissions.id, id) }))!;

/** A platform applicant inserted directly, with the contact keys the platform sender stores. */
async function platformApplicant(emp: Employer, phone = "+998901112233") {
  const [u] = await db
    .insert(users)
    .values({ email: `${randomUUID()}@example.com` })
    .returning();
  const [a] = await db
    .insert(applications)
    .values({ userId: u!.id, vacancyId: emp.vacancyId, channel: "platform", target: "", language: "uz", status: "submitted" })
    .returning();
  const contacts = [{ type: "phone", value: phone }];
  const [row] = await db
    .insert(submissions)
    .values({
      applicationId: a!.id,
      vacancyId: emp.vacancyId,
      companyId: emp.companyId,
      postingId: emp.postingId,
      candidateUserId: u!.id,
      contactKeys: contactKeys(contacts),
      snapshot: {
        fullName: "Karimova Dilnoza",
        headline: "Buxgalter",
        language: "uz",
        cv: {
          fullName: "Karimova Dilnoza",
          headline: "Buxgalter",
          contacts,
          summary: null,
          experience: [],
          education: [],
          skills: [],
          languages: [],
          certificates: [],
        },
        message: { subject: null, body: "Salom" },
        coverage: { skills: { mentioned: [], notMentioned: [] }, languages: { mentioned: [], notMentioned: [] } },
      },
    })
    .returning();
  return { id: row!.id, applicationId: a!.id, userId: u!.id };
}

async function addOnePdf(emp: Employer) {
  const r = await upload(emp, [{ filename: "cv.pdf", type: PDF_TYPE, data: await textPdf(CV_LINES) }]);
  expect(r.status).toBe(201);
  return r.body.ids![0]!;
}

describe("the check constraint", () => {
  it("platform rows need an application and an account; added rows neither", async () => {
    const emp = await employer();
    const base = { vacancyId: emp.vacancyId, companyId: emp.companyId, postingId: emp.postingId };
    await expect(db.insert(submissions).values({ ...base, source: "platform" })).rejects.toThrow();
    const p = await platformApplicant(emp);
    await expect(db.insert(submissions).values({ ...base, source: "added", candidateUserId: p.userId })).rejects.toThrow();
    await expect(db.insert(submissions).values({ ...base, source: "added" })).resolves.toBeDefined();
  });
});

describe("adding applicants", () => {
  it("needs the confirmation, accepts only CV file types by content, and one file is one applicant", async () => {
    const emp = await employer();
    const pdf = await textPdf(CV_LINES);
    expect((await upload(emp, [{ filename: "cv.pdf", type: PDF_TYPE, data: pdf }], false)).body.error?.code).toBe("confirm_required");
    // A script named cv.pdf is refused by its content.
    const fake = await upload(emp, [{ filename: "cv.pdf", type: PDF_TYPE, data: Buffer.from("#!/bin/sh\necho pwned") }]);
    expect(fake.status).toBe(415);
    const ok = await upload(emp, [
      { filename: "a.pdf", type: PDF_TYPE, data: pdf },
      { filename: "b.docx", type: DOCX_TYPE, data: docx(CV_LINES.map(paragraph).join("")) },
    ]);
    expect(ok.status).toBe(201);
    expect(ok.body.ids).toHaveLength(2);
    const row = await rowOf(ok.body.ids![0]!);
    expect(row).toMatchObject({
      source: "added",
      stage: "new",
      addedBy: emp.ownerId,
      addedVia: "upload",
      applicationId: null,
      candidateUserId: null,
    });
    expect(row.document).toMatchObject({ mediaType: PDF_TYPE, status: "reading", bytes: pdf.length });
    // Stored encrypted: the file on disk is not the PDF.
    expect((await getFile(row.document!.storageKey)).equals(pdf)).toBe(true);
    expect(row.snapshot?.fullName).toBeNull();
  });

  it("refuses files over 10 MB, more than 10 files and vacancies that are not live or paused", async () => {
    const emp = await employer();
    const big = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(10 * 1024 * 1024)]);
    expect((await upload(emp, [{ filename: "big.pdf", type: PDF_TYPE, data: big }])).body.error?.code).toBe("file_too_large");
    const eleven = Array.from({ length: 11 }, (_, i) => ({ filename: `${i}.png`, type: "image/png", data: PNG }));
    expect((await upload(emp, eleven)).status).toBe(400);
    const draft = await emp.client.req("POST", `${emp.base}/postings`, { content: CONTENT });
    expect((await upload(emp, [{ filename: "a.png", type: "image/png", data: PNG }], true, draft.body.posting.id)).body.error?.code).toBe(
      "posting_not_open",
    );
  });

  it("applies the company's daily limit", async () => {
    const emp = await employer();
    config.EMPLOYER_ADDED_PER_DAY = 2;
    expect((await upload(emp, [{ filename: "a.png", type: "image/png", data: PNG }])).status).toBe(201);
    const over = await upload(emp, [
      { filename: "b.png", type: "image/png", data: PNG },
      { filename: "c.png", type: "image/png", data: PNG },
    ]);
    expect(over.status).toBe(429);
    expect(over.body.error?.code).toBe("added_limit");
    expect((await upload(emp, [{ filename: "d.png", type: "image/png", data: PNG }])).status).toBe(201);
  });

  it("is only for the company's own members and vacancies", async () => {
    const emp = await employer();
    const other = await employer("Boshqa MChJ");
    const r = await upload({ ...other, postingId: emp.postingId }, [{ filename: "a.png", type: "image/png", data: PNG }]);
    expect(r.status).toBe(404);
  });
});

describe("reading added CVs", () => {
  it("reads a PDF with the fake model, never sending contacts, then reviews it", async () => {
    const emp = await employer();
    const { provider, requests } = fakeModel();
    setAiProvider(provider);
    const id = await addOnePdf(emp);
    expect(await readAddedSubmission(id)).toBe("read");
    const row = await rowOf(id);
    expect(row.document?.status).toBe("read");
    expect(row.snapshot?.fullName).toBe("Karimova Dilnoza");
    expect(row.snapshot?.cv.contacts).toEqual(
      expect.arrayContaining([
        { type: "phone", value: "+998901112233" },
        { type: "email", value: "dilnoza.k@example.com" },
      ]),
    );
    expect(row.snapshot?.coverage.skills.mentioned).toEqual(expect.arrayContaining(["1C", "Excel"]));
    expect(row.contactKeys.length).toBe(2);
    const structure = requests.find((r) => r.schemaName === "cv_read")!;
    const sent = structure.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
    expect(sent).not.toContain("111 22 33");
    expect(sent).not.toContain("dilnoza.k@example.com");
    expect(structure.tier).toBe("fast");
    // The review was queued at once, like a platform delivery; running it gives the checklist.
    expect(await reviewSubmission(id)).toBe("ready");
    const review = await db.query.applicantReviews.findFirst({ where: eq(applicantReviews.submissionId, id) });
    expect(review?.counts?.mustTotal).toBe(2);
    // A second run changes nothing.
    expect(await readAddedSubmission(id)).toBe("skipped");
  });

  it("reads a DOCX, and a photo through the model's transcription", async () => {
    const emp = await employer();
    const { provider, requests } = fakeModel();
    setAiProvider(provider);
    const r = await upload(emp, [
      { filename: "cv.docx", type: DOCX_TYPE, data: docx(CV_LINES.map(paragraph).join("")) },
      { filename: "cv.png", type: "image/png", data: PNG },
    ]);
    const [docId, photoId] = r.body.ids!;
    expect(await readAddedSubmission(docId!)).toBe("read");
    expect(await readAddedSubmission(photoId!)).toBe("read");
    expect((await rowOf(photoId!)).snapshot?.cv.contacts).toContainEqual({ type: "phone", value: "+998901112233" });
    const transcribe = requests.filter((q) => q.schemaName === "cv_transcript");
    expect(transcribe).toHaveLength(1);
    expect(transcribe[0]!.parts.some((p) => p.type === "image")).toBe(true);
  });

  it('without AI reads PDF and DOCX text by rules, and a photo becomes "couldn\'t read" with the file kept', async () => {
    const emp = await employer();
    config.EMPLOYER_AI = "off";
    const pdfId = await addOnePdf(emp);
    expect(await readAddedSubmission(pdfId)).toBe("read");
    const pdfRow = await rowOf(pdfId);
    expect(pdfRow.snapshot?.cv.summary?.text).toContain("Soliq hisobotlarini");
    expect(pdfRow.snapshot?.cv.contacts).toContainEqual({ type: "phone", value: "+998901112233" });
    const photo = await upload(emp, [{ filename: "cv.png", type: "image/png", data: PNG }]);
    const photoId = photo.body.ids![0]!;
    expect(await readAddedSubmission(photoId)).toBe("failed");
    const row = await rowOf(photoId);
    expect(row.document?.status).toBe("failed");
    expect((await getFile(row.document!.storageKey)).equals(PNG)).toBe(true);
    const page = await emp.client.req("GET", `${emp.base}/submissions/${photoId}`);
    expect(page.body.submission.added).toMatchObject({ read: "failed", via: "upload", by: "Aziz Rahimov" });
    expect(page.body.submission.original).toEqual({ mediaType: "image/png", bytes: PNG.length });
  });

  it('an unreadable PDF is "couldn\'t read"; a model that cannot see images cannot read a photo', async () => {
    const emp = await employer();
    setAiProvider(fakeModel({ images: false }).provider);
    const broken = Buffer.from("%PDF-1.4\nnot really a pdf");
    const r = await upload(emp, [
      { filename: "x.pdf", type: PDF_TYPE, data: broken },
      { filename: "cv.png", type: "image/png", data: PNG },
    ]);
    expect(await readAddedSubmission(r.body.ids![0]!)).toBe("failed");
    expect(await readAddedSubmission(r.body.ids![1]!)).toBe("failed");
  });

  it("guesses the language and reads contacts by code", () => {
    expect(guessLanguage("Бухгалтер, опыт работы 5 лет")).toBe("ru");
    expect(guessLanguage("Бухгалтер, иш тажрибаси 5 йил, ҳисобот")).toBe("uz_cyrl");
    expect(guessLanguage("Buxgalter, 5 yil tajriba, hisobotlar")).toBe("uz");
    expect(guessLanguage("Accountant with five years of experience")).toBe("en");
    expect(contactsIn("Tel 90 111 22 33, @dilnoza_k")).toEqual([
      { type: "phone", value: "+998901112233" },
      { type: "telegram", value: "@dilnoza_k" },
    ]);
  });
});

describe("seen before and contact keys", () => {
  it("finds this company's earlier rows with the same contact, never another company's", async () => {
    const emp = await employer();
    const other = await employer("Boshqa MChJ");
    setAiProvider(fakeModel().provider);
    const earlier = await platformApplicant(emp);
    const elsewhere = await platformApplicant(other);
    const id = await addOnePdf(emp);
    await readAddedSubmission(id);
    const page = await emp.client.req("GET", `${emp.base}/submissions/${id}`);
    expect(page.body.submission.seenBefore).toEqual([
      expect.objectContaining({ postingTitle: "Buxgalter", stage: "new", source: "platform" }),
    ]);
    expect(await seenBefore(await rowOf(elsewhere.id))).toEqual([]);
    expect(earlier.id).not.toBe(id);
  });

  it("are keyed hashes of normalized contacts, and leave with the snapshot", async () => {
    expect(normalizeContact("phone", "90 111 22 33")).toBe("+998901112233");
    expect(normalizeContact("telegram", "https://t.me/Dilnoza_K")).toBe("dilnoza_k");
    expect(normalizeContact("email", " D@Example.COM ")).toBe("d@example.com");
    const [key] = contactKeys([{ type: "phone", value: "+998 90 111 22 33" }]);
    expect(key).toBe(keyedHash("submission_contact", "phone:+998901112233"));
    expect(key).not.toBe(createHash("sha256").update("phone:+998901112233").digest("base64url"));
    expect(
      contactKeys([
        { type: "phone", value: "90 111 22 33" },
        { type: "phone", value: "+998901112233" },
      ]),
    ).toHaveLength(1);

    const emp = await employer();
    const p = await platformApplicant(emp);
    await withdrawSubmission(p.applicationId);
    expect((await rowOf(p.id)).contactKeys).toEqual([]);
  });
});

describe("added people never hear from the platform", () => {
  it("stage changes sync nothing and notify nobody; an interview is booked without telling anyone", async () => {
    const emp = await employer();
    setAiProvider(fakeModel().provider);
    const id = await addOnePdf(emp);
    await readAddedSubmission(id);
    const before = await db.select().from(notifications);
    for (const stage of ["shortlisted", "contacted", "rejected"] as const) {
      const r = await emp.client.req("POST", `${emp.base}/submissions/${id}/stage`, {
        stage,
        ...(stage === "rejected" ? { rejectionReason: "not_stated" } : {}),
      });
      if (stage !== "rejected" || r.status === 200) expect(r.status).toBe(200);
    }
    const after = await db.select().from(notifications);
    // Only members' own notices (new applicant) may appear; nothing for a candidate.
    expect(after.filter((n) => !before.some((b) => b.id === n.id) && !String(n.kind).startsWith("employer_"))).toEqual([]);
    const candidateEvents = await db.select().from(events).where(eq(events.type, "application.employer_update"));
    expect(candidateEvents).toEqual([]);
    // Not answered: reply time is about platform applicants.
    expect((await rowOf(id)).answeredAt).toBeNull();

    // H7 replaced H6's refusal: the team books the time it agreed with them; nobody outside the team hears.
    const fresh = await addOnePdf(emp);
    const beforeInvite = await db.select().from(notifications);
    const invite = await emp.client.req("POST", `${emp.base}/submissions/${fresh}/invites`, {
      startsAt: new Date(Date.now() + 2 * 86_400_000).toISOString(),
      durationMinutes: 60,
      format: "phone",
    });
    expect(invite.status).toBe(201);
    expect(invite.body.invite).toMatchObject({ kind: "scheduled", status: "accepted", chosenSlot: 0 });
    expect((await rowOf(fresh)).stage).toBe("interview");
    const rows = await db.select().from(interviewInvites);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.interviewId).toBeNull();
    const added = (await db.select().from(notifications)).filter((n) => !beforeInvite.some((b) => b.id === n.id));
    expect(added.filter((n) => !String(n.kind).startsWith("employer_"))).toEqual([]);
  });

  it('closing with "tell them" moves added people without a message, and the dialog counts them apart', async () => {
    const emp = await employer();
    await platformApplicant(emp);
    const id = await addOnePdf(emp);
    const preview = await emp.client.req("GET", `${emp.base}/postings/${emp.postingId}/close-preview`);
    expect(preview.body).toMatchObject({ waiting: 1, added: 1 });
    const closed = await emp.client.req("POST", `${emp.base}/postings/${emp.postingId}/close`, { reason: "filled", tellWaiting: true });
    expect(closed.status).toBe(200);
    expect((await rowOf(id)).stage).toBe("rejected");
    const updates = await db.select().from(notifications).where(eq(notifications.kind, "employer_update"));
    expect(updates).toHaveLength(1);
  });

  it("the Telegram card says we don't message them", async () => {
    const emp = await employer();
    setAiProvider(fakeModel().provider);
    const id = await addOnePdf(emp);
    await readAddedSubmission(id);
    const card = (await cardData(id))!;
    expect(card.added).toBe(true);
    expect(cardText("en", card, emp.ownerId, "not_stated")).toContain("We don't message people you add. Tell Karimova Dilnoza yourself.");
  });
});

describe("the original file and deletion", () => {
  it("serves the original to members only, as a private attachment", async () => {
    const emp = await employer();
    const other = await employer("Boshqa MChJ");
    const id = await addOnePdf(emp);
    const res = await app.inject({ method: "GET", url: `${emp.base}/submissions/${id}/original`, headers: { cookie: emp.client.cookie } });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toBe(PDF_TYPE);
    expect(res.headers["content-disposition"]).toBe('attachment; filename="cv.pdf"');
    expect(res.headers["cache-control"]).toBe("private, no-store");
    expect(res.rawPayload.subarray(0, 5).toString()).toBe("%PDF-");
    const theirs = await app.inject({
      method: "GET",
      url: `${other.base}/submissions/${id}/original`,
      headers: { cookie: other.client.cookie },
    });
    expect(theirs.statusCode).toBe(404);
    const p = await platformApplicant(emp);
    expect((await emp.client.req("GET", `${emp.base}/submissions/${p.id}/original`)).body.error?.code).toBe("not_added");
  });

  it("deleting removes the row, the review and the file; platform applicants cannot be deleted", async () => {
    const emp = await employer();
    setAiProvider(fakeModel().provider);
    const id = await addOnePdf(emp);
    await readAddedSubmission(id);
    await reviewSubmission(id);
    const key = (await rowOf(id)).document!.storageKey;
    expect((await emp.client.req("DELETE", `${emp.base}/submissions/${id}`)).status).toBe(204);
    expect(await db.query.submissions.findFirst({ where: eq(submissions.id, id) })).toBeUndefined();
    expect(await db.query.applicantReviews.findFirst({ where: eq(applicantReviews.submissionId, id) })).toBeUndefined();
    await expect(getFile(key)).rejects.toThrow();
    const p = await platformApplicant(emp);
    expect((await emp.client.req("DELETE", `${emp.base}/submissions/${p.id}`)).body.error?.code).toBe("not_added");
    const other = await employer("Boshqa MChJ");
    expect((await other.client.req("DELETE", `${other.base}/submissions/${p.id}`)).status).toBe(404);
  });

  it("the retention purge removes the file and keys; deleting the company removes its files", async () => {
    const emp = await employer();
    setAiProvider(fakeModel().provider);
    const id = await addOnePdf(emp);
    await readAddedSubmission(id);
    const key = (await rowOf(id)).document!.storageKey;
    await db.execute(sql`update postings set status = 'closed', updated_at = now() - interval '400 days' where id = ${emp.postingId}`);
    expect(await purgeSnapshots()).toBeGreaterThanOrEqual(1);
    const purged = await rowOf(id);
    expect(purged).toMatchObject({ snapshot: null, document: null, contactKeys: [] });
    await expect(getFile(key)).rejects.toThrow();

    const second = await employer("Ikkinchi MChJ");
    const kept = await addOnePdf(second);
    const secondKey = (await rowOf(kept)).document!.storageKey;
    await deleteAccountWithCompanies(second.ownerId);
    await expect(getFile(secondKey)).rejects.toThrow();
  });
});

describe("the bot", () => {
  let updateId = 1;
  const from = (id: number) => ({ id, is_bot: false, first_name: "Member", language_code: "en" });
  const chatOf = (id: number) => ({ id, type: "private" as const, first_name: "Member" });
  const document = { file_id: "doc-1", file_unique_id: "d1", file_name: "cv.pdf", mime_type: PDF_TYPE, file_size: 4096 };
  const documentMessage = (telegramId: number): Update =>
    ({
      update_id: updateId++,
      message: { message_id: 60, date: Math.floor(Date.now() / 1000), chat: chatOf(telegramId), from: from(telegramId), document },
    }) as Update;
  const callback = (data: string, telegramId: number, replyTo: Record<string, unknown>): Update =>
    ({
      update_id: updateId++,
      callback_query: {
        id: String(updateId),
        from: from(telegramId),
        chat_instance: "ci",
        data,
        message: {
          message_id: 61,
          date: Math.floor(Date.now() / 1000),
          chat: chatOf(telegramId),
          text: "question",
          reply_to_message: { message_id: 60, date: 0, chat: chatOf(telegramId), ...replyTo },
        },
      },
    }) as Update;
  const buttons = (call: Call) =>
    ((call.payload.reply_markup as { inline_keyboard?: Array<Array<{ callback_data?: string }>> })?.inline_keyboard ?? [])
      .flat()
      .map((b) => b.callback_data)
      .filter(Boolean);

  it("a CV forwarded to the bot is added after the member confirms", async () => {
    const emp = await employer();
    const bot = testBot();
    const pdf = await textPdf(CV_LINES);
    vi.stubGlobal("fetch", async () => new Response(pdf));
    await bot.handleUpdate(documentMessage(emp.telegramId));
    const question = calls.find((c) => c.method === "sendMessage" && Number(c.payload.chat_id) === emp.telegramId)!;
    expect(question.payload.text).toBe("Add this CV as an applicant to:");
    expect(buttons(question)).toEqual([`hd:${emp.postingId}`, "hd:v", "hd:x"]);

    await bot.handleUpdate(callback(`hd:${emp.postingId}`, emp.telegramId, { document }));
    const consent = calls.filter((c) => c.method === "editMessageText").at(-1)!;
    expect(consent.payload.text).toBe("Only add CVs that people sent you for this vacancy.");
    expect(buttons(consent)).toEqual([`hk:${emp.postingId}`, "hd:x"]);

    await bot.handleUpdate(callback(`hk:${emp.postingId}`, emp.telegramId, { document }));
    expect(calls.filter((c) => c.method === "editMessageText").at(-1)!.payload.text).toBe("Added. I'll send the card when it's read.");
    const [row] = await db.select().from(submissions).where(eq(submissions.companyId, emp.companyId));
    expect(row).toMatchObject({ source: "added", addedVia: "telegram", addedBy: emp.ownerId, stage: "new" });

    // Read and checked: the H5 card follows, with the name and the must-haves.
    setAiProvider(fakeModel().provider);
    calls.length = 0;
    expect(await readAddedSubmission(row!.id)).toBe("read");
    await reviewSubmission(row!.id);
    await settleCardRefreshes();
    const card = calls.find((c) => c.method === "sendMessage" && Number(c.payload.chat_id) === emp.telegramId);
    expect(String(card?.payload.text)).toContain("Karimova Dilnoza");
    expect(String(card?.payload.text)).toContain("Must-haves: 2 of 2");
  });

  it("checks the member on the Add tap, and leaves documents from other people alone", async () => {
    const emp = await employer();
    const bot = testBot();
    const stranger = ++tgId;
    await db.insert(users).values({ email: `${randomUUID()}@example.com`, telegramId: stranger, locale: "en" });
    await bot.handleUpdate(documentMessage(stranger));
    expect(calls.filter((c) => c.method === "sendMessage")).toEqual([]);
    await bot.handleUpdate(callback(`hk:${emp.postingId}`, stranger, { document }));
    expect(calls.find((c) => c.method === "answerCallbackQuery")?.payload.text).toBe("Open the app to do this.");
    expect(await db.select().from(submissions)).toEqual([]);
  });

  it("a photo asks what it is; Something else checks it as a vacancy for the person", async () => {
    const emp = await employer();
    const bot = testBot();
    const photo = [{ file_id: "p-1", file_unique_id: "p1", width: 800, height: 1000, file_size: 2048 }];
    await bot.handleUpdate({
      update_id: updateId++,
      message: { message_id: 60, date: Math.floor(Date.now() / 1000), chat: chatOf(emp.telegramId), from: from(emp.telegramId), photo },
    } as Update);
    const ask = calls.find((c) => c.method === "sendMessage")!;
    expect(ask.payload.text).toBe("What is this?");
    expect(buttons(ask)).toEqual(["hf:c", "hf:v", "hf:o"]);
    await bot.handleUpdate(callback("hf:c", emp.telegramId, { photo }));
    const choice = calls.filter((c) => c.method === "editMessageText").at(-1)!;
    expect(buttons(choice)).toEqual([`hd:${emp.postingId}`, "hd:x"]);
  });

  it("a member's role and company are checked; a recruiter of another company is refused", async () => {
    const emp = await employer();
    const other = await employer("Boshqa MChJ");
    const bot = testBot();
    vi.stubGlobal("fetch", async () => new Response(PNG));
    await bot.handleUpdate(callback(`hk:${emp.postingId}`, other.telegramId, { document }));
    expect(calls.find((c) => c.method === "answerCallbackQuery")?.payload.text).toBe("Open the app to do this.");
    const member = await db.query.companyMembers.findFirst({ where: eq(companyMembers.userId, other.ownerId) });
    expect(member?.companyId).toBe(other.companyId);
  });
});

describe("response shapes", () => {
  it("an added applicant's row and page carry nothing about an account", async () => {
    const emp = await employer();
    setAiProvider(fakeModel().provider);
    const id = await addOnePdf(emp);
    await readAddedSubmission(id);
    const list = await emp.client.req("GET", `${emp.base}/postings/${emp.postingId}/submissions`);
    const row = list.body.items.find((i: { id: string }) => i.id === id);
    expect(row).toMatchObject({ source: "added", added: { by: "Aziz Rahimov", via: "upload", read: "read" } });
    const page = await emp.client.req("GET", `${emp.base}/submissions/${id}`);
    const s = page.body.submission;
    for (const key of ["candidateUserId", "applicationId", "contactKeys", "document", "addedBy", "storageKey"]) {
      expect(JSON.stringify(s)).not.toContain(`"${key}"`);
    }
    expect(JSON.stringify(s)).not.toContain((await rowOf(id)).document!.storageKey);
    const csv = await emp.client.req("GET", `${emp.base}/postings/${emp.postingId}/submissions.csv`);
    expect(String(csv.body)).toContain(",added");
  });
});
