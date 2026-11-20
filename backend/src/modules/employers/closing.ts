/**
 * Nobody is left waiting when a vacancy is gone (HIRING_PLAN.md H4, principle 5 and decision D5).
 *
 * - Closing can answer at once: with "tell them", everyone still waiting (new, viewed, shortlisted, contacted) becomes
 *   `rejected` with `position_filled` (filled) or `vacancy_closed` (cancelled or other). People at interview or offer
 *   are never changed automatically; the answer lists them. "Cancel the planned interviews" cancels their proposed and
 *   accepted invitations through the normal path, which tells the candidate.
 * - Otherwise, fourteen days after any close (by the employer, an admin, or at expiry once the extension window ended)
 *   the daily maintenance moves the people still waiting to `closed`. That is not a rejection: candidates who never
 *   heard from the employer see "no response".
 *
 * Every change goes through `changeStage` or the same steps (event, invitations, `syncCandidateStatus`), so each
 * person gets one event and at most one notification. People the employer added (H6) move the same way and get none.
 */
import { and, asc, eq, inArray, lte, sql } from "drizzle-orm";
import { db } from "../../db/client.js";
import { interviewInvites, postings, submissions, type PostingClosedReason, type SubmissionRejectionReason } from "../../db/schema.js";
import { ApiError } from "../../http/errors.js";
import { recordEvent } from "../events/service.js";
import { cancelInvite } from "./invites.js";
import { closePosting, EXTEND_GRACE_DAYS, postingNotFound, type Actor, type Posting } from "./publish.js";
import { changeStage, closeOpenInvites, KEPT_STAGES, syncCandidateStatus, WAITING_STAGES } from "./submissions.js";

/** Waiting applicants of a closed vacancy move to `closed` this many days after the close: the extension window. */
export const CLOSE_WAITING_AFTER_DAYS = EXTEND_GRACE_DAYS;
/** At most this many rows per maintenance run; the next run continues. */
const CLOSE_BATCH = 500;

export type CloseOptions = { reason: Exclude<PostingClosedReason, "expired">; tellWaiting: boolean; cancelInterviews: boolean };
export type KeptApplicant = { id: string; fullName: string | null; stage: (typeof KEPT_STAGES)[number] };

/** The rejection reason the waiting people hear: "position filled" for a filled vacancy, otherwise "vacancy closed". */
export function reasonForClose(reason: CloseOptions["reason"]): SubmissionRejectionReason {
  return reason === "filled" ? "position_filled" : "vacancy_closed";
}

const LIVE_INVITES = ["proposed", "accepted"] as const;

/** People at interview or offer: closing never changes them, and the close dialog lists them with links. */
async function keptApplicants(companyId: string, postingId: string): Promise<KeptApplicant[]> {
  const rows = await db
    .select({ id: submissions.id, snapshot: submissions.snapshot, stage: submissions.stage })
    .from(submissions)
    .where(and(eq(submissions.companyId, companyId), eq(submissions.postingId, postingId), inArray(submissions.stage, [...KEPT_STAGES])))
    .orderBy(asc(submissions.deliveredAt), asc(submissions.id))
    .limit(100);
  return rows.map((r) => ({ id: r.id, fullName: r.snapshot?.fullName ?? null, stage: r.stage as KeptApplicant["stage"] }));
}

/** Proposed and accepted interview invitations to the posting's applicants whose outcome is still open. */
async function liveInvites(companyId: string, postingId: string) {
  return db
    .select({ invite: interviewInvites, submission: submissions })
    .from(interviewInvites)
    .innerJoin(submissions, eq(submissions.id, interviewInvites.submissionId))
    .where(
      and(
        eq(submissions.companyId, companyId),
        eq(submissions.postingId, postingId),
        inArray(interviewInvites.status, [...LIVE_INVITES]),
        inArray(submissions.stage, [...WAITING_STAGES, ...KEPT_STAGES]),
      ),
    )
    .orderBy(asc(interviewInvites.startsAt));
}

/** People still waiting: platform applicants (told when "tell them" is on) and people the employer added (never told). */
async function waitingCounts(companyId: string, postingId: string): Promise<{ waiting: number; added: number }> {
  const [row] = await db
    .select({
      waiting: sql<number>`count(*) filter (where ${submissions.source} = 'platform')::int`,
      added: sql<number>`count(*) filter (where ${submissions.source} = 'added')::int`,
    })
    .from(submissions)
    .where(
      and(eq(submissions.companyId, companyId), eq(submissions.postingId, postingId), inArray(submissions.stage, [...WAITING_STAGES])),
    );
  return { waiting: row?.waiting ?? 0, added: row?.added ?? 0 };
}

