/**
 * The employer's inbox of applications delivered on the platform (EMPLOYER_ADMIN_PLAN.md 4.4 and M5).
 *
 * Privacy boundary: everything here reads `submissions` (the immutable snapshot of what the candidate sent) and the
 * company's own postings and vacancies. Candidates' facts, documents, answers, preferences, matches and other
 * applications are never read, except `syncCandidateStatus`, which only moves the status of the one application this
 * submission came from. `candidateUserId` never leaves this module in a response.
 */
import { and, eq, gte, inArray, isNotNull, isNull, lte, sql, type SQL } from "drizzle-orm";
import { config } from "../../config.js";
import { db } from "../../db/client.js";
import {
  applications,
  companies,
  events,
  interviewInvites,
  submissions,
  vacancies,
  type ApplicationStatus,
  type SubmissionRejectionReason,
  type SubmissionStage,
} from "../../db/schema.js";
import { ApiError } from "../../http/errors.js";
import { TRANSITIONS } from "../applications/service.js";
import { startOfLocalDay } from "../assistant/service.js";
import { recordEvent } from "../events/service.js";
import { removeFiles } from "./added.js";
import { refreshCardsSoon } from "./applicant-cards.js";
import { deleteReviews } from "./assistant/review.js";
import { deleteKits } from "./assistant/kit.js";
import { deleteFeedback } from "./feedback.js";
import { deleteNotes } from "./notes.js";
import { clearOfferNotes, closeOffersAtWithdrawal } from "./offers.js";
import { notify } from "../notifications/service.js";
import { memberIds, WAITING_AFTER_DAYS, waitingApplicants } from "./submission-notices.js";

export type Submission = typeof submissions.$inferSelect;

const REMINDER_EVENT = "employer.applicants_reminded";

/** Stages an employer can move an applicant to, from any open stage. */
export const STAGE_TARGETS = [
  "shortlisted",
  "contacted",
  "interview",
  "offer",
  "hired",
  "rejected",
] as const satisfies readonly SubmissionStage[];
/** `closed` (H4) is final too: the vacancy closed before a decision about this person. */
export const FINAL_STAGES: readonly SubmissionStage[] = ["rejected", "hired", "withdrawn", "closed"];
/** People still waiting for a decision (HIRING_PLAN.md H4): closing a vacancy answers them or, later, closes them. */
export const WAITING_STAGES = ["new", "viewed", "shortlisted", "contacted"] as const satisfies readonly SubmissionStage[];
/** Never changed automatically when a vacancy closes; the close response lists them. */
export const KEPT_STAGES = ["interview", "offer"] as const satisfies readonly SubmissionStage[];
/**
 * Stages the candidate hears about (HIRING_PLAN.md D19): reaching one sets `answeredAt` once. An interview invitation
 * is an answer too (`createInvite`). Viewing and shortlisting are not: the candidate isn't told.
 */
export const ANSWER_STAGES: readonly SubmissionStage[] = ["contacted", "interview", "offer", "hired", "rejected"];
/** Reasons an employer can choose in Not a fit (H4 adds "we couldn't reach you"). */
export const REJECTION_REASONS = [
  "position_filled",
  "other_candidate",
  "requirements_not_met",
  "not_stated",
  "unreachable",
] as const satisfies readonly SubmissionRejectionReason[];
/** Every stored reason: `vacancy_closed` (hiring cancelled) is set only by closing the vacancy with "tell them". */
export const ALL_REJECTION_REASONS = [...REJECTION_REASONS, "vacancy_closed"] as const satisfies readonly SubmissionRejectionReason[];

/**
 * Filters shown as pills in the inbox. Each groups the stages a person thinks of together: "new" is everyone who has
 * not had an answer yet (new or only viewed).
 */
export const STAGE_FILTERS = {
  new: ["new", "viewed"],
  shortlisted: ["shortlisted", "contacted"],
  interview: ["interview"],
  offer: ["offer", "hired"],
  rejected: ["rejected", "withdrawn"],
  closed: ["closed"],
} as const satisfies Record<string, readonly SubmissionStage[]>;
export type StageFilter = keyof typeof STAGE_FILTERS | "all";

/**
 * What the candidate sees for each employer stage (the table in M5 step 8), and whether they are told.
 * `null` leaves the candidate's status as it is.
 */
export const CANDIDATE_STATUS: Record<
  SubmissionStage,
  { status: ApplicationStatus | null; notify: boolean; from?: readonly ApplicationStatus[] }
