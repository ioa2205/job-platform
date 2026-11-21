/**
 * Interview invitations (EMPLOYER_ADMIN_PLAN.md M6): an employer proposes a time to one applicant; the candidate
 * accepts in one tap and gets an ordinary interview, so the calendar file, brief and reminders work exactly as for
 * one they typed in themselves.
 *
 * Privacy boundary (section 4.4): the employer side reads only `interview_invites`, its own `submissions` and
 * vacancies. The candidate's `interviews` row is written here in two named places only: created on acceptance and
 * set to cancelled when the employer cancels an accepted invitation. The employer never reads it.
 */
import { and, asc, desc, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { db } from "../../db/client.js";
import {
  applications,
  companies,
  interviewInvites,
  interviews,
  submissions,
  vacancies,
  type InviteDeclineReason,
  type InviteSlot,
  type InviteStatus,
} from "../../db/schema.js";
import { ApiError } from "../../http/errors.js";
import { recordEvent } from "../events/service.js";
import { notify } from "../notifications/service.js";
import { postingAudience } from "./team.js";
import { changeStage, FINAL_STAGES, syncCandidateStatus, type Submission } from "./submissions.js";

export type Invite = typeof interviewInvites.$inferSelect;
export type InviteFormat = Invite["format"];

const HOUR = 3_600_000;
const DAY = 86_400_000;
/** An invitation needs at least an hour's notice and is at most 60 days ahead. */
export const INVITE_MIN_LEAD_MS = HOUR;
export const INVITE_MAX_LEAD_DAYS = 60;
/** Stages an accepted invitation moves forward to `interview`; later stages (offer) are left as they are. */
const BEFORE_INTERVIEW = new Set<Submission["stage"]>(["new", "viewed", "shortlisted", "contacted"]);
/** Invitations the candidate still has to act on, or has said yes to. */
const LIVE: InviteStatus[] = ["proposed", "accepted"];

/** HIRING_PLAN.md H7: up to three times, at least 30 minutes apart. */
export const SLOTS_MAX = 3;
export const SLOT_GAP_MS = 30 * 60_000;

export type SlotInput = { startsAt: Date; durationMinutes: number };

export type InviteInput = {
  /** One to three times (H7). Older callers give one time as `startsAt` and `durationMinutes`. */
  slots?: SlotInput[];
  startsAt?: Date;
  durationMinutes?: number;
  format: InviteFormat;
  location?: string | null;
  meetingUrl?: string | null;
  note?: string | null;
  /** H12: the members who interview (checked by the caller to be current members). */
  interviewerIds?: string[];
};

const inviteNotFound = () => new ApiError(404, "not_found", "Invitation not found");
const notOpen = () => new ApiError(409, "invite_not_open", "This invitation is no longer open");

const clean = (v: string | null | undefined) => (v?.trim() ? v.trim() : null);

function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } };
  return e?.code === "23505" || e?.cause?.code === "23505";
}

/** The times an invitation offers, earliest first. Rows from before H7 have their one time only. */
export function slotsOf(invite: Pick<Invite, "slots" | "startsAt" | "durationMinutes">): InviteSlot[] {
  return invite.slots.length ? invite.slots : [{ startsAt: invite.startsAt.toISOString(), durationMinutes: invite.durationMinutes }];
}

/** When the last offered time starts: a proposed invitation can be answered until then. */
export function lastSlotStart(invite: Pick<Invite, "slots" | "startsAt" | "durationMinutes">): Date {
  return new Date(Math.max(...slotsOf(invite).map((s) => Date.parse(s.startsAt))));
}

/** The SQL twin of `lastSlotStart`. */
export const lastSlotSql = sql`coalesce((select max((s->>'startsAt')::timestamptz) from jsonb_array_elements(${interviewInvites.slots}) s), ${interviewInvites.startsAt})`;

