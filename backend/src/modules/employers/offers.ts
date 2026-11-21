/**
 * Job offers (HIRING_PLAN.md H7 step 5). An employer sends one to a platform applicant: the pay, the start date, the
 * date to answer by and a note. It appears in the candidate's Offers (and fills the candidate's own offer fields when
 * they are empty); the candidate accepts, asks to talk, or declines, and the answer comes back to the employer.
 * Declining withdraws the application, so the CV leaves the company as at any withdrawal.
 *
 * At most one open offer (`sent` or `discuss`) per applicant. An offer is a record and stays with the row; its note
 * is cleared at the retention purge. People the employer added (H6) have no account here, so they get no offer: the
 * employer moves them to the Offer stage instead.
 */
import { and, desc, eq, inArray, lt } from "drizzle-orm";
import { db } from "../../db/client.js";
import {
  applications,
  companies,
  offers,
  submissions,
  vacancies,
  type ApplicationStatus,
  type Currency,
  type OfferDetails,
  type SalaryPeriod,
} from "../../db/schema.js";
import { ApiError } from "../../http/errors.js";
import { localDay } from "./activity.js";
import { recordEvent } from "../events/service.js";
import { notify } from "../notifications/service.js";
import { recipients } from "./interviews.js";
import { applicantRemoved, changeStage, FINAL_STAGES, withdrawSubmission, type Submission } from "./submissions.js";

export const OFFER_NOTE_MAX = 1000;
/** The answer-by date is 1 to this many days ahead (HIRING_PLAN.md H7). */
export const OFFER_ANSWER_MAX_DAYS = 14;
export const OPEN_OFFER: readonly Offer["status"][] = ["sent", "discuss"];
/** Candidate statuses an offer moves to Offer (not rejected, withdrawn or not yet sent). */
const OFFER_FROM: readonly ApplicationStatus[] = ["submitted", "viewed", "responded", "interview", "no_response"];

export type Offer = typeof offers.$inferSelect;
export type OfferInput = {
  amount: number;
  currency: Currency;
  period: SalaryPeriod;
  gross?: boolean | null;
  startDate?: string | null;
  answerBy: string;
  note?: string | null;
};
export type OfferAnswer = "accept" | "discuss" | "decline";

const DAY = 86_400_000;
const offerNotFound = () => new ApiError(404, "not_found", "Offer not found");

function addDays(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
}

/** What the candidate's own offer fields (H-candidate "Compare offers") are filled with. */
function detailsOf(offer: Offer): OfferDetails {
  return {
    salary: offer.amount,
    currency: offer.currency,
    period: offer.period,
    gross: offer.gross,
    startDate: offer.startDate,
    deadline: offer.answerBy,
    notes: null,
  };
}

const sameDetails = (a: OfferDetails | null, b: OfferDetails) =>
  !!a &&
  a.salary === b.salary &&
  a.currency === b.currency &&
  a.period === b.period &&
  a.gross === b.gross &&
  a.startDate === b.startDate &&
  a.deadline === b.deadline;

async function vacancyRef(vacancyId: string) {
  const vacancy = await db.query.vacancies.findFirst({ where: eq(vacancies.id, vacancyId), columns: { title: true, company: true } });
  return { vacancyId, title: vacancy?.title ?? "", company: vacancy?.company ?? null };
}

/** The applicant's offers, newest first. */
export async function offersOf(submissionId: string): Promise<Offer[]> {
  return db.query.offers.findMany({ where: eq(offers.submissionId, submissionId), orderBy: [desc(offers.createdAt), desc(offers.id)] });
}

