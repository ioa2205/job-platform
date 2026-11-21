/**
 * The team's interviews (HIRING_PLAN.md H7): the company calendar, a calendar file per interview, "How did it go?"
 * outcomes and the employer's reminders.
 *
 * Everything reads `interview_invites` joined to the company's own `submissions` and vacancies, never the candidate's
 * `interviews` row. Names come from the snapshot (what the person sent), and only for this company's applicants.
 */
import { and, asc, eq, gte, inArray, isNotNull, isNull, lt, notInArray, sql, type SQL } from "drizzle-orm";
import { db } from "../../db/client.js";
import { companies, interviewInvites, submissions, vacancies, type InterviewOutcome } from "../../db/schema.js";
import { ApiError } from "../../http/errors.js";
import { interviewIcs } from "../interviews/service.js";
import { recordEvent } from "../events/service.js";
import { notify } from "../notifications/service.js";
import { lastSlotSql, type Invite } from "./invites.js";
import { isDeciding } from "./access.js";
import { postingAudience, rolesOf } from "./team.js";
import type { Submission } from "./submissions.js";

const HOUR = 3_600_000;
const DAY = 86_400_000;
/** The reminder goes two hours before an accepted interview. */
export const REMINDER_LEAD_MS = 2 * HOUR;
/** "How did it go?" is asked once the interview ended, for interviews that ended in the last three days. */
export const OUTCOME_WINDOW_MS = 3 * DAY;
/** The calendar answers at most this many days at once. */
export const CALENDAR_MAX_DAYS = 120;
export const OUTCOMES = ["next_round", "offer", "not_fit", "no_show"] as const satisfies readonly InterviewOutcome[];

export type CalendarRow = {
  invite: Invite;
  submissionId: string;
  postingId: string | null;
  vacancyId: string;
  title: string;
  fullName: string | null;
  source: Submission["source"];
  stage: Submission["stage"];
};

/**
 * Every accepted or proposed interview in the company that overlaps [from, to): an accepted one by its time, a
 * proposed one by any of its offered times. Soonest first.
 */
export async function companyInterviews(
  companyId: string,
  from: Date,
  to: Date,
  postingId?: string,
  visible?: SQL,
): Promise<CalendarRow[]> {
  const rows = await db
    .select({
      invite: interviewInvites,
      submissionId: submissions.id,
      postingId: submissions.postingId,
      vacancyId: submissions.vacancyId,
      title: vacancies.title,
      fullName: sql<string | null>`${submissions.snapshot}->>'fullName'`,
      source: submissions.source,
      stage: submissions.stage,
    })
    .from(interviewInvites)
    .innerJoin(submissions, eq(submissions.id, interviewInvites.submissionId))
    .innerJoin(vacancies, eq(vacancies.id, submissions.vacancyId))
    .where(
      and(
        eq(submissions.companyId, companyId),
        postingId ? eq(submissions.postingId, postingId) : undefined,
        visible,
        inArray(interviewInvites.status, ["accepted", "proposed"]),
        lt(interviewInvites.startsAt, to),
        sql`${lastSlotSql} >= ${from.toISOString()}::timestamptz`,
      ),
    )
    .orderBy(asc(interviewInvites.startsAt), asc(interviewInvites.id))
    .limit(500);
  return rows;
}

/** One of the company's invitations by id, with its applicant; another company's (or one the member can't see) is 404. */
export async function companyInvite(companyId: string, inviteId: string, visible?: SQL) {
  const [row] = await db
    .select({ invite: interviewInvites, submission: submissions, title: vacancies.title })
    .from(interviewInvites)
    .innerJoin(submissions, eq(submissions.id, interviewInvites.submissionId))
    .innerJoin(vacancies, eq(vacancies.id, submissions.vacancyId))
    .where(and(eq(interviewInvites.id, inviteId), eq(submissions.companyId, companyId), visible))
    .limit(1);
  if (!row) throw new ApiError(404, "not_found", "Interview not found");
  return row;
}

