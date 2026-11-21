/**
 * Working as a team (HIRING_PLAN.md H12), under /api/v1/employer/companies/:companyId. Registered inside
 * `employerRoutes` (flag and sign-in first); every route declares the roles it allows and finds rows by their id and
 * the company id together. Not-yours, and an applicant an interviewer can't see, is 404.
 *
 * - Assignment, a vacancy's owner and team, and the interviewers on an invitation: owners and recruiters.
 * - Notes: everyone who can open the applicant (an interviewer only theirs); only the author deletes one.
 * - A vacancy's activity: owners and recruiters; member display names and applicants' names as written only.
 *
 * Note bodies are never logged or put in events: events keep ids and counts.
 */
import { and, desc, eq, inArray, isNotNull, ne, or, sql } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { db } from "../../db/client.js";
import { companyMembers, events, interviewInvites, postings, submissions, users } from "../../db/schema.js";
import { ApiError } from "../../http/errors.js";
import { currentUser } from "../../http/security.js";
import { recordEvent } from "../events/service.js";
import { ALL_ROLES, companyAccess, DECIDING_ROLES } from "./access.js";
import { InviteOut, inviteOut } from "./invite-routes.js";
import { addNote, deleteNote, MENTIONS_MAX, NOTE_MAX, notesFor } from "./notes.js";
import { postingNotFound } from "./publish.js";
import { NoteOut, noteOut } from "./submission-routes.js";
import { applicantRemoved, findSubmission } from "./submissions.js";
import { checkMembers, findVisibleSubmission, INTERVIEWERS_MAX, TEAM_MAX } from "./team.js";

const noNul = (v: string) => !v.includes("\0");
const SubmissionParams = z.object({ companyId: z.uuid(), submissionId: z.uuid() });
const PostingParams = z.object({ companyId: z.uuid(), postingId: z.uuid() });

/** At most this many entries in a vacancy's activity, newest first. */
export const ACTIVITY_SHOWN = 100;

/** What a vacancy's activity shows; every other event (views, downloads, AI use) stays out. */
export const ACTIVITY_TYPES = [
  "posting.created",
  "posting.team_changed",
  "posting.close_answered",
  "posting.past_applicants_invited",
  "employer.applicants_added",
  "submission.stage_changed",
  "submission.assigned",
  "submission.invite_created",
  "submission.interview_scheduled",
  "submission.invite_cancelled",
  "submission.interview_outcome",
  "submission.feedback_saved",
  "submission.offer_sent",
  "submission.offer_withdrawn",
  "submission.note_added",
] as const;
type ActivityType = (typeof ACTIVITY_TYPES)[number];

const ActivityOut = z.object({
  id: z.uuid(),
  type: z.enum(ACTIVITY_TYPES),
  at: z.string(),
  /** The colleague's display name; null when they left the company or have none. */
  byName: z.string().nullable(),
  submissionId: z.uuid().nullable(),
  /** As written in the CV; null for vacancy events and once the person withdrew or the CV was removed. */
  fullName: z.string().nullable(),
  /** For a stage change, the new stage. */
  stage: z.string().nullable(),
  /** For an interview outcome. */
  outcome: z.string().nullable(),
  /** For applicants added or past applicants invited. */
  count: z.number().int().nullable(),
});

const str = (v: unknown) => (typeof v === "string" ? v : null);
const int = (v: unknown) => (typeof v === "number" && Number.isInteger(v) ? v : null);

async function companyPosting(companyId: string, postingId: string) {
  const posting = await db.query.postings.findFirst({
    where: and(eq(postings.id, postingId), eq(postings.companyId, companyId)),
    columns: { id: true, ownerUserId: true, team: true },
  });
  if (!posting) throw postingNotFound();
  return posting;
}

