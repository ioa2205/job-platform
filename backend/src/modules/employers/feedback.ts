/**
 * Interview feedback (HIRING_PLAN.md H7 step 3, D8): one entry per interviewer per interview, with a rating per
 * checklist line, an overall answer and notes. Feedback is about the person, so it lives only as long as their CV:
 * removed at withdrawal and at the retention purge, and never logged.
 *
 * Who sees what: members who decide (owner, recruiter) always see every colleague's feedback; anyone else (the H12
 * interviewer role) sees colleagues' feedback only after submitting their own, so the first opinion is their own.
 */
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "../../db/client.js";
import {
  interviewFeedback,
  interviewInvites,
  postings,
  users,
  type CompanyRole,
  type FeedbackOverall,
  type FeedbackRating,
} from "../../db/schema.js";
import { ApiError } from "../../http/errors.js";
import { recordEvent } from "../events/service.js";
import { DECIDING_ROLES } from "./access.js";
import { buildChecklist } from "./assistant/checklist.js";
import { applicantRemoved, type Submission } from "./submissions.js";

export const FEEDBACK_NOTES_MAX = 4000;
export const RATINGS = ["strong", "ok", "weak", "not_covered"] as const satisfies readonly FeedbackRating[];
export const OVERALLS = ["yes", "maybe", "no"] as const satisfies readonly FeedbackOverall[];

export type Feedback = typeof interviewFeedback.$inferSelect;
export type FeedbackInput = { ratings: Record<string, FeedbackRating>; overall: FeedbackOverall; notes?: string | null };
export type FeedbackView = Feedback & { authorName: string | null; mine: boolean };

/** The checklist line ids a rating may name: the posting's lines (an added person without a posting has none). */
async function checklistIds(submission: Submission): Promise<Set<string>> {
  if (!submission.postingId) return new Set();
  const posting = await db.query.postings.findFirst({
    where: and(eq(postings.id, submission.postingId), eq(postings.companyId, submission.companyId)),
    columns: { content: true },
  });
  // H9: screening questions were answered by the applicant; interviewers rate the must-haves only.
  return new Set(buildChecklist({ ...posting?.content, questions: undefined }).items.map((i) => i.id));
}

/** Saves (or replaces) the member's own feedback on one agreed interview of this applicant. */
export async function saveFeedback(
  submission: Submission,
  inviteId: string,
  input: FeedbackInput,
  memberId: string,
  now = new Date(),
): Promise<Feedback> {
  const invite = await db.query.interviewInvites.findFirst({
    where: and(eq(interviewInvites.id, inviteId), eq(interviewInvites.submissionId, submission.id)),
    columns: { id: true, status: true },
  });
  if (!invite) throw new ApiError(404, "not_found", "Interview not found");
  if (!submission.snapshot) throw applicantRemoved();
  if (invite.status !== "accepted") throw new ApiError(409, "invite_not_accepted", "Feedback is for an agreed interview");
  const allowed = await checklistIds(submission);
  for (const key of Object.keys(input.ratings)) {
    if (!allowed.has(key)) throw new ApiError(400, "unknown_item", "A rating names a line that is not on this vacancy's checklist");
  }
  const notes = input.notes?.trim() || null;
  if (notes && notes.length > FEEDBACK_NOTES_MAX) throw new ApiError(400, "notes_too_long", "Notes are too long");
  const values = { ratings: input.ratings, overall: input.overall, notes, updatedAt: now };
  const [row] = await db
    .insert(interviewFeedback)
    .values({ inviteId: invite.id, submissionId: submission.id, authorId: memberId, ...values })
    .onConflictDoUpdate({ target: [interviewFeedback.inviteId, interviewFeedback.authorId], set: values })
    .returning();
  // The event says that feedback exists, never what it says.
  await recordEvent({
    userId: memberId,
    actor: "employer",
    type: "submission.feedback_saved",
    entityType: "submission",
    entityId: submission.id,
    data: { companyId: submission.companyId, inviteId: invite.id },
  });
  return row!;
}

/** The applicant's feedback this member may read, oldest first, and the team's overall count. */
export async function feedbackFor(
  submission: Pick<Submission, "id">,
  memberId: string,
  role: CompanyRole,
): Promise<{ entries: FeedbackView[]; summary: Record<FeedbackOverall, number> }> {
  const rows = await db
    .select({ feedback: interviewFeedback, authorName: sql<string | null>`coalesce(${users.displayName}, ${users.telegramUsername})` })
    .from(interviewFeedback)
    .leftJoin(users, eq(users.id, interviewFeedback.authorId))
    .where(eq(interviewFeedback.submissionId, submission.id))
    .orderBy(asc(interviewFeedback.createdAt), asc(interviewFeedback.id));
  const wroteOn = new Set(rows.filter((r) => r.feedback.authorId === memberId).map((r) => r.feedback.inviteId));
  const seesAll = DECIDING_ROLES.includes(role);
  const visible = rows.filter((r) => r.feedback.authorId === memberId || seesAll || wroteOn.has(r.feedback.inviteId));
  const summary: Record<FeedbackOverall, number> = { yes: 0, maybe: 0, no: 0 };
  for (const r of visible) summary[r.feedback.overall] += 1;
  return {
    entries: visible.map((r) => ({ ...r.feedback, authorName: r.authorName ?? null, mine: r.feedback.authorId === memberId })),
    summary,
  };
}

/** Feedback goes with the CV (HIRING_PLAN.md 6.6): at withdrawal, at the retention purge and with the row. */
export async function deleteFeedback(submissionIds: string[]): Promise<void> {
  if (submissionIds.length) await db.delete(interviewFeedback).where(inArray(interviewFeedback.submissionId, submissionIds));
}