/** The team's calendar file for an accepted interview: the applicant's name as written and the vacancy. */
export function inviteCalendar(
  invite: Invite,
  opts: { title: string; fullName: string | null; companyName: string },
  now = new Date(),
): string {
  if (invite.status !== "accepted") throw new ApiError(409, "invite_not_accepted", "Only an agreed interview has a calendar file");
  const who = opts.fullName?.trim() || null;
  return interviewIcs(
    {
      id: invite.id,
      startsAt: invite.startsAt,
      durationMinutes: invite.durationMinutes,
      title: who ? `${who} — ${opts.title}` : opts.title,
      company: opts.companyName,
      contactName: null,
      meetingUrl: invite.meetingUrl,
      notes: invite.note,
      location: invite.format === "in_person" ? invite.location : null,
      status: "scheduled",
    },
    now,
  );
}

/**
 * "How did it go?" (H7 step 4). Records what happened; the follow-up (invite again, the offer form, Not a fit) is
 * the employer's next step in the app or the bot. "Didn't come" is an event of this company only: never shared with
 * other companies and never shown to the candidate.
 */
export async function recordOutcome(
  submission: Submission,
  inviteId: string,
  outcome: InterviewOutcome,
  memberId: string,
  now = new Date(),
): Promise<Invite> {
  const invite = await db.query.interviewInvites.findFirst({
    where: and(eq(interviewInvites.id, inviteId), eq(interviewInvites.submissionId, submission.id)),
  });
  if (!invite) throw new ApiError(404, "not_found", "Interview not found");
  if (invite.status !== "accepted") throw new ApiError(409, "invite_not_accepted", "This interview was not agreed");
  if (invite.startsAt.getTime() > now.getTime()) throw new ApiError(409, "interview_not_started", "This interview has not started yet");
  const [updated] = await db
    .update(interviewInvites)
    .set({
      outcome,
      outcomeAt: now,
      outcomeBy: memberId,
      updatedAt: now,
      // Answered here, so the prompt is not sent afterwards.
      remindersSent: sql`case when 'outcome' = any(${interviewInvites.remindersSent}) then ${interviewInvites.remindersSent} else array_append(${interviewInvites.remindersSent}, 'outcome') end`,
    })
    .where(eq(interviewInvites.id, invite.id))
    .returning();
  if (outcome === "no_show" && invite.outcome !== "no_show") {
    await recordEvent({
      userId: memberId,
      actor: "employer",
      type: "interview.no_show",
      entityType: "submission",
      entityId: submission.id,
      data: { companyId: submission.companyId, inviteId: invite.id },
    });
  }
  await recordEvent({
    userId: memberId,
    actor: "employer",
    type: "submission.interview_outcome",
    entityType: "submission",
    entityId: submission.id,
    data: { companyId: submission.companyId, inviteId: invite.id, outcome },
  });
  return updated!;
}

/**
 * Who hears about an interview or an offer: the member who arranged it while they still decide in the company, else
 * the vacancy's owner and team (H12). With `interviewers`, the interview's interviewers too: they get the reminder.
 */
export async function recipients(
  ref: { companyId: string; postingId: string | null },
  createdBy: string | null,
  interviewers: readonly string[] = [],
): Promise<string[]> {
  const roles = await rolesOf(ref.companyId, [...(createdBy ? [createdBy] : []), ...interviewers]);
  const arranger = createdBy && roles.has(createdBy) && isDeciding(roles.get(createdBy)!) ? [createdBy] : [];
  const deciders = arranger.length ? arranger : await postingAudience(ref.companyId, ref.postingId);
  return [...new Set([...deciders, ...interviewers.filter((id) => roles.has(id))])];
}

/** Claims one reminder key on the invitations matching `where` (in one statement, so each is sent once). */
async function claim(key: "soon" | "outcome", where: ReturnType<typeof and>) {
  return db
    .update(interviewInvites)
    .set({ remindersSent: sql`array_append(${interviewInvites.remindersSent}, ${key})` })
    .where(and(where, sql`not (${key} = any(${interviewInvites.remindersSent}))`))
    .returning();
}