/**
 * Checks and orders the times: 1–3, each from one hour (a scheduled interview: from now) to 60 days ahead, at least
 * 30 minutes apart. Throws 400 with a code the client translates.
 */
export function checkSlots(input: InviteInput, now: Date, minLeadMs = INVITE_MIN_LEAD_MS): SlotInput[] {
  const given = input.slots ?? (input.startsAt ? [{ startsAt: input.startsAt, durationMinutes: input.durationMinutes ?? 60 }] : []);
  if (given.length < 1 || given.length > SLOTS_MAX) throw new ApiError(400, "invalid_slots", "Offer one to three times");
  const slots = [...given].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  for (const slot of slots) {
    const lead = slot.startsAt.getTime() - now.getTime();
    if (!Number.isFinite(lead) || lead < minLeadMs || lead > INVITE_MAX_LEAD_DAYS * DAY) {
      throw new ApiError(400, "invite_time_out_of_range", "Choose a time from one hour to 60 days ahead");
    }
  }
  for (let i = 1; i < slots.length; i++) {
    if (slots[i]!.startsAt.getTime() - slots[i - 1]!.startsAt.getTime() < SLOT_GAP_MS) {
      throw new ApiError(400, "slots_too_close", "Times must be at least 30 minutes apart");
    }
  }
  return slots;
}

const slotsJson = (slots: SlotInput[]): InviteSlot[] =>
  slots.map((s) => ({ startsAt: s.startsAt.toISOString(), durationMinutes: s.durationMinutes }));

async function vacancyRef(vacancyId: string) {
  const v = await db.query.vacancies.findFirst({ where: eq(vacancies.id, vacancyId), columns: { title: true, company: true } });
  return { vacancyId, title: v?.title ?? "", company: v?.company ?? null };
}

// ── Employer ────────────────────────────────────────────────────────────────

/** Every invitation to one applicant, newest first. */
export async function invitesFor(submissionId: string): Promise<Invite[]> {
  return db
    .select()
    .from(interviewInvites)
    .where(eq(interviewInvites.submissionId, submissionId))
    .orderBy(desc(interviewInvites.createdAt), desc(interviewInvites.id))
    .limit(50);
}

/** Which of these applicants have an invitation waiting for an answer or accepted (the inbox's "hasInvite"). */
export async function withLiveInvite(submissionIds: string[]): Promise<Set<string>> {
  if (!submissionIds.length) return new Set();
  const rows = await db
    .selectDistinct({ id: interviewInvites.submissionId })
    .from(interviewInvites)
    .where(and(inArray(interviewInvites.submissionId, submissionIds), inArray(interviewInvites.status, LIVE)));
  return new Set(rows.map((r) => r.id));
}

/**
 * Invites a platform applicant, who answers it, or schedules an interview with someone the employer added
 * (HIRING_PLAN.md H7: one time, accepted at once, nobody outside the team hears about it).
 */
