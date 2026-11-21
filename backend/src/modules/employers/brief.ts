/**
 * The morning brief (HIRING_PLAN.md H5 step 4) and "what needs you now" (`needsYou`), which the H8 Overview also uses.
 *
 * - **Who.** Members whose setting is `instant` or `brief`, of companies that are not suspended, at their chosen local
 *   hour (`config.TIMEZONE`) on their chosen days ("weekdays" is Monday to Friday).
 * - **How often.** At most one per member per local day: `last_brief_at` is claimed before anything is sent. A brief
 *   missed while the service slept still comes within 3 hours of its time, never later in the day.
 * - **Nothing to do, no brief.** The day is still claimed, so a brief never arrives late in the afternoon.
 * - Members who get the brief no longer get the daily "applicants waiting" reminder (`remindWaiting`).
 * - **What (H12).** Owners and recruiters only, counting the vacancies whose owner and team include them (every
 *   vacancy when its owner and team no longer decide), and applicants without a vacancy.
 *
 * The in-app notification holds counts only. The Telegram text adds the first three waiting people by name (D3), read
 * when it is sent, so no name is stored in the notification.
 */
import { and, asc, count, desc, eq, gt, gte, inArray, isNotNull, isNull, lt, lte, or, sql } from "drizzle-orm";
import { config } from "../../config.js";
import { db } from "../../db/client.js";
import { companies, companyMembers, interviewInvites, postings, submissions } from "../../db/schema.js";
import { logger } from "../../logger.js";
import { startOfLocalDay } from "../assistant/service.js";
import { notify } from "../notifications/service.js";
import { employerSideEnabledFor } from "./flag.js";
import { DECIDING_ROLES } from "./access.js";
import { WAITING_AFTER_DAYS } from "./submission-notices.js";
import { inAudience } from "./team.js";

const DAY = 86_400_000;
/** A brief whose hour was missed (the service slept) is still sent this many hours later, never after. */
export const BRIEF_CATCH_UP_HOURS = 3;
/** Vacancies that leave the feed within this many days are listed. */
export const CLOSING_SOON_DAYS = 3;

export type NeedsYou = {
  /** Applicants nobody has answered yet (new or only viewed). */
  newApplicants: number;
  /** Of those, how many have waited more than three days. */
  waiting: number;
  /** Accepted interviews that start today (local day). */
  interviewsToday: number;
  /** Applicants at the offer stage, waiting for the candidate's answer. */
  offersWaiting: number;
  /** Live vacancies that leave the feed within three days. */
  closingSoon: number;
  /** The vacancy with the most new applicants, for "Review new". */
  reviewPostingId: string | null;
};

export const isEmpty = (n: NeedsYou) => !n.newApplicants && !n.interviewsToday && !n.offersWaiting && !n.closingSoon;

/**
 * What needs the member now, for one company. With `ownVacancies` (the morning brief, H12) only the vacancies whose
 * owner and team include the member count (`inAudience`); the Overview shows the whole company to those who decide.
 */
export async function needsYou(
  companyId: string,
  memberId: string,
  now = new Date(),
  options: { ownVacancies?: boolean } = {},
): Promise<NeedsYou> {
  const mine = options.ownVacancies ? inAudience(submissions.postingId, memberId) : undefined;
  const minePostings = options.ownVacancies ? inAudience(postings.id, memberId) : undefined;
  const waitingSince = new Date(now.getTime() - WAITING_AFTER_DAYS * DAY);
  const dayStart = startOfLocalDay(now);
  const unanswered = and(eq(submissions.companyId, companyId), inArray(submissions.stage, ["new", "viewed"]), mine);
  const [[open], byPosting, [interviews], [offers], [closing]] = await Promise.all([
    db
      .select({
        all: count(),
        waiting: sql<number>`count(*) filter (where ${submissions.deliveredAt} <= ${waitingSince.toISOString()}::timestamptz)::int`,
      })
      .from(submissions)
      .where(unanswered),
    db
      .select({ postingId: submissions.postingId, n: count() })
      .from(submissions)
      .where(and(unanswered, isNotNull(submissions.postingId)))
      .groupBy(submissions.postingId)
      .orderBy(desc(count()), asc(submissions.postingId))
      .limit(1),
    db
      .select({ n: count() })
      .from(interviewInvites)
      .innerJoin(submissions, eq(submissions.id, interviewInvites.submissionId))
      .where(
        and(
          eq(submissions.companyId, companyId),
          mine,
          eq(interviewInvites.status, "accepted"),
          gte(interviewInvites.startsAt, dayStart),
          lt(interviewInvites.startsAt, new Date(dayStart.getTime() + DAY)),
        ),
      ),
    db
      .select({ n: count() })
      .from(submissions)
      .where(and(eq(submissions.companyId, companyId), eq(submissions.stage, "offer"), mine)),
    db
      .select({ n: count() })
      .from(postings)
      .where(
        and(
          eq(postings.companyId, companyId),
          minePostings,
          eq(postings.status, "published"),
          gt(postings.expiresAt, now),
          lte(postings.expiresAt, new Date(now.getTime() + CLOSING_SOON_DAYS * DAY)),
        ),
      ),
  ]);
  return {
    newApplicants: open?.all ?? 0,
    waiting: open?.waiting ?? 0,
    interviewsToday: interviews?.n ?? 0,
    offersWaiting: offers?.n ?? 0,
    closingSoon: closing?.n ?? 0,
    reviewPostingId: byPosting[0]?.postingId ?? null,
  };
}