export async function sendOffer(submission: Submission, input: OfferInput, memberId: string, now = new Date()): Promise<Offer> {
  if (submission.source !== "platform" || !submission.applicationId || !submission.candidateUserId) {
    throw new ApiError(409, "not_platform", "Offers go to people who applied here. Move this person to the Offer stage instead.");
  }
  if (!submission.snapshot) throw applicantRemoved();
  if (FINAL_STAGES.includes(submission.stage)) throw new ApiError(409, "invalid_transition", "This applicant's outcome is final");
  if (!Number.isInteger(input.amount) || input.amount <= 0) throw new ApiError(400, "invalid_amount", "Enter the pay");
  const today = localDay(now);
  if (input.answerBy <= today || input.answerBy > addDays(today, OFFER_ANSWER_MAX_DAYS)) {
    throw new ApiError(400, "answer_by_out_of_range", `The answer-by date must be 1 to ${OFFER_ANSWER_MAX_DAYS} days ahead`);
  }
  if (input.startDate && input.startDate < today) throw new ApiError(400, "start_date_passed", "The start date has passed");
  const note = input.note?.trim() || null;
  if (note && note.length > OFFER_NOTE_MAX) throw new ApiError(400, "note_too_long", "The note is too long");
  const open = await db.query.offers.findFirst({
    where: and(eq(offers.submissionId, submission.id), inArray(offers.status, [...OPEN_OFFER])),
    columns: { id: true },
  });
  if (open) throw new ApiError(409, "offer_open", "This applicant already has an open offer. Withdraw it first.");

  let offer: Offer;
  try {
    const [row] = await db
      .insert(offers)
      .values({
        submissionId: submission.id,
        companyId: submission.companyId,
        amount: input.amount,
        currency: input.currency,
        period: input.period,
        gross: input.gross ?? null,
        startDate: input.startDate ?? null,
        answerBy: input.answerBy,
        note,
        createdBy: memberId,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    offer = row!;
  } catch (err) {
    // Two members sending at once: the partial unique index keeps one.
    if ((err as { code?: string }).code === "23505") throw new ApiError(409, "offer_open", "This applicant already has an open offer.");
    throw err;
  }
  await recordEvent({
    userId: memberId,
    actor: "employer",
    type: "submission.offer_sent",
    entityType: "submission",
    entityId: submission.id,
    data: { companyId: submission.companyId, offerId: offer.id },
  });
  // The offer itself tells the candidate, so the stage change does not send its own notice.
  if (submission.stage !== "offer") await changeStage(submission, "offer", undefined, memberId, now, { notifyCandidate: false });
  // The candidate's own status becomes Offer: an offer from the employer is the employer's own word, so it applies from
  // any status of an application still in play (the stage table only moves it from Replied or Interview).
  const app = await db.query.applications.findFirst({
    where: eq(applications.id, submission.applicationId),
    columns: { offer: true, status: true },
  });
  if (app) {
    const toOffer = OFFER_FROM.includes(app.status);
    if (toOffer || !app.offer) {
      await db
        .update(applications)
        .set({
          ...(toOffer ? { status: "offer" as const, statusChangedAt: now } : {}),
          ...(!app.offer ? { offer: detailsOf(offer) } : {}),
          updatedAt: now,
        })
        .where(and(eq(applications.id, submission.applicationId), eq(applications.status, app.status)));
    }
  }
  await notify(submission.candidateUserId, {
    kind: "employer_offer",
    applicationId: submission.applicationId,
    offerId: offer.id,
    event: "sent",
    answerBy: offer.answerBy,
    ...(await vacancyRef(submission.vacancyId)),
  });
  return offer;
}

export async function withdrawOffer(submission: Submission, offerId: string, memberId: string, now = new Date()): Promise<Offer> {
  const [updated] = await db
    .update(offers)
    .set({ status: "withdrawn", respondedAt: now, updatedAt: now })
    .where(and(eq(offers.id, offerId), eq(offers.submissionId, submission.id), inArray(offers.status, [...OPEN_OFFER])))
    .returning();
  if (!updated) {
    const exists = await db.query.offers.findFirst({
      where: and(eq(offers.id, offerId), eq(offers.submissionId, submission.id)),
      columns: { id: true },
    });
    if (!exists) throw offerNotFound();
    throw new ApiError(409, "offer_closed", "This offer was already answered or withdrawn");
  }
  await recordEvent({
    userId: memberId,
    actor: "employer",
    type: "submission.offer_withdrawn",
    entityType: "submission",
    entityId: submission.id,
    data: { companyId: submission.companyId, offerId: updated.id },
  });
  if (submission.applicationId && submission.candidateUserId) {
    // The candidate's own fields keep what they typed; only what this offer filled in is taken back.
    const app = await db.query.applications.findFirst({ where: eq(applications.id, submission.applicationId), columns: { offer: true } });
    if (app && sameDetails(app.offer, detailsOf(updated))) {
      await db.update(applications).set({ offer: null, updatedAt: now }).where(eq(applications.id, submission.applicationId));
    }
    await notify(submission.candidateUserId, {
      kind: "employer_offer",
      applicationId: submission.applicationId,
      offerId: updated.id,
      event: "withdrawn",
      answerBy: updated.answerBy,
      ...(await vacancyRef(submission.vacancyId)),
    });
  }
  return updated;
}

async function tellTeam(
  offer: Offer,
  submission: Pick<Submission, "id" | "companyId" | "vacancyId" | "postingId">,
  answer: "accepted" | "discuss" | "declined" | "expired",
) {
  const { title } = await vacancyRef(submission.vacancyId);
  for (const userId of await recipients(submission, offer.createdBy)) {
    await notify(userId, {
      kind: "employer_offer_answered",
      companyId: submission.companyId,
      submissionId: submission.id,
      offerId: offer.id,
      answer,
      title,
    });
  }
}

export type CandidateOffer = {
  offer: Offer;
  applicationId: string;
  vacancyId: string;
  title: string;
  /** The company's display name. */
  company: string;
};

/** The candidate's offers from employers here: the open ones, or one application's latest. */
export async function candidateOffers(
  userId: string,
  opts: { applicationId?: string; openOnly?: boolean } = {},
): Promise<CandidateOffer[]> {
  const rows = await db
    .select({
      offer: offers,
      applicationId: submissions.applicationId,
      vacancyId: submissions.vacancyId,
      title: vacancies.title,
      company: companies.name,
    })
    .from(offers)
    .innerJoin(submissions, eq(submissions.id, offers.submissionId))
    .innerJoin(vacancies, eq(vacancies.id, submissions.vacancyId))
    .innerJoin(companies, eq(companies.id, submissions.companyId))
    .where(
      and(
        eq(submissions.candidateUserId, userId),
        eq(submissions.source, "platform"),
        opts.applicationId ? eq(submissions.applicationId, opts.applicationId) : undefined,
        opts.openOnly ? inArray(offers.status, [...OPEN_OFFER]) : undefined,
      ),
    )
    .orderBy(desc(offers.createdAt), desc(offers.id))
    .limit(50);
  return rows.filter((r): r is typeof r & { applicationId: string } => !!r.applicationId);
}

/**
 * The candidate's answer. Accept and "let's talk" keep the application; declining withdraws it (the screen says so
 * before they tap). An offer they asked to talk about can still be accepted or declined.
 */
export async function answerOffer(
  userId: string,
  applicationId: string,
  offerId: string,
  answer: OfferAnswer,
  now = new Date(),
): Promise<Offer> {
  const [row] = await db
    .select({ offer: offers, submission: submissions })
    .from(offers)
    .innerJoin(submissions, eq(submissions.id, offers.submissionId))
    .where(and(eq(offers.id, offerId), eq(submissions.applicationId, applicationId), eq(submissions.candidateUserId, userId)))
    .limit(1);
  if (!row) throw offerNotFound();
  const { offer, submission } = row;
  if (!OPEN_OFFER.includes(offer.status)) throw new ApiError(409, "offer_closed", "This offer is no longer open");
  const status = answer === "accept" ? "accepted" : answer === "discuss" ? "discuss" : "declined";
  if (offer.status === status) return offer;
  const [updated] = await db
    .update(offers)
    .set({ status, respondedAt: now, updatedAt: now })
    .where(and(eq(offers.id, offer.id), eq(offers.status, offer.status)))
    .returning();
  if (!updated) throw new ApiError(409, "offer_closed", "This offer changed meanwhile. Reload and try again.");
  await recordEvent({
    userId,
    actor: "candidate",
    type: "application.offer_answered",
    entityType: "application",
    entityId: applicationId,
    data: { offerId: offer.id, answer: status },
  });
  await tellTeam(updated, submission, status);
  if (status === "declined") {
    // Imported here: applications/service imports submissions.ts, which imports this module.
    const { getApplication, transition } = await import("../applications/service.js");
    const app = await getApplication(userId, applicationId);
    if (app.status !== "withdrawn") {
      try {
        await transition(app, "withdrawn");
      } catch {
        // The candidate's own status does not allow withdrawing (it cannot happen from offer); the employer still
        // takes the CV back, because the person said no.
        await withdrawSubmission(applicationId, now);
      }
    }
  }
  return updated;
}

/**
 * The candidate withdrew while an offer was open (from their application, not from the offer): the offer ends as
 * declined and the team hears so. Called by `withdrawSubmission`, before the CV goes.
 */
export async function closeOffersAtWithdrawal(submissionIds: string[], now = new Date()): Promise<void> {
  if (!submissionIds.length) return;
  const closed = await db
    .update(offers)
    .set({ status: "declined", respondedAt: now, updatedAt: now, note: null })
    .where(and(inArray(offers.submissionId, submissionIds), inArray(offers.status, [...OPEN_OFFER])))
    .returning();
  await db.update(offers).set({ note: null }).where(inArray(offers.submissionId, submissionIds));
  for (const offer of closed) {
    const submission = await db.query.submissions.findFirst({
      where: eq(submissions.id, offer.submissionId),
      columns: { id: true, companyId: true, vacancyId: true, postingId: true },
    });
    if (submission) await tellTeam(offer, submission, "declined");
  }
}

/** Daily (`runApplicantMaintenance`): open offers whose answer-by date has passed end as expired; the team hears. */
export async function expireOffers(now = new Date()): Promise<number> {
  const expired = await db
    .update(offers)
    .set({ status: "expired", updatedAt: now })
    .where(and(inArray(offers.status, [...OPEN_OFFER]), lt(offers.answerBy, localDay(now))))
    .returning();
  for (const offer of expired) {
    const submission = await db.query.submissions.findFirst({
      where: eq(submissions.id, offer.submissionId),
      columns: { id: true, companyId: true, vacancyId: true, postingId: true },
    });
    if (submission) await tellTeam(offer, submission, "expired");
  }
  return expired.length;
}

/** The note is the employer's text to the person; it goes at the retention purge with the rest of the row's data. */
export async function clearOfferNotes(submissionIds: string[]): Promise<void> {
  if (submissionIds.length) await db.update(offers).set({ note: null }).where(inArray(offers.submissionId, submissionIds));
}
