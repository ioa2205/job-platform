/**
 * "What needs you now" for the Overview (HIRING_PLAN.md H8 step 1), built on the morning brief's `needsYou`.
 *
 * - **The line.** One sentence from the assistant: the first of these that applies (`LINE_RULES`): people who show
 *   all must-haves and are waiting, interviews today, offers answered, new applicants, vacancies closing soon,
 *   drafts, interviews without feedback, else "all clear".
 * - **The cards.** The cards of the rules that apply, in the line's order, then the other cards with something in
 *   them (`cardOrder`). So the first card is always the line's card: the most useful thing to do now.
 * - **Team activity** (owners and recruiters, from 2 members): what each member did in 7 days, counted from events.
 *
 * Names come from what applicants sent (the snapshot), like the applicant list; nothing here calls a model.
 */
import { and, asc, desc, eq, gt, gte, inArray, isNotNull, lt, lte, sql } from "drizzle-orm";
import { db } from "../../db/client.js";
import {
  applicantReviews,
  companyMembers,
  events,
  interviewFeedback,
  interviewInvites,
  offers,
  postings,
  submissions,
  users,
  vacancies,
  type CompanyRole,
  type CompanyVerification,
} from "../../db/schema.js";
import { startOfLocalDay } from "../assistant/service.js";
import { DECIDING_ROLES } from "./access.js";
import { postingCounts } from "./activity.js";
import { CLOSING_SOON_DAYS, needsYou } from "./brief.js";
import { nextInterview, withLiveInvite } from "./invites.js";
import { rollingWeeks, type Totals } from "./reports.js";
import { bandRank, joinPosting, joinReview, rowColumns, rowOut } from "./submission-routes.js";
import { WAITING_AFTER_DAYS } from "./submission-notices.js";

const DAY = 86_400_000;
/** Drafts nobody touched for this long are "unfinished". */
export const DRAFT_IDLE_DAYS = 2;
/** Interviews that ended within this many days and have no feedback are listed. */
export const FEEDBACK_WINDOW_DAYS = 14;
/** An offer answered within this many days, still at the offer stage, needs the team. */
export const OFFER_ANSWERED_DAYS = 14;
/** How many rows each card lists. */
export const CARD_ROWS = 5;
export const TEAM_DAYS = 7;

export const LINE_CODES = [
  "best_waiting",
  "interviews_today",
  "offers_answered",
  "new_applicants",
  "closing_soon",
  "drafts",
  "feedback",
  "all_clear",
] as const;
export type LineCode = (typeof LINE_CODES)[number];

export const CARD_KINDS = ["review_new", "waiting", "interviews", "feedback", "offers", "closing", "drafts"] as const;
export type CardKind = (typeof CARD_KINDS)[number];

/** The counts the line and the card order are decided from. */
export type Signals = {
  /** Waiting (new or only viewed) applicants whose CV shows every must-have. */
  best: number;
  newApplicants: number;
  waiting: number;
  interviewsToday: number;
  interviewsTomorrow: number;
  feedback: number;
  offersAnswered: number;
  offersWaiting: number;
  closing: number;
  drafts: number;
};

/** The line's rules, in order (HIRING_PLAN.md H8 step 1), each with the cards that act on it. */
const LINE_RULES: ReadonlyArray<{ code: Exclude<LineCode, "all_clear">; count: (s: Signals) => number; cards: CardKind[] }> = [
  { code: "best_waiting", count: (s) => s.best, cards: ["review_new", "waiting"] },
  { code: "interviews_today", count: (s) => s.interviewsToday, cards: ["interviews"] },
  { code: "offers_answered", count: (s) => s.offersAnswered, cards: ["offers"] },
  { code: "new_applicants", count: (s) => s.newApplicants, cards: ["review_new", "waiting"] },
  { code: "closing_soon", count: (s) => s.closing, cards: ["closing"] },
  { code: "drafts", count: (s) => s.drafts, cards: ["drafts"] },
  { code: "feedback", count: (s) => s.feedback, cards: ["feedback"] },
];

const hasCard: Record<CardKind, (s: Signals) => boolean> = {
  review_new: (s) => s.newApplicants > 0,
  waiting: (s) => s.waiting > 0,
  interviews: (s) => s.interviewsToday + s.interviewsTomorrow > 0,
  feedback: (s) => s.feedback > 0,
  offers: (s) => s.offersAnswered + s.offersWaiting > 0,
  closing: (s) => s.closing > 0,
  drafts: (s) => s.drafts > 0,
};

export function todayLine(s: Signals): { code: LineCode; count: number } {
  for (const rule of LINE_RULES) {
    const count = rule.count(s);
    if (count > 0) return { code: rule.code, count };
  }
  return { code: "all_clear", count: 0 };
}