/**
 * The first `limit` people waiting more than three days, oldest first, by the name in their CV (Telegram only). With
 * `memberId`, only on the member's own vacancies, like their brief's counts.
 */
export async function waitingNames(companyId: string, now = new Date(), limit = 3, memberId?: string): Promise<string[]> {
  const rows = await db
    .select({ name: sql<string | null>`${submissions.snapshot}->>'fullName'` })
    .from(submissions)
    .where(
      and(
        eq(submissions.companyId, companyId),
        memberId ? inAudience(submissions.postingId, memberId) : undefined,
        inArray(submissions.stage, ["new", "viewed"]),
        isNotNull(submissions.snapshot),
        lte(submissions.deliveredAt, new Date(now.getTime() - WAITING_AFTER_DAYS * DAY)),
      ),
    )
    .orderBy(asc(submissions.deliveredAt), asc(submissions.id))
    .limit(limit);
  return rows.map((r) => r.name?.trim()).filter((n): n is string => !!n);
}

/** The local hour (0–23) and weekday (1 Monday … 7 Sunday) in `timeZone`. */
export function localClock(now: Date, timeZone = config.TIMEZONE): { hour: number; weekday: number } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", hourCycle: "h23", weekday: "short" })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  const weekday = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(String(parts.weekday)) + 1;
  return { hour: Number(parts.hour), weekday };
}

/** Whether a member's brief is due at this hour: their day, at or up to 3 hours after their hour. */
export function briefDue(member: { briefTime: string; briefDays: string }, now: Date, timeZone = config.TIMEZONE): boolean {
  const { hour, weekday } = localClock(now, timeZone);
  if (member.briefDays === "weekdays" && weekday > 5) return false;
  const at = Number(member.briefTime.slice(0, 2));
  return hour >= at && hour < at + BRIEF_CATCH_UP_HOURS;
}

/** The hourly `employer-briefs` job. Returns how many briefs were sent. */
export async function sendBriefs(now = new Date()): Promise<number> {
  const dayStart = startOfLocalDay(now);
  const notToday = or(isNull(companyMembers.lastBriefAt), lt(companyMembers.lastBriefAt, dayStart));
  const members = await db
    .select({
      id: companyMembers.id,
      userId: companyMembers.userId,
      companyId: companyMembers.companyId,
      companyName: companies.name,
      briefTime: companyMembers.briefTime,
      briefDays: companyMembers.briefDays,
    })
    .from(companyMembers)
    .innerJoin(companies, eq(companies.id, companyMembers.companyId))
    // H12: owners and recruiters only; an interviewer can't act on what the brief lists.
    .where(
      and(
        inArray(companyMembers.notify, ["instant", "brief"]),
        inArray(companyMembers.role, [...DECIDING_ROLES]),
        isNull(companies.suspendedAt),
        notToday,
      ),
    );
  let sent = 0;
  for (const m of members) {
    if (!briefDue(m, now) || !(await employerSideEnabledFor(m.userId))) continue;
    try {
      const [claimed] = await db
        .update(companyMembers)
        .set({ lastBriefAt: now })
        .where(and(eq(companyMembers.id, m.id), notToday))
        .returning({ id: companyMembers.id });
      if (!claimed) continue;
      const needs = await needsYou(m.companyId, m.userId, now, { ownVacancies: true });
      if (isEmpty(needs)) continue;
      const { reviewPostingId, ...counts } = needs;
      await notify(m.userId, { kind: "employer_brief", companyId: m.companyId, companyName: m.companyName, reviewPostingId, ...counts });
      sent++;
    } catch (err) {
      logger.warn({ err: err instanceof Error ? err.message : err, companyId: m.companyId }, "Morning brief failed");
    }
  }
  return sent;
}