export const teamRoutes: FastifyPluginAsyncZod = async (app) => {
  app.put(
    "/companies/:companyId/submissions/:submissionId/assignee",
    {
      config: { rateLimit: { max: 300, timeWindow: "1 hour" } },
      schema: {
        tags: ["employer"],
        description:
          "Assigns the applicant to a colleague (any role), or clears it (`userId: null`). An interviewer sees only the " +
          "applicants assigned to them or on an interview they take part in. Refused once the CV is gone.",
        params: SubmissionParams,
        body: z.object({ userId: z.uuid().nullable() }),
        response: { 200: z.object({ assigneeUserId: z.uuid().nullable() }) },
      },
    },
    async (request) => {
      const { company } = await companyAccess(request, request.params.companyId, { write: true, roles: DECIDING_ROLES });
      const submission = await findSubmission(company.id, request.params.submissionId);
      if (!submission.snapshot) throw applicantRemoved();
      const userId = request.body.userId ? (await checkMembers(company.id, [request.body.userId]))[0]! : null;
      if (userId !== submission.assigneeUserId) {
        await db
          .update(submissions)
          .set({ assigneeUserId: userId, updatedAt: new Date() })
          .where(and(eq(submissions.id, submission.id), eq(submissions.companyId, company.id)));
        await recordEvent({
          userId: currentUser(request).id,
          actor: "employer",
          type: "submission.assigned",
          entityType: "submission",
          entityId: submission.id,
          data: { companyId: company.id, assigned: !!userId },
        });
      }
      return { assigneeUserId: userId };
    },
  );

  app.put(
    "/companies/:companyId/postings/:postingId/team",
    {
      config: { rateLimit: { max: 120, timeWindow: "1 hour" } },
      schema: {
        tags: ["employer"],
        description:
          `Sets the vacancy's owner and team (owners and recruiters only; at most ${TEAM_MAX}). New applicants, the ` +
          "morning brief, invitation answers and vacancy reminders go to them; with nobody set, to every owner and recruiter.",
        params: PostingParams,
        body: z.object({ ownerUserId: z.uuid().nullable(), team: z.array(z.uuid()).max(TEAM_MAX) }),
        response: { 200: z.object({ ownerUserId: z.uuid().nullable(), team: z.array(z.uuid()) }) },
      },
    },
    async (request) => {
      const { company } = await companyAccess(request, request.params.companyId, { write: true, roles: DECIDING_ROLES });
      const posting = await companyPosting(company.id, request.params.postingId);
      const { ownerUserId } = request.body;
      const checked = await checkMembers(company.id, [...(ownerUserId ? [ownerUserId] : []), ...request.body.team], {
        deciding: true,
      });
      const team = checked.filter((id) => id !== ownerUserId);
      await db
        .update(postings)
        .set({ ownerUserId, team, updatedAt: new Date() })
        .where(and(eq(postings.id, posting.id), eq(postings.companyId, company.id)));
      await recordEvent({
        userId: currentUser(request).id,
        actor: "employer",
        type: "posting.team_changed",
        entityType: "posting",
        entityId: posting.id,
        data: { companyId: company.id, owner: !!ownerUserId, team: team.length },
      });
      return { ownerUserId, team };
    },
  );

  app.put(
    "/companies/:companyId/submissions/:submissionId/invites/:inviteId/interviewers",
    {
      config: { rateLimit: { max: 120, timeWindow: "1 hour" } },
      schema: {
        tags: ["employer"],
        description:
          `Sets the colleagues taking part in an interview (any role; at most ${INTERVIEWERS_MAX}). They can open the ` +
          "applicant while the interview waits or is agreed, and get its reminders.",
        params: SubmissionParams.extend({ inviteId: z.uuid() }),
        body: z.object({ userIds: z.array(z.uuid()).max(INTERVIEWERS_MAX) }),
        response: { 200: z.object({ invite: InviteOut }) },
      },
    },
    async (request) => {
      const { company } = await companyAccess(request, request.params.companyId, { write: true, roles: DECIDING_ROLES });
      const submission = await findSubmission(company.id, request.params.submissionId);
      if (!submission.snapshot) throw applicantRemoved();
      const userIds = await checkMembers(company.id, request.body.userIds);
      const [invite] = await db
        .update(interviewInvites)
        .set({ interviewerIds: userIds })
        .where(and(eq(interviewInvites.id, request.params.inviteId), eq(interviewInvites.submissionId, submission.id)))
        .returning();
      if (!invite) throw new ApiError(404, "not_found", "Interview not found");
      await recordEvent({
        userId: currentUser(request).id,
        actor: "employer",
        type: "submission.interviewers_changed",
        entityType: "submission",
        entityId: submission.id,
        data: { companyId: company.id, inviteId: invite.id, interviewers: userIds.length },
      });
      return { invite: inviteOut(invite) };
    },
  );

  app.post(
    "/companies/:companyId/submissions/:submissionId/notes",
    {
      config: { rateLimit: { max: 300, timeWindow: "1 hour" } },
      schema: {
        tags: ["employer"],
        description:
          `Adds a note to the team's thread (up to ${NOTE_MAX} characters), mentioning up to ${MENTIONS_MAX} colleagues ` +
          "who can open this applicant (mention_not_allowed otherwise). Each one mentioned is told; the note itself never " +
          "leaves the site. Notes go with the CV. Returns the thread.",
        params: SubmissionParams,
        body: z.object({
          body: z.string().max(NOTE_MAX).refine(noNul, "Invalid text"),
          mentions: z.array(z.uuid()).max(MENTIONS_MAX).optional(),
        }),
        response: { 201: z.object({ notes: z.array(NoteOut) }) },
      },
    },
    async (request, reply) => {
      const access = await companyAccess(request, request.params.companyId, { write: true, roles: ALL_ROLES });
      const userId = currentUser(request).id;
      const submission = await findVisibleSubmission(access, userId, request.params.submissionId);
      await addNote(submission, userId, request.body.body, request.body.mentions ?? []);
      return reply.status(201).send({ notes: (await notesFor(submission, userId)).map(noteOut) });
    },
  );

  app.delete(
    "/companies/:companyId/submissions/:submissionId/notes/:noteId",
    {
      config: { rateLimit: { max: 300, timeWindow: "1 hour" } },
      schema: {
        tags: ["employer"],
        description: "Deletes one of your own notes. Returns the thread.",
        params: SubmissionParams.extend({ noteId: z.uuid() }),
        response: { 200: z.object({ notes: z.array(NoteOut) }) },
      },
    },
    async (request) => {
      const access = await companyAccess(request, request.params.companyId, { write: true, roles: ALL_ROLES });
      const userId = currentUser(request).id;
      const submission = await findVisibleSubmission(access, userId, request.params.submissionId);
      await deleteNote(submission, request.params.noteId, userId);
      return { notes: (await notesFor(submission, userId)).map(noteOut) };
    },
  );

  app.get(
    "/companies/:companyId/postings/:postingId/activity",
    {
      config: { rateLimit: { max: 300, timeWindow: "1 hour" } },
      schema: {
        tags: ["employer"],
        description:
          `What the team did on this vacancy and its applicants, newest first (at most ${ACTIVITY_SHOWN}): stage changes, ` +
          "assignments, interviews, feedback, offers and notes (never their text). Owners and recruiters only.",
        params: PostingParams,
        response: { 200: z.object({ activity: z.array(ActivityOut) }) },
      },
    },
    async (request) => {
      const { company } = await companyAccess(request, request.params.companyId, { roles: DECIDING_ROLES });
      const posting = await companyPosting(company.id, request.params.postingId);
      const ofPosting = db
        .select({ id: submissions.id })
        .from(submissions)
        .where(and(eq(submissions.companyId, company.id), eq(submissions.postingId, posting.id)));
      const rows = await db
        .select({
          id: events.id,
          type: events.type,
          at: events.createdAt,
          data: events.data,
          entityType: events.entityType,
          entityId: events.entityId,
          // A former colleague is not named: the team list no longer shows them either.
          byName: sql<string | null>`(case when ${companyMembers.userId} is not null then ${users.displayName} end)`,
          fullName: sql<string | null>`${submissions.snapshot}->>'fullName'`,
        })
        .from(events)
        .leftJoin(companyMembers, and(eq(companyMembers.companyId, company.id), eq(companyMembers.userId, events.userId)))
        .leftJoin(users, eq(users.id, companyMembers.userId))
        .leftJoin(
          submissions,
          and(eq(events.entityType, "submission"), eq(submissions.id, events.entityId), eq(submissions.companyId, company.id)),
        )
        .where(
          and(
            eq(events.actor, "employer"),
            inArray(events.type, [...ACTIVITY_TYPES]),
            sql`${events.data}->>'companyId' = ${company.id}`,
            or(
              and(eq(events.entityType, "posting"), eq(events.entityId, posting.id)),
              and(eq(events.entityType, "submission"), inArray(events.entityId, ofPosting)),
            ),
            // Opening an applicant (new → viewed) is not something the team did.
            or(ne(events.type, "submission.stage_changed"), sql`${events.data}->>'to' <> 'viewed'`),
            isNotNull(events.entityId),
          ),
        )
        .orderBy(desc(events.createdAt), desc(events.id))
        .limit(ACTIVITY_SHOWN);
      return {
        activity: rows.map((r) => ({
          id: r.id,
          type: r.type as ActivityType,
          at: r.at.toISOString(),
          byName: r.byName?.trim() || null,
          submissionId: r.entityType === "submission" ? r.entityId : null,
          fullName: r.fullName?.trim() || null,
          stage: r.type === "submission.stage_changed" ? str(r.data.to) : null,
          outcome: r.type === "submission.interview_outcome" ? str(r.data.outcome) : null,
          count:
            r.type === "employer.applicants_added"
              ? int(r.data.count)
              : r.type === "posting.past_applicants_invited"
                ? int(r.data.invited)
                : null,
        })),
      };
    },
  );
};