/** The cards with something in them: those of the rules that apply first, in the line's order, then the rest. */
export function cardOrder(s: Signals): CardKind[] {
  const out: CardKind[] = [];
  const add = (kind: CardKind) => {
    if (hasCard[kind](s) && !out.includes(kind)) out.push(kind);
  };
  for (const rule of LINE_RULES) if (rule.count(s) > 0) rule.cards.forEach(add);
  CARD_KINDS.forEach(add);
  return out;
}

const name = sql<string | null>`${submissions.snapshot}->>'fullName'`;
const title = sql<string>`${vacancies.title}`;
const unanswered = (companyId: string) => and(eq(submissions.companyId, companyId), inArray(submissions.stage, ["new", "viewed"]));

/** Members' actions over 7 days (shortlisted, rejected, invited, offered), from events, for the company's current members. */
export async function teamActivity(companyId: string, now = new Date()) {
  const since = new Date(now.getTime() - TEAM_DAYS * DAY);
  const to = sql`${events.data}->>'to'`;
  const counted = await db
    .select({
      userId: sql<string>`${events.userId}`,
      shortlisted: sql<number>`count(*) filter (where ${events.type} = 'submission.stage_changed' and ${to} = 'shortlisted')::int`,
      rejected: sql<number>`count(*) filter (where ${events.type} = 'submission.stage_changed' and ${to} = 'rejected')::int`,
      invited: sql<number>`count(*) filter (where ${events.type} in ('submission.invite_created', 'submission.interview_scheduled'))::int`,
      offered: sql<number>`count(*) filter (where ${events.type} = 'submission.offer_sent')::int`,
    })
    .from(events)
    .where(
      and(
        eq(events.actor, "employer"),
        inArray(events.type, [
          "submission.stage_changed",
          "submission.invite_created",
          "submission.interview_scheduled",
          "submission.offer_sent",
        ]),
        gte(events.createdAt, since),
        sql`${events.data}->>'companyId' = ${companyId}`,
        isNotNull(events.userId),
      ),
    )
    .groupBy(events.userId);
  const members = await db
    .select({
      userId: companyMembers.userId,
      role: companyMembers.role,
      name: sql<string | null>`coalesce(${users.displayName}, ${users.telegramUsername})`,
    })
    .from(companyMembers)
    .innerJoin(users, eq(users.id, companyMembers.userId))
    .where(eq(companyMembers.companyId, companyId))
    .orderBy(asc(companyMembers.createdAt));
  return members
    .map((m) => {
      const c = counted.find((r) => r.userId === m.userId);
      return {
        userId: m.userId,
        name: m.name,
        role: m.role,
        shortlisted: c?.shortlisted ?? 0,
        rejected: c?.rejected ?? 0,
        invited: c?.invited ?? 0,
        offered: c?.offered ?? 0,
      };
    })
    .sort((a, b) => b.shortlisted + b.rejected + b.invited + b.offered - (a.shortlisted + a.rejected + a.invited + a.offered));
}

export type Today = Awaited<ReturnType<typeof today>>;