export async function createInvite(submission: Submission, input: InviteInput, memberId: string, now = new Date()): Promise<Invite> {
  if (FINAL_STAGES.includes(submission.stage) || !submission.snapshot) {
    throw new ApiError(409, "invalid_transition", "This applicant's outcome is final");
  }
  if (submission.source !== "platform" || !submission.candidateUserId || !submission.applicationId) {
    return scheduleInterview(submission, input, memberId, now);
  }
  const slots = checkSlots(input, now);
  const open = await db.query.interviewInvites.findFirst({
    where: and(eq(interviewInvites.submissionId, submission.id), eq(interviewInvites.status, "proposed")),
    columns: { id: true },
  });
  if (open) throw new ApiError(409, "invite_exists", "This applicant already has an invitation waiting for an answer");
  const invite = await db
    .insert(interviewInvites)
    .values({
      submissionId: submission.id,
      createdBy: memberId,
      kind: "invite",
      startsAt: slots[0]!.startsAt,
      durationMinutes: slots[0]!.durationMinutes,
      slots: slotsJson(slots),
      format: input.format,
      location: clean(input.location),
      meetingUrl: clean(input.meetingUrl),
      note: clean(input.note),
      interviewerIds: input.interviewerIds ?? [],
    })
    .returning()
    .then((rows) => rows[0]!)
    .catch((err: unknown) => {
      if (isUniqueViolation(err))
        throw new ApiError(409, "invite_exists", "This applicant already has an invitation waiting for an answer");
      throw err;
    });
  // An invitation is the candidate's first answer when nothing came before it (D19).
  await db
    .update(submissions)
    .set({ answeredAt: now })
    .where(and(eq(submissions.id, submission.id), isNull(submissions.answeredAt)));
  await recordEvent({
    userId: memberId,
    actor: "employer",
    type: "submission.invite_created",
    entityType: "submission",
    entityId: submission.id,
    data: { companyId: submission.companyId, inviteId: invite.id },
  });
  await notify(submission.candidateUserId, {
    kind: "interview_invite",
    applicationId: submission.applicationId,
    inviteId: invite.id,
    startsAt: invite.startsAt.toISOString(),
    slots: invite.slots.map((s) => s.startsAt),
    format: invite.format,
    ...(await vacancyRef(submission.vacancyId)),
  });
  return invite;
}

/** H7: an interview with an added applicant, arranged outside the platform. One time; moves them to Interview. */
async function scheduleInterview(submission: Submission, input: InviteInput, memberId: string, now: Date): Promise<Invite> {
  const slots = checkSlots(input, now, 0);
  if (slots.length !== 1) throw new ApiError(400, "one_time_only", "Choose the one time you agreed with them");
  const [invite] = await db
    .insert(interviewInvites)
    .values({
      submissionId: submission.id,
      createdBy: memberId,
      kind: "scheduled",
      status: "accepted",
      startsAt: slots[0]!.startsAt,
      durationMinutes: slots[0]!.durationMinutes,
      slots: slotsJson(slots),
      chosenSlot: 0,
      respondedAt: now,
      format: input.format,
      location: clean(input.location),
      meetingUrl: clean(input.meetingUrl),
      note: clean(input.note),
      interviewerIds: input.interviewerIds ?? [],
    })
    .returning();
  await recordEvent({
    userId: memberId,
    actor: "employer",
    type: "submission.interview_scheduled",
    entityType: "submission",
    entityId: submission.id,
    data: { companyId: submission.companyId, inviteId: invite!.id },
  });
  if (BEFORE_INTERVIEW.has(submission.stage)) {
    // Someone may have moved them meanwhile; the interview is booked either way.
    await changeStage(submission, "interview", undefined, memberId, now).catch((err: unknown) => {
      if (!(err instanceof ApiError)) throw err;
    });
  }
  return invite!;
}

/**
 * Cancels a proposed or accepted invitation. An accepted one also cancels the candidate's interview. The candidate
 * is told either way: they may have seen the invitation in Telegram.
 */
export async function cancelInvite(submission: Submission, inviteId: string, memberId: string, now = new Date()): Promise<Invite> {
  const current = await db.query.interviewInvites.findFirst({
    where: and(eq(interviewInvites.id, inviteId), eq(interviewInvites.submissionId, submission.id)),
  });
  if (!current) throw inviteNotFound();
  if (!LIVE.includes(current.status)) throw notOpen();
  const updated = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(interviewInvites)
      .set({ status: "cancelled", updatedAt: now })
      .where(and(eq(interviewInvites.id, current.id), eq(interviewInvites.status, current.status)))
      .returning();
    if (!row) return null;
    if (current.status === "accepted" && current.interviewId) {
      await tx.update(interviews).set({ status: "cancelled", updatedAt: now }).where(eq(interviews.id, current.interviewId));
    }
    return row;
  });
  if (!updated) throw notOpen();
  await recordEvent({
    userId: memberId,
    actor: "employer",
    type: "submission.invite_cancelled",
    entityType: "submission",
    entityId: submission.id,
    data: { companyId: submission.companyId, inviteId: current.id, accepted: current.status === "accepted" },
  });
  // A scheduled interview (H7, an added applicant) was arranged outside the platform: nobody here to tell.
  if (current.kind === "scheduled" || !submission.candidateUserId || !submission.applicationId) return updated;
  await notify(submission.candidateUserId, {
    kind: "interview_invite_cancelled",
    applicationId: submission.applicationId,
    inviteId: current.id,
    startsAt: current.startsAt.toISOString(),
    accepted: current.status === "accepted",
    ...(await vacancyRef(submission.vacancyId)),
  });
  return updated;
}