/**
 * Every 10 minutes (`employer-interview-reminders`): the reminder two hours before an accepted interview, and "How
 * did it go?" once it ended. Each is claimed before it is sent, so it goes out once even when two workers run.
 * Members whose Telegram setting for the company is off still see them in the app's inbox.
 */
export async function sendEmployerInterviewReminders(now = new Date()): Promise<{ reminders: number; outcomes: number }> {
  const live = and(
    eq(interviewInvites.status, "accepted"),
    sql`exists (select 1 from submissions s join companies c on c.id = s.company_id where s.id = ${interviewInvites.submissionId} and s.snapshot is not null and s.stage not in ('withdrawn', 'rejected', 'closed') and c.suspended_at is null)`,
  );
  const soon = await claim(
    "soon",
    and(live, gte(interviewInvites.startsAt, now), lt(interviewInvites.startsAt, new Date(now.getTime() + REMINDER_LEAD_MS))),
  );
  const ended = await claim(
    "outcome",
    and(
      live,
      isNull(interviewInvites.outcome),
      sql`${interviewInvites.startsAt} + make_interval(mins => ${interviewInvites.durationMinutes}) <= ${now.toISOString()}::timestamptz`,
      gte(interviewInvites.startsAt, new Date(now.getTime() - OUTCOME_WINDOW_MS)),
    ),
  );
  const refs = await refsFor([...soon, ...ended].map((i) => i.submissionId));
  for (const invite of soon) {
    const ref = refs.get(invite.submissionId);
    if (!ref) continue;
    for (const userId of await recipients(ref, invite.createdBy, invite.interviewerIds)) {
      await notify(userId, {
        kind: "employer_interview_reminder",
        companyId: ref.companyId,
        submissionId: invite.submissionId,
        inviteId: invite.id,
        startsAt: invite.startsAt.toISOString(),
        format: invite.format,
        location: invite.location,
        meetingUrl: invite.meetingUrl,
        title: ref.title,
      });
    }
  }
  for (const invite of ended) {
    const ref = refs.get(invite.submissionId);
    if (!ref) continue;
    // "How did it go?" asks for a decision, so it goes to those who decide, not to interviewers.
    for (const userId of await recipients(ref, invite.createdBy)) {
      await notify(userId, {
        kind: "employer_interview_outcome",
        companyId: ref.companyId,
        submissionId: invite.submissionId,
        inviteId: invite.id,
        startsAt: invite.startsAt.toISOString(),
        title: ref.title,
      });
    }
  }
  return { reminders: soon.length, outcomes: ended.length };
}

async function refsFor(submissionIds: string[]) {
  if (!submissionIds.length) return new Map<string, { companyId: string; postingId: string | null; title: string }>();
  const rows = await db
    .select({ id: submissions.id, companyId: submissions.companyId, postingId: submissions.postingId, title: vacancies.title })
    .from(submissions)
    .innerJoin(vacancies, eq(vacancies.id, submissions.vacancyId))
    .innerJoin(companies, eq(companies.id, submissions.companyId))
    .where(and(inArray(submissions.id, [...new Set(submissionIds)]), isNull(companies.suspendedAt)));
  return new Map(rows.map((r) => [r.id, { companyId: r.companyId, postingId: r.postingId, title: r.title }]));
}

/** The name as written in the CV, for the Telegram text at the moment it is sent; null once the CV is gone. */
export async function applicantName(submissionId: string): Promise<string | null> {
  const [row] = await db
    .select({ name: sql<string | null>`${submissions.snapshot}->>'fullName'` })
    .from(submissions)
    .where(and(eq(submissions.id, submissionId), isNotNull(submissions.snapshot), notInArray(submissions.stage, ["withdrawn"])))
    .limit(1);
  return row?.name?.trim() || null;
}