/** Everything the Overview shows for one member of one company. */
export async function today(
  company: { id: string; verification: CompanyVerification; verificationRequest: unknown },
  member: { userId: string; role: CompanyRole },
  now = new Date(),
) {
  const companyId = company.id;
  const dayStart = startOfLocalDay(now);
  const tomorrowStart = startOfLocalDay(new Date(dayStart.getTime() + DAY + 12 * 3_600_000));
  const dayAfter = startOfLocalDay(new Date(tomorrowStart.getTime() + DAY + 12 * 3_600_000));
  const waitedSince = new Date(now.getTime() - WAITING_AFTER_DAYS * DAY);
  const waited = sql`(${submissions.deliveredAt} <= ${waitedSince.toISOString()}::timestamptz)`;
  const ended = sql`${interviewInvites.startsAt} + make_interval(mins => ${interviewInvites.durationMinutes})`;
  const nowSql = sql`${now.toISOString()}::timestamptz`;

  const [needs, [best], stack, [oldest], interviews, feedbackRows, answeredOffers, [sentOffers], closing, drafts, [published], week] =
    await Promise.all([
      needsYou(companyId, member.userId, now),
      db
        .select({ n: sql<number>`count(*)::int` })
        .from(submissions)
        .innerJoin(applicantReviews, joinReview)
        .where(and(unanswered(companyId), isNotNull(submissions.snapshot), eq(applicantReviews.band, "all"))),
      // The first five in the H3 Overview order: waiting more than 3 days first (oldest first), then by the must-haves
      // their CV shows, then oldest first.
      db
        .select(rowColumns)
        .from(submissions)
        .innerJoin(vacancies, eq(vacancies.id, submissions.vacancyId))
        .leftJoin(applicantReviews, joinReview)
        .leftJoin(postings, joinPosting)
        .where(unanswered(companyId))
        .orderBy(
          sql`${waited} desc`,
          sql`case when ${waited} then 0 else ${bandRank} end`,
          asc(submissions.deliveredAt),
          asc(submissions.id),
        )
        .limit(CARD_ROWS),
      db
        .select({ submissionId: submissions.id, fullName: name, title, deliveredAt: submissions.deliveredAt, source: submissions.source })
        .from(submissions)
        .innerJoin(vacancies, eq(vacancies.id, submissions.vacancyId))
        .where(and(unanswered(companyId), sql`${waited}`))
        .orderBy(asc(submissions.deliveredAt), asc(submissions.id))
        .limit(1),
      db
        .select({
          inviteId: interviewInvites.id,
          submissionId: submissions.id,
          fullName: name,
          title,
          startsAt: interviewInvites.startsAt,
          durationMinutes: interviewInvites.durationMinutes,
          format: interviewInvites.format,
          location: interviewInvites.location,
          meetingUrl: interviewInvites.meetingUrl,
        })
        .from(interviewInvites)
        .innerJoin(submissions, eq(submissions.id, interviewInvites.submissionId))
        .innerJoin(vacancies, eq(vacancies.id, submissions.vacancyId))
        .where(
          and(
            eq(submissions.companyId, companyId),
            eq(interviewInvites.status, "accepted"),
            gte(interviewInvites.startsAt, dayStart),
            lt(interviewInvites.startsAt, dayAfter),
            // One that has ended belongs to the feedback card, not to "today's interviews".
            sql`${ended} > ${nowSql}`,
          ),
        )
        .orderBy(asc(interviewInvites.startsAt), asc(interviewInvites.id)),
      // Agreed interviews that ended in the last 14 days with no feedback from anyone (not "didn't come"), while the CV is
      // still there to write it about.
      db
        .select({ inviteId: interviewInvites.id, submissionId: submissions.id, fullName: name, title, startsAt: interviewInvites.startsAt })
        .from(interviewInvites)
        .innerJoin(submissions, eq(submissions.id, interviewInvites.submissionId))
        .innerJoin(vacancies, eq(vacancies.id, submissions.vacancyId))
        .where(
          and(
            eq(submissions.companyId, companyId),
            eq(interviewInvites.status, "accepted"),
            isNotNull(submissions.snapshot),
            sql`${ended} <= ${nowSql}`,
            gte(interviewInvites.startsAt, new Date(now.getTime() - FEEDBACK_WINDOW_DAYS * DAY)),
            sql`coalesce(${interviewInvites.outcome}, '') <> 'no_show'`,
            sql`not exists (select 1 from ${interviewFeedback} f where f.invite_id = ${interviewInvites.id})`,
          ),
        )
        .orderBy(desc(interviewInvites.startsAt), asc(interviewInvites.id)),
      // Accepted or "let's talk" in the last 14 days and still at the offer stage: the team has to mark hired or call.
      db
        .select({
          offerId: offers.id,
          submissionId: submissions.id,
          fullName: name,
          title,
          status: offers.status,
          respondedAt: offers.respondedAt,
        })
        .from(offers)
        .innerJoin(submissions, eq(submissions.id, offers.submissionId))
        .innerJoin(vacancies, eq(vacancies.id, submissions.vacancyId))
        .where(
          and(
            eq(offers.companyId, companyId),
            eq(submissions.companyId, companyId),
            inArray(offers.status, ["accepted", "discuss"]),
            eq(submissions.stage, "offer"),
            gte(offers.respondedAt, new Date(now.getTime() - OFFER_ANSWERED_DAYS * DAY)),
          ),
        )
        .orderBy(desc(offers.respondedAt)),
      db
        .select({ n: sql<number>`count(*)::int` })
        .from(offers)
        .where(and(eq(offers.companyId, companyId), eq(offers.status, "sent"))),
      db
        .select({
          postingId: postings.id,
          title: sql<string | null>`${postings.content}->>'title'`,
          expiresAt: postings.expiresAt,
          waiting: sql<number>`(select count(*) from ${submissions} s where s.posting_id = ${postings.id} and s.stage in ('new', 'viewed'))::int`,
        })
        .from(postings)
        .where(
          and(
            eq(postings.companyId, companyId),
            eq(postings.status, "published"),
            gt(postings.expiresAt, now),
            lte(postings.expiresAt, new Date(now.getTime() + CLOSING_SOON_DAYS * DAY)),
          ),
        )
        .orderBy(asc(postings.expiresAt)),
      db
        .select({ postingId: postings.id, title: sql<string | null>`${postings.content}->>'title'`, updatedAt: postings.updatedAt })
        .from(postings)
        .where(
          and(
            eq(postings.companyId, companyId),
            eq(postings.status, "draft"),
            lte(postings.updatedAt, new Date(now.getTime() - DRAFT_IDLE_DAYS * DAY)),
          ),
        )
        .orderBy(desc(postings.updatedAt)),
      db
        .select({ n: sql<number>`count(*)::int` })
        .from(postings)
        .where(and(eq(postings.companyId, companyId), isNotNull(postings.publishedAt))),
      rollingWeeks(companyId, now),
    ]);

  const live = await db.query.postings.findMany({
    where: and(eq(postings.companyId, companyId), eq(postings.status, "published")),
    columns: { id: true, vacancyId: true, status: true, expiresAt: true, content: true },
  });
  const counts = await postingCounts(companyId, live, now);
  const vacancies_ = live
    .map((p) => {
      const c = counts.get(p.id)!;
      return {
        postingId: p.id,
        title: p.content.title ?? null,
        applicants: c.applicants,
        new: c.new,
        waiting: c.waiting,
        daysLeft: c.daysLeft,
      };
    })
    .sort((a, b) => b.waiting - a.waiting || b.new - a.new || (a.title ?? "").localeCompare(b.title ?? ""));

  const todays = interviews.filter((i) => i.startsAt < tomorrowStart);
  const signals: Signals = {
    best: best?.n ?? 0,
    newApplicants: needs.newApplicants,
    waiting: needs.waiting,
    interviewsToday: todays.length,
    interviewsTomorrow: interviews.length - todays.length,
    feedback: feedbackRows.length,
    offersAnswered: answeredOffers.length,
    offersWaiting: sentOffers?.n ?? 0,
    closing: closing.length,
    drafts: drafts.length,
  };
  const [invited, next] = await Promise.all([withLiveInvite(stack.map((r) => r.submission.id)), nextInterview(companyId, now)]);
  const iso = (d: Date | null) => (d ? d.toISOString() : null);
  const deciding = DECIDING_ROLES.includes(member.role);
  const [members] = deciding
    ? await db
        .select({ n: sql<number>`count(*)::int` })
        .from(companyMembers)
        .where(eq(companyMembers.companyId, companyId))
    : [];
  const memberCount = members?.n ?? 0;

  return {
    line: todayLine(signals),
    cards: cardOrder(signals),
    newApplicants: {
      count: needs.newApplicants,
      best: signals.best,
      first: stack.map((r) => rowOut(r, invited)),
      reviewPostingId: needs.reviewPostingId,
    },
    waiting: {
      count: needs.waiting,
      oldest: oldest
        ? {
            submissionId: oldest.submissionId,
            fullName: oldest.fullName,
            title: oldest.title,
            source: oldest.source,
            days: Math.floor((now.getTime() - oldest.deliveredAt.getTime()) / DAY),
          }
        : null,
    },
    interviews: interviews.map((i) => ({
      ...i,
      startsAt: i.startsAt.toISOString(),
      day: i.startsAt < tomorrowStart ? ("today" as const) : ("tomorrow" as const),
    })),
    // The next agreed interview on any day, for the horizon band.
    nextInterview: next,
    feedback: {
      count: feedbackRows.length,
      items: feedbackRows.slice(0, CARD_ROWS).map((f) => ({ ...f, startsAt: f.startsAt.toISOString() })),
    },
    offers: {
      waiting: signals.offersWaiting,
      answered: answeredOffers.slice(0, CARD_ROWS).map((o) => ({
        ...o,
        status: o.status as "accepted" | "discuss",
        respondedAt: iso(o.respondedAt),
      })),
      answeredCount: answeredOffers.length,
    },
    closingSoon: closing.map((c) => ({ ...c, expiresAt: iso(c.expiresAt)! })),
    drafts: { count: drafts.length, items: drafts.slice(0, CARD_ROWS).map((d) => ({ ...d, updatedAt: d.updatedAt.toISOString() })) },
    setup: {
      verification: company.verification,
      verificationAsked: !!company.verificationRequest,
      // A company that never published a vacancy still has setup steps; they come first on the Overview.
      firstVacancy: (published?.n ?? 0) === 0,
    },
    vacancies: vacancies_,
    week: week as { current: Totals; previous: Totals },
    // Owners and recruiters see who did what, once there is a team (principle: team features from 2 members).
    team: deciding && memberCount >= 2 ? await teamActivity(companyId, now) : null,
  };
}
