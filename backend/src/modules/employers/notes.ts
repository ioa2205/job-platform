/**
 * The team's notes about an applicant (HIRING_PLAN.md H12 step 4): a thread instead of one shared text.
 *
 * - **Who.** Every member who may see the applicant reads and writes (an interviewer only theirs); only the author
 *   deletes a note.
 * - **Mentions.** A note may name up to 10 colleagues who can open this applicant; each gets `employer_mention` (in
 *   Telegram with the vacancy title and the applicant's name as written, read when it is sent). Never the note itself:
 *   Telegram keeps messages after we delete a CV.
 * - **Lifetime.** Notes are about the person, so they go with the CV: at withdrawal, at the retention purge and with
 *   the row (section 6.6). None is written once the CV is gone. Never logged; admins never see them.
 */
import { and, asc, eq, inArray, isNotNull } from "drizzle-orm";
import { db } from "../../db/client.js";
import { submissionNotes, submissions, users, vacancies } from "../../db/schema.js";
import { ApiError } from "../../http/errors.js";
import { recordEvent } from "../events/service.js";
import { notify } from "../notifications/service.js";
import { memberSees, rolesOf } from "./team.js";
import { applicantRemoved, type Submission } from "./submissions.js";

export const NOTE_MAX = 2000;
export const MENTIONS_MAX = 10;
/** A thread shows at most this many notes, oldest first. */
export const NOTES_SHOWN = 200;

export type NoteView = {
  id: string;
  authorId: string | null;
  authorName: string | null;
  body: string;
  mentions: { userId: string; name: string | null }[];
  createdAt: Date;
  mine: boolean;
};

export const noteNotFound = () => new ApiError(404, "not_found", "Note not found");
export const mentionNotAllowed = () =>
  new ApiError(400, "mention_not_allowed", "You can mention only colleagues who can open this applicant");

/** The applicant's notes, oldest first, with authors' and mentioned members' display names (never contacts). */
export async function notesFor(submission: Pick<Submission, "id" | "companyId">, viewerId: string): Promise<NoteView[]> {
  const rows = await db
    .select()
    .from(submissionNotes)
    .where(and(eq(submissionNotes.submissionId, submission.id), eq(submissionNotes.companyId, submission.companyId)))
    .orderBy(asc(submissionNotes.createdAt), asc(submissionNotes.id))
    .limit(NOTES_SHOWN);
  const ids = [...new Set(rows.flatMap((r) => [r.authorId, ...r.mentions]).filter((id): id is string => !!id))];
  const names = new Map<string, string | null>(
    ids.length
      ? (await db.select({ id: users.id, name: users.displayName }).from(users).where(inArray(users.id, ids))).map((u) => [
          u.id,
          u.name,
        ])
      : [],
  );
  return rows.map((r) => ({
    id: r.id,
    authorId: r.authorId,
    authorName: r.authorId ? (names.get(r.authorId) ?? null) : null,
    body: r.body,
    mentions: r.mentions.map((userId) => ({ userId, name: names.get(userId) ?? null })),
    createdAt: r.createdAt,
    mine: r.authorId === viewerId,
  }));
}

/**
 * Adds a note. Mentioned colleagues must be members who may open this applicant (an interviewer only when it is
 * theirs); mentioning yourself is ignored. Refused once the CV is gone (`applicant_removed`).
 */
export async function addNote(submission: Submission, authorId: string, body: string, mentions: readonly string[], now = new Date()) {
  const text = body.trim();
  if (!text) throw new ApiError(400, "note_empty", "Write the note first");
  const others = [...new Set(mentions)].filter((id) => id !== authorId);
  const roles = await rolesOf(submission.companyId, others);
  for (const id of others) {
    const role = roles.get(id);
    if (!role || !(await memberSees(submission.companyId, id, role, submission.id))) throw mentionNotAllowed();
  }
  // The row is locked while the CV is checked and the note written: a withdrawal waits, then removes the note with
  // the rest, so no note outlives the CV.
  const note = await db.transaction(async (tx) => {
    const [still] = await tx
      .select({ id: submissions.id })
      .from(submissions)
      .where(and(eq(submissions.id, submission.id), eq(submissions.companyId, submission.companyId), isNotNull(submissions.snapshot)))
      .for("update")
      .limit(1);
    if (!still) throw applicantRemoved();
    const [row] = await tx
      .insert(submissionNotes)
      .values({ submissionId: submission.id, companyId: submission.companyId, authorId, body: text, mentions: others, createdAt: now })
      .returning();
    return row!;
  });
  await recordEvent({
    userId: authorId,
    actor: "employer",
    type: "submission.note_added",
    entityType: "submission",
    entityId: submission.id,
    data: { companyId: submission.companyId, noteId: note.id, mentions: others.length },
  });
  if (others.length) {
    const [vacancy, author] = await Promise.all([
      db.query.vacancies.findFirst({ where: eq(vacancies.id, submission.vacancyId), columns: { title: true } }),
      db.query.users.findFirst({ where: eq(users.id, authorId), columns: { displayName: true } }),
    ]);
    for (const userId of others) {
      await notify(userId, {
        kind: "employer_mention",
        companyId: submission.companyId,
        submissionId: submission.id,
        noteId: note.id,
        title: vacancy?.title ?? "",
        by: author?.displayName?.trim() || null,
      });
    }
  }
  return note;
}

/** Deletes one of the author's own notes; anyone else's, or another applicant's, is 404. */
export async function deleteNote(submission: Pick<Submission, "id" | "companyId">, noteId: string, authorId: string): Promise<void> {
  const deleted = await db
    .delete(submissionNotes)
    .where(
      and(
        eq(submissionNotes.id, noteId),
        eq(submissionNotes.submissionId, submission.id),
        eq(submissionNotes.companyId, submission.companyId),
        eq(submissionNotes.authorId, authorId),
      ),
    )
    .returning({ id: submissionNotes.id });
  if (!deleted.length) throw noteNotFound();
  await recordEvent({
    userId: authorId,
    actor: "employer",
    type: "submission.note_deleted",
    entityType: "submission",
    entityId: submission.id,
    data: { companyId: submission.companyId, noteId },
  });
}

/** Removes every note of these applicants (withdrawal, retention purge). */
export async function deleteNotes(submissionIds: string[]): Promise<void> {
  if (submissionIds.length) await db.delete(submissionNotes).where(inArray(submissionNotes.submissionId, submissionIds));
}