/** Daily job: proposed invitations whose last offered time has passed become `expired`. Idempotent. */
export async function expireInvites(now = new Date()): Promise<number> {
  const rows = await db
    .update(interviewInvites)
    .set({ status: "expired", updatedAt: now })
    .where(and(eq(interviewInvites.status, "proposed"), sql`${lastSlotSql} <= ${now.toISOString()}::timestamptz`))
    .returning({ id: interviewInvites.id });
  return rows.length;
}

/** The company's next accepted interview that has not ended, for the overview's horizon band. */
export async function nextInterview(companyId: string, now = new Date()) {
  const [row] = await db
    .select({ submissionId: submissions.id, startsAt: interviewInvites.startsAt, snapshot: submissions.snapshot })
    .from(interviewInvites)
    .innerJoin(submissions, eq(submissions.id, interviewInvites.submissionId))
    .where(
      and(
        eq(submissions.companyId, companyId),
        eq(interviewInvites.status, "accepted"),
        gt(
          sql`${interviewInvites.startsAt} + make_interval(mins => ${interviewInvites.durationMinutes})`,
          sql`${now.toISOString()}::timestamptz`,
        ),
      ),
    )
    .orderBy(asc(interviewInvites.startsAt))
    .limit(1);
  return row ? { submissionId: row.submissionId, startsAt: row.startsAt.toISOString(), fullName: row.snapshot?.fullName ?? null } : null;
}

// ── Candidate ───────────────────────────────────────────────────────────────

export type CandidateInvite = Invite & { company: string; applicationId: string; vacancyId: string; title: string };

/** The candidate's invitations for their own applications (by application id, or all still proposed). */
export async function candidateInvites(userId: string, opts: { applicationId?: string; proposedOnly?: boolean }) {
  const rows = await db
    .select({
      invite: interviewInvites,
      company: companies.name,
      applicationId: submissions.applicationId,
      vacancyId: submissions.vacancyId,
      title: vacancies.title,
    })
    .from(interviewInvites)
    .innerJoin(submissions, eq(submissions.id, interviewInvites.submissionId))
    .innerJoin(applications, eq(applications.id, submissions.applicationId))
    .innerJoin(companies, eq(companies.id, submissions.companyId))
    .innerJoin(vacancies, eq(vacancies.id, submissions.vacancyId))
    .where(
      and(
        eq(applications.userId, userId),
        opts.applicationId ? eq(submissions.applicationId, opts.applicationId) : undefined,
        opts.proposedOnly ? eq(interviewInvites.status, "proposed") : undefined,
      ),
    )
    .orderBy(opts.proposedOnly ? asc(interviewInvites.startsAt) : desc(interviewInvites.createdAt), desc(interviewInvites.id))
    .limit(50);
  // The inner join on applications keeps platform rows only, so the application id is always there.
  return rows.map((r) => ({ ...r.invite, company: r.company, applicationId: r.applicationId!, vacancyId: r.vacancyId, title: r.title }));
}

/** The invitation the application detail shows: the newest one. */
export async function latestInvite(userId: string, applicationId: string): Promise<CandidateInvite | null> {
  const [first] = await candidateInvites(userId, { applicationId });
  return first ?? null;
}