> = {
  new: { status: null, notify: false },
  viewed: { status: "viewed", notify: false },
  shortlisted: { status: "viewed", notify: false },
  contacted: { status: "responded", notify: true },
  interview: { status: "interview", notify: true },
  offer: { status: "offer", notify: true },
  hired: { status: null, notify: false },
  rejected: { status: "rejected", notify: true },
  withdrawn: { status: null, notify: false },
  // H4: people who never heard from the employer get "no response"; anyone the employer contacted keeps their status.
  closed: { status: "no_response", notify: true, from: ["submitted", "viewed"] },
};

export const submissionNotFound = () => new ApiError(404, "not_found", "Applicant not found");
/** The candidate withdrew or the CV was purged: nothing more may be kept about them. */
export const applicantRemoved = () =>
  new ApiError(409, "applicant_removed", "This applicant withdrew or their CV was removed, so nothing more can be saved about them.");

/** A submission by its id and the company id together; another company's applicant is indistinguishable from none. */
export async function findSubmission(companyId: string, submissionId: string): Promise<Submission> {
  const row = await db.query.submissions.findFirst({ where: and(eq(submissions.id, submissionId), eq(submissions.companyId, companyId)) });
  if (!row) throw submissionNotFound();
  return row;
}

/**
 * The one place an employer's action changes what the candidate sees. Applies the mapped status only when the
 * candidate's current status allows it (they may have updated it themselves), always records the event in the
 * candidate's history, and tells them when the table says so.
 */
export async function syncCandidateStatus(
  submission: Pick<Submission, "applicationId" | "candidateUserId" | "vacancyId" | "source">,
  stage: SubmissionStage,
  reason: SubmissionRejectionReason | null = null,
  options: { notify?: boolean } = {},
): Promise<{ changed: boolean }> {
  // People the employer added (HIRING_PLAN.md H6) have no application or account here: nothing to sync, nobody to tell.
  if (submission.source !== "platform" || !submission.applicationId || !submission.candidateUserId) return { changed: false };
  const candidateUserId = submission.candidateUserId;
  const rule = CANDIDATE_STATUS[stage];
  const app = await db.query.applications.findFirst({ where: eq(applications.id, submission.applicationId) });
  if (!app) return { changed: false };
  let changed = false;
  const allowed = rule.status && (!rule.from || rule.from.includes(app.status)) && TRANSITIONS[app.status].includes(rule.status);
  if (rule.status && allowed && app.status !== rule.status) {
    const [updated] = await db
      .update(applications)
      .set({ status: rule.status, statusChangedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(applications.id, app.id), eq(applications.status, app.status)))
      .returning({ id: applications.id });
    changed = !!updated;
  }
  await recordEvent({
    userId: candidateUserId,
    actor: "employer",
    type: "application.employer_update",
    entityType: "application",
    entityId: app.id,
    data: { stage, ...(reason ? { reason } : {}) },
  });
  if (rule.notify && options.notify !== false) {
    const vacancy = await db.query.vacancies.findFirst({ where: eq(vacancies.id, submission.vacancyId) });
    await notify(candidateUserId, {
      kind: "employer_update",
      applicationId: app.id,
      stage,
      reason,
      vacancyId: submission.vacancyId,
      title: vacancy?.title ?? "",
      company: vacancy?.company ?? null,
    });
  }
  return { changed };
}

/** The first time any member opens an applicant, `new` becomes `viewed` and the candidate can see it. */
export async function markViewed(submission: Submission, memberId: string, now = new Date()): Promise<Submission> {
  if (submission.stage !== "new") return submission;
  const [updated] = await db
    .update(submissions)
    .set({ stage: "viewed", firstViewedAt: now, stageChangedAt: now, updatedAt: now })
    .where(and(eq(submissions.id, submission.id), eq(submissions.stage, "new")))
    .returning();
  if (!updated) return (await db.query.submissions.findFirst({ where: eq(submissions.id, submission.id) })) ?? submission;
  await recordEvent({
    userId: memberId,
    actor: "employer",
    type: "submission.stage_changed",
    entityType: "submission",
    entityId: submission.id,
    data: { companyId: submission.companyId, from: "new", to: "viewed" },
  });
  await syncCandidateStatus(updated, "viewed");
  return updated;
}