/** What the close dialog says before anything happens: how many are waiting, who is kept, how many interviews. */
export async function closePreview(companyId: string, postingId: string) {
  const posting = await db.query.postings.findFirst({
    where: and(eq(postings.id, postingId), eq(postings.companyId, companyId)),
    columns: { id: true },
  });
  if (!posting) throw postingNotFound();
  const [counts, kept, invites] = await Promise.all([
    waitingCounts(companyId, postingId),
    keptApplicants(companyId, postingId),
    liveInvites(companyId, postingId),
  ]);
  return { ...counts, kept, interviews: invites.length };
}

/**
 * Closes the vacancy, then answers people as the employer chose. The close itself is one transaction; the answers
 * follow it, one person at a time, so a person who changed meanwhile (withdrew, was moved by a colleague) is skipped
 * rather than failing the close. Anyone left waiting is closed by the 14-day rule.
 */
export async function closeVacancy(companyId: string, postingId: string, actor: Actor, options: CloseOptions, now = new Date()) {
  const posting: Posting = await closePosting(companyId, postingId, actor, options.reason);
  let told = 0;
  if (options.tellWaiting) {
    const reason = reasonForClose(options.reason);
    const waiting = await db
      .select()
      .from(submissions)
      .where(
        and(eq(submissions.companyId, companyId), eq(submissions.postingId, postingId), inArray(submissions.stage, [...WAITING_STAGES])),
      )
      .orderBy(asc(submissions.deliveredAt), asc(submissions.id));
    for (const row of waiting) {
      try {
        await changeStage(row, "rejected", reason, actor.userId, now);
        told++;
      } catch (err) {
        if (!(err instanceof ApiError)) throw err;
      }
    }
  }
  let interviewsCancelled = 0;
  if (options.cancelInterviews) {
    for (const { invite, submission } of await liveInvites(companyId, postingId)) {
      try {
        await cancelInvite(submission, invite.id, actor.userId, now);
        interviewsCancelled++;
      } catch (err) {
        if (!(err instanceof ApiError)) throw err;
      }
    }
  }
  await recordEvent({
    userId: actor.userId,
    actor: actor.kind,
    type: "posting.close_answered",
    entityType: "posting",
    entityId: postingId,
    data: { companyId, reason: options.reason, tellWaiting: options.tellWaiting, told, interviewsCancelled },
  });
  return { posting, told, kept: await keptApplicants(companyId, postingId), interviewsCancelled };
}

/**
 * The 14-day rule (H4 step 5): applicants still waiting fourteen days after their vacancy closed move to `closed`,
 * and each hears once that the company closed the vacancy. An expired vacancy can be extended for fourteen days after
 * it ran out; it closes no earlier than that, and an extension clears `closed_at`. Idempotent: a row moves only from
 * the stage it was read in.
 */
export async function closeWaitingApplicants(now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - CLOSE_WAITING_AFTER_DAYS * 86_400_000);
  const due = await db
    .select({ submission: submissions })
    .from(submissions)
    .innerJoin(postings, eq(postings.id, submissions.postingId))
    .where(and(inArray(submissions.stage, [...WAITING_STAGES]), eq(postings.status, "closed"), lte(postings.closedAt, cutoff)))
    .orderBy(asc(submissions.deliveredAt), asc(submissions.id))
    .limit(CLOSE_BATCH);
  let closed = 0;
  for (const { submission } of due) {
    const [updated] = await db
      .update(submissions)
      .set({ stage: "closed", stageChangedAt: now, updatedAt: now })
      .where(and(eq(submissions.id, submission.id), eq(submissions.stage, submission.stage)))
      .returning();
    if (!updated) continue;
    closed++;
    await recordEvent({
      userId: null,
      actor: "system",
      type: "submission.stage_changed",
      entityType: "submission",
      entityId: submission.id,
      data: { companyId: submission.companyId, from: submission.stage, to: "closed", via: "vacancy_closed" },
    });
    await closeOpenInvites(eq(interviewInvites.submissionId, submission.id), now);
    await syncCandidateStatus(updated, "closed");
  }
  return closed;
}