type Locked = {
  invite: Invite;
  submission: Submission;
  company: typeof companies.$inferSelect;
  title: string;
  vacancyCompany: string | null;
};

/** Locks the invitation row, found only through the candidate's own application. */
async function lockForCandidate(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  userId: string,
  applicationId: string,
  inviteId: string,
) {
  const [row] = await tx
    .select({
      invite: interviewInvites,
      submission: submissions,
      company: companies,
      title: vacancies.title,
      vacancyCompany: vacancies.company,
    })
    .from(interviewInvites)
    .innerJoin(submissions, eq(submissions.id, interviewInvites.submissionId))
    .innerJoin(applications, eq(applications.id, submissions.applicationId))
    .innerJoin(vacancies, eq(vacancies.id, submissions.vacancyId))
    .innerJoin(companies, eq(companies.id, submissions.companyId))
    .where(and(eq(interviewInvites.id, inviteId), eq(submissions.applicationId, applicationId), eq(applications.userId, userId)))
    .for("update", { of: interviewInvites })
    .limit(1);
  if (!row) throw inviteNotFound();
  return row as Locked;
}

/** Whether a proposed invitation can still be answered; marks it expired when its time has passed. */
function answerable(row: Locked, now: Date): "ok" | "expired" | "closed" {
  if (row.invite.status !== "proposed" || FINAL_STAGES.includes(row.submission.stage) || row.company.suspendedAt) return "closed";
  return lastSlotStart(row.invite).getTime() <= now.getTime() ? "expired" : "ok";
}

async function markExpired(inviteId: string, now: Date) {
  await db
    .update(interviewInvites)
    .set({ status: "expired", updatedAt: now })
    .where(and(eq(interviewInvites.id, inviteId), eq(interviewInvites.status, "proposed")));
}

const expired = () => new ApiError(409, "invite_expired", "The time of this invitation has passed");
const slotRequired = () => new ApiError(400, "slot_required", "Choose one of the offered times");
const slotPassed = () => new ApiError(409, "slot_passed", "This time has passed. Choose another one.");

/**
 * Accepts one of the offered times (`slotIndex`, which may be left out when only one was offered): creates exactly
 * one interview (a repeated call returns the same one), moves the applicant to `interview`, applies the candidate's
 * status through `syncCandidateStatus`, and tells the company's members.
 */
