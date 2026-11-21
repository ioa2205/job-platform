/**
 * Applicants the employer adds (HIRING_PLAN.md H6, decision D4): CVs that reached the company in Telegram, by email
 * or on paper, kept in the same inbox and read and checked like platform applicants.
 *
 * - **Consent.** The employer confirms that these people sent their CVs for this vacancy. The bot asks the same.
 * - **Never contacted.** An added row has no application and no candidate account (a check constraint), so no status
 *   sync, notification or invitation can reach anyone (`syncCandidateStatus`, `createInvite`).
 * - **Files.** PDF, DOCX, JPEG, PNG or WebP by their content, 10 MB each, stored encrypted (`lib/storage.ts`), served
 *   only to members as an attachment with `no-store`, and removed with the row, at the retention purge and with the
 *   company.
 * - **Limits.** At most 10 files a call and `addedPerDay` a local day per company (H0's limits).
 * - **Seen before.** Keyed hashes of the phone, email and Telegram handle (`contactKeys`) find earlier rows of the
 *   same company with the same contact, never across companies.
 */
import { and, desc, eq, gte, inArray, isNull, ne, sql } from "drizzle-orm";
import { db } from "../../db/client.js";
import {
  companies,
  postings,
  submissions,
  users,
  vacancies,
  type AddedVia,
  type MaterialLanguage,
  type SubmissionDocument,
  type SubmissionSnapshot,
  type SubmissionSource,
  type SubmissionStage,
} from "../../db/schema.js";
import { ApiError } from "../../http/errors.js";
import { enqueue } from "../../jobs/queue.js";
import { deleteFile, getFile, keyedHash, putFile, sniffFileType } from "../../lib/storage.js";
import { normalizePhone } from "../../lib/text.js";
import { logger } from "../../logger.js";
import { startOfLocalDay } from "../assistant/service.js";
import { recordEvent } from "../events/service.js";
import { botApi } from "../notifications/telegram.js";
import { t } from "../../i18n.js";
import type { Company } from "./access.js";
import { announceAtDelivery } from "./applicant-cards.js";
import { readAddedCv } from "./assistant/cv-read.js";
import { queueReviewAtDelivery } from "./assistant/review.js";
import { coverageOf } from "./coverage.js";
import { limitsFor } from "./limits.js";
import { postingNotFound } from "./publish.js";
import type { Submission } from "./submissions.js";

export const ADDED_MAX_FILES = 10;
export const ADDED_MAX_BYTES = 10 * 1024 * 1024;
/** Postings an employer can add people to: live, or paused for a while. Never drafts, closed or refused ones. */
export const ADDABLE_STATUSES = ["published", "paused"] as const;
/** Rows listed under "Seen before". */
const SEEN_BEFORE_MAX = 10;

const ACCEPTED: readonly SubmissionDocument["mediaType"][] = [
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "image/jpeg",
  "image/png",
  "image/webp",
];