export async function changeStage(
  submission: Submission,
  stage: (typeof STAGE_TARGETS)[number],
  rejectionReason: SubmissionRejectionReason | undefined,
  memberId: string,
  now = new Date(),
  /** H7: sending an offer tells the candidate with the offer itself, not with the generic stage notice. */
  options: { notifyCandidate?: boolean } = {},
): Promise<Submission> {
  if (FINAL_STAGES.includes(submission.stage)) {
    throw new ApiError(409, "invalid_transition", "This applicant's outcome is final");
  }
  if (stage === "rejected" && !rejectionReason) throw new ApiError(400, "reason_required", "Choose a reason");
  if (submission.stage === stage) return submission;
  const [updated] = await db
    .update(submissions)
    .set({
      stage,
      stageChangedAt: now,
      updatedAt: now,
      decidedBy: memberId,
      firstViewedAt: submission.firstViewedAt ?? now,
      firstActionAt: submission.firstActionAt ?? now,
      // Only platform applicants hear from us (H6), so only they count as answered.
      answeredAt: submission.answeredAt ?? (ANSWER_STAGES.includes(stage) && submission.source === "platform" ? now : null),
      rejectionReason: stage === "rejected" ? rejectionReason! : null,
    })
    .where(and(eq(submissions.id, submission.id), eq(submissions.stage, submission.stage)))
    .returning();
  if (!updated) throw new ApiError(409, "invalid_transition", "The applicant changed meanwhile. Reload and try again.");
  await recordEvent({
    userId: memberId,
    actor: "employer",
    type: "submission.stage_changed",
    entityType: "submission",
    entityId: submission.id,
    data: {
      companyId: submission.companyId,
      from: submission.stage,
      to: stage,
      ...(stage === "rejected" ? { reason: rejectionReason } : {}),
    },
  });
  if (FINAL_STAGES.includes(stage)) await closeOpenInvites(eq(interviewInvites.submissionId, submission.id), now);
  await syncCandidateStatus(updated, stage, stage === "rejected" ? rejectionReason! : null, { notify: options.notifyCandidate });
  // H5: every Telegram card of this applicant shows the decision, wherever it was made.
  refreshCardsSoon(updated.id, updated.telegramCards.length > 0);
  return updated;
}

export type BulkCode = "not_found" | "final" | (string & {});
export type BulkResult = { id: string; ok: boolean; code?: BulkCode };

/**
 * Answering many at once (HIRING_PLAN.md H4 step 1). Every row goes through `changeStage`, so each gets its own
 * event and the candidate hears exactly what one change would tell them. An id of another company comes back as
 * `not_found`, like an id that does not exist; a row whose outcome is final is skipped (`final`).
 */
export async function changeStages(
  companyId: string,
  ids: readonly string[],
  stage: (typeof STAGE_TARGETS)[number],
  rejectionReason: SubmissionRejectionReason | undefined,
  memberId: string,
  now = new Date(),
): Promise<BulkResult[]> {
  const unique = [...new Set(ids)];
  const rows = await db
    .select()
    .from(submissions)
    .where(and(eq(submissions.companyId, companyId), inArray(submissions.id, unique)));
  const byId = new Map(rows.map((r) => [r.id, r]));
  const results: BulkResult[] = [];
  for (const id of unique) {
    const row = byId.get(id);
    if (!row) {
      results.push({ id, ok: false, code: "not_found" });
      continue;
    }
    if (FINAL_STAGES.includes(row.stage)) {
      results.push({ id, ok: false, code: "final" });
      continue;
    }
    try {
      await changeStage(row, stage, rejectionReason, memberId, now);
      results.push({ id, ok: true });
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      results.push({ id, ok: false, code: err.code });
    }
  }
  return results;
}

/**
 * Proposed interview invitations (M6) end without a word when the applicant's outcome becomes final (rejected,
 * hired, withdrawn): the candidate is told about the outcome itself, and an invitation they can no longer use would
 * only confuse. Accepted ones stay: the interview is the candidate's to keep or cancel.
 */
export async function closeOpenInvites(which: SQL, now: Date): Promise<void> {
  await db
    .update(interviewInvites)
    .set({ status: "cancelled", updatedAt: now })
    .where(and(which, eq(interviewInvites.status, "proposed")));
}

/**
 * The candidate withdrew: their CV, message, the assistant's summary and checklist and the team's notes (H12) about
 * them go at once (HIRING_PLAN.md 6.6); the employer keeps only a "withdrew" row.
 */