export async function acceptInvite(userId: string, applicationId: string, inviteId: string, slotIndex?: number, now = new Date()) {
  const result = await db.transaction(async (tx) => {
    const row = await lockForCandidate(tx, userId, applicationId, inviteId);
    if (row.invite.status === "accepted") return { kind: "already" as const, invite: row.invite };
    const state = answerable(row, now);
    if (state === "expired") return { kind: "expired" as const };
    if (state === "closed") return { kind: "closed" as const };
    const slots = slotsOf(row.invite);
    if (slotIndex === undefined && slots.length > 1) return { kind: "slot_required" as const };
    const index = slotIndex ?? 0;
    const slot = slots[index];
    if (!slot) return { kind: "slot_required" as const };
    if (Date.parse(slot.startsAt) <= now.getTime()) return { kind: "slot_passed" as const };
    const startsAt = new Date(slot.startsAt);
    const [interview] = await tx
      .insert(interviews)
      .values({
        userId,
        applicationId,
        vacancyId: row.submission.vacancyId,
        title: row.title,
        company: row.vacancyCompany ?? row.company.name,
        startsAt,
        durationMinutes: slot.durationMinutes,
        format: row.invite.format,
        location: row.invite.location,
        meetingUrl: row.invite.meetingUrl,
        contactName: row.company.name,
        notes: row.invite.note,
      })
      .returning();
    const [invite] = await tx
      .update(interviewInvites)
      .set({
        status: "accepted",
        interviewId: interview!.id,
        startsAt,
        durationMinutes: slot.durationMinutes,
        chosenSlot: index,
        respondedAt: now,
        updatedAt: now,
      })
      .where(eq(interviewInvites.id, row.invite.id))
      .returning();
    let moved: Submission | null = null;
    if (BEFORE_INTERVIEW.has(row.submission.stage)) {
      [moved = null] = await tx
        .update(submissions)
        .set({
          stage: "interview",
          stageChangedAt: now,
          updatedAt: now,
          firstViewedAt: row.submission.firstViewedAt ?? now,
          firstActionAt: row.submission.firstActionAt ?? now,
          answeredAt: row.submission.answeredAt ?? now,
        })
        .where(and(eq(submissions.id, row.submission.id), eq(submissions.stage, row.submission.stage)))
        .returning();
    }
    return { kind: "accepted" as const, invite: invite!, interviewId: interview!.id, row, moved };
  });

  if (result.kind === "expired") {
    await markExpired(inviteId, now);
    throw expired();
  }
  if (result.kind === "closed") throw notOpen();
  if (result.kind === "slot_required") throw slotRequired();
  if (result.kind === "slot_passed") throw slotPassed();
  if (result.kind === "already") return result.invite;

  const { row, moved } = result;
  await recordEvent({ userId, actor: "candidate", type: "interview.created", entityType: "interview", entityId: result.interviewId });
  if (moved) {
    // In the employer's history the change has no member's name: the candidate made it by accepting.
    await recordEvent({
      userId: null,
      actor: "candidate",
      type: "submission.stage_changed",
      entityType: "submission",
      entityId: row.submission.id,
      data: { companyId: row.submission.companyId, from: row.submission.stage, to: "interview", via: "invite" },
    });
  }
  // The candidate's own status follows; they accepted it themselves, so they are not notified about it.
  await syncCandidateStatus(row.submission, "interview", null, { notify: false });
  await tellMembers({ ...row, invite: result.invite }, "accepted", null);
  return result.invite;
}

/** Declines with a reason; the applicant's stage does not change. */
export async function declineInvite(
  userId: string,
  applicationId: string,
  inviteId: string,
  reason: InviteDeclineReason,
  now = new Date(),
) {
  const result = await db.transaction(async (tx) => {
    const row = await lockForCandidate(tx, userId, applicationId, inviteId);
    if (row.invite.status === "declined") return { kind: "already" as const, invite: row.invite };
    const state = answerable(row, now);
    if (state === "expired") return { kind: "expired" as const };
    if (state === "closed") return { kind: "closed" as const };
    const [invite] = await tx
      .update(interviewInvites)
      .set({ status: "declined", declineReason: reason, respondedAt: now, updatedAt: now })
      .where(eq(interviewInvites.id, row.invite.id))
      .returning();
    return { kind: "declined" as const, invite: invite!, row };
  });
  if (result.kind === "expired") {
    await markExpired(inviteId, now);
    throw expired();
  }
  if (result.kind === "closed") throw notOpen();
  if (result.kind === "already") return result.invite;
  await recordEvent({
    userId,
    actor: "candidate",
    type: "application.invite_declined",
    entityType: "application",
    entityId: applicationId,
    data: { inviteId, reason },
  });
  await tellMembers(result.row, "declined", reason);
  return result.invite;
}

async function tellMembers(row: Locked, answer: "accepted" | "declined", reason: InviteDeclineReason | null) {
  // H12: the vacancy's owner and team. Interviewers hear about the interview itself (the reminder), not the answer.
  for (const memberId of await postingAudience(row.submission.companyId, row.submission.postingId)) {
    await notify(memberId, {
      kind: "employer_invite_answered",
      companyId: row.submission.companyId,
      submissionId: row.submission.id,
      inviteId: row.invite.id,
      answer,
      reason,
      startsAt: row.invite.startsAt.toISOString(),
      title: row.title,
    });
  }
}