export const FILE_EXTENSIONS: Record<SubmissionDocument["mediaType"], string> = {
  "application/pdf": "pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export const unsupportedFile = () => new ApiError(415, "unsupported_file", "Add CVs as PDF, DOCX, JPG, PNG or WebP files");
export const fileTooLarge = () => new ApiError(413, "file_too_large", "Each file must be smaller than 10 MB");
export const confirmRequired = () => new ApiError(400, "confirm_required", "Confirm that these people sent you their CVs for this vacancy");
export const addedLimit = () => new ApiError(429, "added_limit", "You've added as many CVs as you can today. Try again tomorrow.");
export const postingNotOpen = () => new ApiError(409, "posting_not_open", "People can be added only to a live or paused vacancy");
export const onlyAdded = () =>
  new ApiError(409, "not_added", "Only applicants you added can be deleted or downloaded as the original file");

/** The real type of an uploaded CV, by its content (never the name or the declared type), or null. */
export function cvFileType(data: Buffer): SubmissionDocument["mediaType"] | null {
  const type = sniffFileType(data);
  return type && ACCEPTED.includes(type) ? type : null;
}

// ── Contact keys ───────────────────────────────────────────────────────────

const CONTACT_LABEL = "submission_contact";

/** One contact in a comparable form: +998 phones, lower-case emails, Telegram handles without "@". */
export function normalizeContact(type: string, value: string): string | null {
  const v = value.trim();
  if (type === "phone") return normalizePhone(v);
  if (type === "email") return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? v.toLowerCase() : null;
  if (type === "telegram") {
    const handle = v.replace(/^(?:https?:\/\/)?(?:t\.me\/|@)/i, "").toLowerCase();
    return /^[a-z][a-z0-9_]{4,31}$/.test(handle) ? handle : null;
  }
  return null;
}

/**
 * Keyed hashes (HMAC with the server key) of a CV's phone, email and Telegram handle. A plain hash would let anyone
 * holding the database guess phone numbers; the key stays outside it.
 */
export function contactKeys(contacts: ReadonlyArray<{ type: string; value: string }>): string[] {
  const keys = new Set<string>();
  for (const c of contacts) {
    const value = normalizeContact(c.type, c.value);
    if (value) keys.add(keyedHash(CONTACT_LABEL, `${c.type}:${value}`));
  }
  return [...keys].slice(0, 10);
}

export type SeenBefore = { postingTitle: string; stage: SubmissionStage; at: string; source: SubmissionSource };

/** This company's other rows with a shared contact, newest first. Purged rows have no keys; other companies never count. */
export async function seenBefore(submission: Pick<Submission, "id" | "companyId" | "contactKeys">): Promise<SeenBefore[]> {
  if (!submission.contactKeys.length) return [];
  const rows = await db
    .select({ title: vacancies.title, stage: submissions.stage, at: submissions.deliveredAt, source: submissions.source })
    .from(submissions)
    .innerJoin(vacancies, eq(vacancies.id, submissions.vacancyId))
    .where(
      and(
        eq(submissions.companyId, submission.companyId),
        ne(submissions.id, submission.id),
        isNull(submissions.purgedAt),
        sql`${submissions.contactKeys} && ${sql.param(submission.contactKeys)}::text[]`,
      ),
    )
    .orderBy(desc(submissions.deliveredAt))
    .limit(SEEN_BEFORE_MAX);
  return rows.map((r) => ({ postingTitle: r.title, stage: r.stage, at: r.at.toISOString(), source: r.source }));
}

// ── Adding ──────────────────────────────────────────────────────────────────

function emptySnapshot(language: MaterialLanguage): SubmissionSnapshot {
  return {
    fullName: null,
    headline: null,
    language,
    cv: {
      fullName: null,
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
  };
}

/** The account-style language of a company's working language, until the CV's own language is known. */
const snapshotLanguage = (company: Pick<Company, "workingLanguage">): MaterialLanguage =>
  company.workingLanguage === "uz_latn" ? "uz" : company.workingLanguage;

export type AddedFile = { data: Buffer };

/** The company's posting people can be added to, by id and company id together. */
export async function addablePosting(companyId: string, postingId: string) {
  const posting = await db.query.postings.findFirst({
    where: and(eq(postings.id, postingId), eq(postings.companyId, companyId)),
    columns: { id: true, status: true, vacancyId: true },
  });
  if (!posting) throw postingNotFound();
  if (!posting.vacancyId || !(ADDABLE_STATUSES as readonly string[]).includes(posting.status)) throw postingNotOpen();
  return { id: posting.id, vacancyId: posting.vacancyId };
}

/**
 * Adds one applicant per file: stage new, an empty snapshot, the encrypted original, and the `read-added-cv` job.
 * The day's limit is counted under a company lock in the same transaction as the inserts, so two uploads at once
 * cannot pass it together. Files are checked before anything is stored; a failure removes what was stored.
 */
export async function addApplicants(
  company: Company,
  postingId: string,
  files: AddedFile[],
  memberId: string,
  via: AddedVia,
  now = new Date(),
): Promise<string[]> {
  if (!files.length) throw new ApiError(400, "bad_request", "Attach at least one CV");
  if (files.length > ADDED_MAX_FILES) throw new ApiError(400, "bad_request", "Add at most 10 CVs at a time");
  const typed = files.map((f) => {
    if (f.data.length > ADDED_MAX_BYTES) throw fileTooLarge();
    const mediaType = cvFileType(f.data);
    if (!mediaType) throw unsupportedFile();
    return { data: f.data, mediaType };
  });
  const posting = await addablePosting(company.id, postingId);
  const stored: string[] = [];
  try {
    for (const f of typed) stored.push(await putFile(f.data));
    const ids = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`employer.added:${company.id}`}))`);
      const [today] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(submissions)
        .where(
          and(eq(submissions.companyId, company.id), eq(submissions.source, "added"), gte(submissions.createdAt, startOfLocalDay(now))),
        );
      if ((today?.n ?? 0) + typed.length > limitsFor(company).addedPerDay) throw addedLimit();
      const rows = await tx
        .insert(submissions)
        .values(
          typed.map((f, i) => ({
            vacancyId: posting.vacancyId,
            companyId: company.id,
            postingId: posting.id,
            source: "added" as const,
            addedBy: memberId,
            addedVia: via,
            document: { storageKey: stored[i]!, mediaType: f.mediaType, bytes: f.data.length, status: "reading" as const },
            snapshot: emptySnapshot(snapshotLanguage(company)),
            deliveredAt: now,
            stageChangedAt: now,
          })),
        )
        .returning({ id: submissions.id });
      return rows.map((r) => r.id);
    });
    await recordEvent({
      userId: memberId,
      actor: "employer",
      type: "employer.applicants_added",
      entityType: "posting",
      entityId: posting.id,
      data: { companyId: company.id, count: ids.length, via },
    });
    for (const submissionId of ids) await enqueue("read-added-cv", { submissionId });
    return ids;
  } catch (err) {
    for (const key of stored) await deleteFile(key).catch(() => undefined);
    throw err;
  }
}

// ── Reading (the `read-added-cv` job) ─────────────────────────────────────

/** A temporary AI failure; the queue tries again and its last attempt reads with the rules. */
export class ReadRetry extends Error {
  constructor() {
    super("Added CV read failed; it will be retried");
  }
}

export type ReadRun = "read" | "failed" | "skipped";

/** Tells the member who sent the CV to the bot that it couldn't be read (best effort; ids and a fixed text only). */
async function tellAdderUnread(addedBy: string | null): Promise<void> {
  const bot = botApi();
  if (!bot || !addedBy) return;
  const user = await db.query.users.findFirst({ where: eq(users.id, addedBy), columns: { telegramId: true, locale: true } });
  if (!user?.telegramId) return;
  await bot.sendMessage(user.telegramId, t(user.locale, "added_unread")).catch(() => undefined);
}

/**
 * Reads an added CV into its snapshot, then queues the review (H3) and the card (H5) exactly as at a platform
 * delivery. On failure the row says "couldn't read" and the original file stays. Idempotent.
 */
export async function readAddedSubmission(submissionId: string, opts: { lastAttempt?: boolean } = {}): Promise<ReadRun> {
  const [row] = await db
    .select({ submission: submissions, company: companies, skills: vacancies.skills, languagesRequired: vacancies.languagesRequired })
    .from(submissions)
    .innerJoin(companies, eq(companies.id, submissions.companyId))
    .innerJoin(vacancies, eq(vacancies.id, submissions.vacancyId))
    .where(and(eq(submissions.id, submissionId), eq(submissions.source, "added")))
    .limit(1);
  const s = row?.submission;
  if (!row || !s?.document || s.document.status !== "reading" || !s.snapshot) return "skipped";
  const document = s.document;
  const result = await readAddedCv(row.company, await getFile(document.storageKey), document.mediaType, opts);
  if (!result.ok && result.retryable) throw new ReadRetry();
  if (!result.ok) {
    await db
      .update(submissions)
      .set({ document: { ...document, status: "failed" }, updatedAt: new Date() })
      .where(and(eq(submissions.id, s.id), sql`${submissions.document}->>'status' = 'reading'`));
    if (s.addedVia === "telegram") await tellAdderUnread(s.addedBy);
    return "failed";
  }
  const cv = result.cv;
  const snapshot: SubmissionSnapshot = {
    fullName: cv.fullName,
    headline: cv.headline,
    language: result.language,
    cv,
    message: null,
    coverage: coverageOf({ skills: row.skills, languagesRequired: row.languagesRequired }, cv),
  };
  const [updated] = await db
    .update(submissions)
    .set({ snapshot, document: { ...document, status: "read" }, contactKeys: contactKeys(cv.contacts), updatedAt: new Date() })
    // Deleted or purged meanwhile: nothing is written back.
    .where(and(eq(submissions.id, s.id), sql`${submissions.document}->>'status' = 'reading'`, sql`${submissions.snapshot} is not null`))
    .returning({ id: submissions.id });
  if (!updated) return "skipped";
  await queueReviewAtDelivery(s.id);
  await announceAtDelivery(s.id);
  return "read";
}

// ── Original file and deletion ────────────────────────────────────────────

/** The stored original of an added applicant, for members only. */
export async function originalFile(submission: Submission): Promise<{ data: Buffer; mediaType: SubmissionDocument["mediaType"] }> {
  if (submission.source !== "added") throw onlyAdded();
  if (!submission.document) throw new ApiError(404, "not_found", "The original file was removed");
  return { data: await getFile(submission.document.storageKey), mediaType: submission.document.mediaType };
}

/** Removes stored files after their rows are gone. Best effort: a missing file is already gone. */
export async function removeFiles(storageKeys: readonly string[]): Promise<void> {
  for (const key of storageKeys) {
    await deleteFile(key).catch((err: unknown) =>
      logger.warn({ err: err instanceof Error ? err.message : err }, "Added CV file was not removed"),
    );
  }
}

/** Deletes an added applicant: the row with its review, invitations and notes (cascades), then the file. */
export async function deleteAdded(submission: Submission, memberId: string): Promise<void> {
  if (submission.source !== "added") throw onlyAdded();
  const [deleted] = await db
    .delete(submissions)
    .where(and(eq(submissions.id, submission.id), eq(submissions.companyId, submission.companyId), eq(submissions.source, "added")))
    .returning({ document: submissions.document });
  if (!deleted) throw new ApiError(404, "not_found", "Applicant not found");
  if (deleted.document) await removeFiles([deleted.document.storageKey]);
  await recordEvent({
    userId: memberId,
    actor: "employer",
    type: "employer.applicant_deleted",
    entityType: "submission",
    entityId: submission.id,
    data: { companyId: submission.companyId },
  });
}

/**
 * The stored files of these companies, collected before the companies are deleted: every added applicant's CV, and
 * (H11) the logo and photos.
 */
export async function companyFiles(companyIds: readonly string[], tx: Pick<typeof db, "select"> = db): Promise<string[]> {
  if (!companyIds.length) return [];
  const rows = await tx
    .select({ key: sql<string | null>`${submissions.document}->>'storageKey'` })
    .from(submissions)
    .where(and(inArray(submissions.companyId, [...companyIds]), eq(submissions.source, "added")));
  const images = await tx
    .select({ logo: companies.logo, photos: companies.photos })
    .from(companies)
    .where(inArray(companies.id, [...companyIds]));
  const imageKeys = images.flatMap((c) => [...(c.logo ? [c.logo.storageKey] : []), ...c.photos.map((p) => p.storageKey)]);
  return [...rows.map((r) => r.key).filter((k): k is string => !!k), ...imageKeys];
}