export async function withdrawSubmission(applicationId: string, now = new Date()): Promise<void> {
  const rows = await db
    .update(submissions)
    .set({ stage: "withdrawn", snapshot: null, contactKeys: [], stageChangedAt: now, updatedAt: now })
    .where(eq(submissions.applicationId, applicationId))
    .returning({ id: submissions.id, cards: submissions.telegramCards });
  await deleteReviews(rows.map((r) => r.id));
  // H12: the team's notes go with the CV.
  await deleteNotes(rows.map((r) => r.id));
  // H7: the interview kit and the team's feedback go with the CV; an open offer ends as declined, and offers stay as
  // a record without their note.
  await closeOffersAtWithdrawal(
    rows.map((r) => r.id),
    now,
  );
  await deleteKits(rows.map((r) => r.id));
  await deleteFeedback(rows.map((r) => r.id));
  // H5: the cards lose the name and summary (best effort: Telegram keeps what it already showed elsewhere).
  for (const r of rows) refreshCardsSoon(r.id, r.cards.length > 0);
  await closeOpenInvites(
    sql`${interviewInvites.submissionId} in (select id from submissions where application_id = ${applicationId})`,
    now,
  );
}

/**
 * Snapshots are removed `EMPLOYER_SNAPSHOT_RETENTION_DAYS` after their posting closed or was refused, after it stayed
 * paused for that long, or that long after delivery when the posting no longer exists. The company's private notes
 * about the person go with them, so they never outlive the person's own data (HIRING_PLAN.md 6.6). Idempotent.
 */
export async function purgeSnapshots(now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - config.EMPLOYER_SNAPSHOT_RETENTION_DAYS * 86_400_000);
  const due = await db
    .select({ id: submissions.id, document: submissions.document })
    .from(submissions)
    .where(
      and(
        isNotNull(submissions.snapshot),
        isNull(submissions.purgedAt),
        // A posting closed, refused or left paused for the whole period, or one that no longer exists (counted from delivery).
        sql`(exists (select 1 from postings p where p.id = ${submissions.postingId} and p.status in ('closed', 'rejected', 'paused') and p.updated_at <= ${cutoff.toISOString()}::timestamptz)
          or (${submissions.postingId} is null and ${submissions.deliveredAt} <= ${cutoff.toISOString()}::timestamptz))`,
      ),
    );
  if (!due.length) return 0;
  // H6: an added applicant's original file and contact keys go with the snapshot; the row stays as "removed".
  const rows = await db
    .update(submissions)
    .set({ snapshot: null, contactKeys: [], document: null, purgedAt: now, updatedAt: now })
    .where(
      and(
        inArray(
          submissions.id,
          due.map((d) => d.id),
        ),
        isNull(submissions.purgedAt),
      ),
    )
    .returning({ id: submissions.id });
  const purged = new Set(rows.map((r) => r.id));
  await deleteReviews([...purged]);
  await deleteNotes([...purged]);
  // H7: kits and feedback leave with the snapshot; offers stay, without their note.
  await deleteKits([...purged]);
  await deleteFeedback([...purged]);
  await clearOfferNotes([...purged]);
  await removeFiles(due.filter((d) => purged.has(d.id) && d.document).map((d) => d.document!.storageKey));
  return rows.length;
}

/**
 * The daily reminder to companies whose applicants have waited more than three days. At most once per company per
 * local day (the job also runs when the service wakes), recorded as a `system` event claimed before sending.
 */
export async function remindWaiting(now = new Date()): Promise<number> {
  const due = await db
    .selectDistinct({ companyId: submissions.companyId })
    .from(submissions)
    .innerJoin(companies, eq(companies.id, submissions.companyId))
    .where(
      and(
        inArray(submissions.stage, ["new", "viewed"]),
        lte(submissions.deliveredAt, new Date(now.getTime() - WAITING_AFTER_DAYS * 86_400_000)),
        isNull(companies.suspendedAt),
      ),
    );
  let sent = 0;
  for (const { companyId } of due) {
    const { waiting, oldestDays } = await waitingApplicants(companyId, now, WAITING_AFTER_DAYS);
    if (!waiting) continue;
    const claimed = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`${REMINDER_EVENT}:${companyId}`}))`);
      const [recent] = await tx
        .select({ id: events.id })
        .from(events)
        .where(and(eq(events.type, REMINDER_EVENT), eq(events.entityId, companyId), gte(events.createdAt, startOfLocalDay(now))))
        .limit(1);
      if (recent) return false;
      await tx
        .insert(events)
        .values({ userId: null, actor: "system", type: REMINDER_EVENT, entityType: "company", entityId: companyId, data: { waiting } });
      return true;
    });
    if (!claimed) continue;
    sent++;
    // H5: members who get the morning brief (instant or brief) read the waiting people there; only `off` members,
    // who hear nothing in Telegram, still get this reminder in the app.
    for (const userId of await memberIds(companyId, ["off"])) {
      await notify(userId, { kind: "employer_applicants_waiting", companyId, waiting, oldestDays });
    }
  }
  return sent;
}
