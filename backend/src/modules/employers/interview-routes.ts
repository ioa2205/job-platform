/**
 * Interviews and offers, employer side, under /api/v1/employer/companies/:companyId (HIRING_PLAN.md H7). Registered
 * inside `employerRoutes` (flag and sign-in first); every route checks membership with `companyAccess` and finds the
 * applicant or interview by its id and the company id together. Not-yours is 404.
 *
 * Nothing here returns the candidate's account: names come from the snapshot (what the person sent), and feedback
 * shows the colleague's display name only.
 */
import { eq } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { db } from "../../db/client.js";
import { interviewKits } from "../../db/schema.js";
import { ApiError } from "../../http/errors.js";
import { currentUser } from "../../http/security.js";
import { recordEvent } from "../events/service.js";
import { ALL_ROLES, companyAccess, DECIDING_ROLES, isDeciding } from "./access.js";
import { buildKit, type Kit } from "./assistant/kit.js";
import { feedbackFor, FEEDBACK_NOTES_MAX, OVERALLS, RATINGS, saveFeedback, type FeedbackView } from "./feedback.js";
import { InviteOut, inviteOut } from "./invite-routes.js";
import { CALENDAR_MAX_DAYS, companyInterviews, companyInvite, inviteCalendar, OUTCOMES, recordOutcome } from "./interviews.js";
import { OFFER_NOTE_MAX, offersOf, sendOffer, withdrawOffer, type Offer } from "./offers.js";
import { refuseOverCompanyLimit } from "./submission-routes.js";
import { findSubmission } from "./submissions.js";
import { findVisibleSubmission, visibleTo } from "./team.js";

const noNul = (v: string) => !v.includes("\0");
const DAY = 86_400_000;
const KIT_EVENT = "employer.kit_built";
const KIT_PER_HOUR = 30;

const SubmissionParams = z.object({ companyId: z.uuid(), submissionId: z.uuid() });
const InviteParams = SubmissionParams.extend({ inviteId: z.uuid() });

const Question = z.object({ id: z.string(), text: z.string(), goodAnswer: z.string().nullable(), itemId: z.string().nullable() });
export const KitOut = z.object({
  role: z.array(Question),
  person: z.array(Question),
  roleSource: z.enum(["ai", "template"]),
  personSource: z.enum(["ai", "template"]),
  language: z.enum(["en", "ru", "uz_latn", "uz_cyrl"]),
  updatedAt: z.string(),
});
const kitOut = (k: Kit) => ({
  role: k.role,
  person: k.person,
  roleSource: k.roleSource,
  personSource: k.personSource,
  language: k.language,
  updatedAt: k.updatedAt.toISOString(),
});

const Rating = z.enum(RATINGS);
const Overall = z.enum(OVERALLS);
export const FeedbackOut = z.object({
  id: z.uuid(),
  inviteId: z.uuid(),
  authorName: z.string().nullable(),
  mine: z.boolean(),
  ratings: z.record(z.string(), Rating),
  overall: Overall,
  notes: z.string().nullable(),
  updatedAt: z.string(),
});
const feedbackOut = (f: FeedbackView) => ({
  id: f.id,
  inviteId: f.inviteId,
  authorName: f.authorName,
  mine: f.mine,
  ratings: f.ratings,
  overall: f.overall,
  notes: f.notes,
  updatedAt: f.updatedAt.toISOString(),
});

const Currency = z.enum(["UZS", "USD", "EUR", "RUB"]);
const Period = z.enum(["month", "hour", "day", "week", "year", "project"]);
export const OfferOut = z.object({
  id: z.uuid(),
  amount: z.number().int(),
  currency: Currency,
  period: Period,
  gross: z.boolean().nullable(),
  startDate: z.string().nullable(),
  answerBy: z.string(),
  note: z.string().nullable(),
  status: z.enum(["sent", "accepted", "discuss", "declined", "withdrawn", "expired"]),
  respondedAt: z.string().nullable(),
  createdAt: z.string(),
});
export const offerOut = (o: Offer) => ({
  id: o.id,
  amount: o.amount,
  currency: o.currency,
  period: o.period,
  gross: o.gross,
  startDate: o.startDate,
  answerBy: o.answerBy,
  note: o.note,
  status: o.status,
  respondedAt: o.respondedAt ? o.respondedAt.toISOString() : null,
  createdAt: o.createdAt.toISOString(),
});

const CalendarItem = z.object({
  invite: InviteOut,
  submissionId: z.uuid(),
  postingId: z.uuid().nullable(),
  vacancyId: z.uuid(),
  title: z.string(),
  /** As written in the CV; null once the person withdrew or the CV was removed. */
  fullName: z.string().nullable(),
  source: z.enum(["platform", "added"]),
  stage: z.string(),
});

const day = z.iso.date();

export const interviewRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    "/companies/:companyId/interviews",
    {
      schema: {
        tags: ["employer"],
        description:
          `The company's interviews that overlap [from, to) (at most ${CALENDAR_MAX_DAYS} days), soonest first: agreed ones ` +
          "by their time and invitations still waiting by any offered time. Optionally for one vacancy (`postingId`).",
        params: z.object({ companyId: z.uuid() }),
        querystring: z.object({
          from: z.iso.datetime({ offset: true }),
          to: z.iso.datetime({ offset: true }),
          postingId: z.uuid().optional(),
        }),
        response: { 200: z.object({ interviews: z.array(CalendarItem) }) },
      },
    },
    async (request) => {
      const access = await companyAccess(request, request.params.companyId, { roles: ALL_ROLES });
      const { company } = access;
      const from = new Date(request.query.from);
      const to = new Date(request.query.to);
      if (!(to > from) || to.getTime() - from.getTime() > CALENDAR_MAX_DAYS * DAY) {
        throw new ApiError(400, "invalid_range", `Choose a range of up to ${CALENDAR_MAX_DAYS} days`);
      }
      const visible = visibleTo(access, currentUser(request).id);
      const rows = await companyInterviews(company.id, from, to, request.query.postingId, visible);
      return {
        interviews: rows.map((r) => ({
          invite: inviteOut(r.invite),
          submissionId: r.submissionId,
          postingId: r.postingId,
          vacancyId: r.vacancyId,
          title: r.title,
          fullName: r.fullName?.trim() || null,
          source: r.source,
          stage: r.stage,
        })),
      };
    },
  );

  app.get(
    "/companies/:companyId/interviews/:inviteId/calendar.ics",
    {
      schema: {
        tags: ["employer"],
        description:
          "An agreed interview as a calendar file (.ics) for the team's calendar: the applicant's name as written and the vacancy.",
        params: z.object({ companyId: z.uuid(), inviteId: z.uuid() }),
      },
    },
    async (request, reply) => {
      const access = await companyAccess(request, request.params.companyId, { roles: ALL_ROLES });
      const { company } = access;
      const visible = visibleTo(access, currentUser(request).id);
      const { invite, submission, title } = await companyInvite(company.id, request.params.inviteId, visible);
      const ics = inviteCalendar(invite, { title, fullName: submission.snapshot?.fullName ?? null, companyName: company.name });
      reply
        .header("content-type", "text/calendar; charset=utf-8")
        .header("content-disposition", 'attachment; filename="interview.ics"')
        .header("cache-control", "private, no-store");
      return reply.send(ics);
    },
  );

  app.get(
    "/companies/:companyId/submissions/:submissionId/interviewing",
    {
      schema: {
        tags: ["employer"],
        description:
          "What the applicant page shows about interviewing them: the interview kit (if built), the team's feedback this " +
          "member may read (deciders see all; others after writing their own) with the yes/maybe/no count, and offers.",
        params: SubmissionParams,
        response: {
          200: z.object({
            kit: KitOut.nullable(),
            feedback: z.array(FeedbackOut),
            summary: z.object({ yes: z.number().int(), maybe: z.number().int(), no: z.number().int() }),
            offers: z.array(OfferOut),
          }),
        },
      },
    },
    async (request) => {
      const access = await companyAccess(request, request.params.companyId, { roles: ALL_ROLES });
      const userId = currentUser(request).id;
      const submission = await findVisibleSubmission(access, userId, request.params.submissionId);
      // Offers (pay) are for the people who decide; an interviewer reads the kit and the feedback.
      const [kit, feedback, offers] = await Promise.all([
        db.query.interviewKits.findFirst({ where: eq(interviewKits.submissionId, submission.id) }),
        feedbackFor(submission, userId, access.role),
        isDeciding(access.role) ? offersOf(submission.id) : Promise.resolve([]),
      ]);
      return {
        kit: kit ? kitOut(kit) : null,
        feedback: feedback.entries.map(feedbackOut),
        summary: feedback.summary,
        offers: offers.map(offerOut),
      };
    },
  );

  app.post(
    "/companies/:companyId/submissions/:submissionId/kit",
    {
      config: { rateLimit: { max: 60, timeWindow: "1 hour" } },
      schema: {
        tags: ["employer"],
        description:
          "Builds the interview kit (or returns it when nothing changed): 5–7 questions for the role, one per must-have " +
          "first, and 3–5 for this person from the review's open lines (never from the CV). Questions about personal " +
          `matters are dropped. Plain templates when AI is unavailable. At most ${KIT_PER_HOUR} new kits an hour per company.`,
        params: SubmissionParams,
        response: { 200: z.object({ kit: KitOut, cached: z.boolean() }) },
      },
    },
    async (request) => {
      const access = await companyAccess(request, request.params.companyId, { write: true, roles: ALL_ROLES });
      const { company } = access;
      const userId = currentUser(request).id;
      const submission = await findVisibleSubmission(access, userId, request.params.submissionId);
      await refuseOverCompanyLimit(company.id, KIT_EVENT, KIT_PER_HOUR);
      const { kit, cached } = await buildKit(company, submission, userId);
      if (!cached) {
        await recordEvent({ userId, actor: "employer", type: KIT_EVENT, entityType: "company", entityId: company.id, data: {} });
      }
      return { kit: kitOut(kit), cached };
    },
  );

  app.post(
    "/companies/:companyId/submissions/:submissionId/invites/:inviteId/outcome",
    {
      config: { rateLimit: { max: 120, timeWindow: "1 hour" } },
      schema: {
        tags: ["employer"],
        description:
          '"How did it go?" for an agreed interview that started: next round, offer, not a fit, or didn\'t come. Records ' +
          "it only; the next step (invite again, the offer form, Not a fit) is the team's. \"Didn't come\" stays with this " +
          "company and is never shown to the candidate.",
        params: InviteParams,
        body: z.object({ outcome: z.enum(OUTCOMES) }),
        response: { 200: z.object({ invite: InviteOut }) },
      },
    },
    async (request) => {
      const { company } = await companyAccess(request, request.params.companyId, { write: true, roles: DECIDING_ROLES });
      const submission = await findSubmission(company.id, request.params.submissionId);
      const invite = await recordOutcome(submission, request.params.inviteId, request.body.outcome, currentUser(request).id);
      return { invite: inviteOut(invite) };
    },
  );

  app.put(
    "/companies/:companyId/submissions/:submissionId/invites/:inviteId/feedback",
    {
      config: { rateLimit: { max: 120, timeWindow: "1 hour" } },
      schema: {
        tags: ["employer"],
        description:
          "Saves the member's own feedback on an agreed interview: a rating per checklist line (ids from the vacancy's " +
          "checklist), yes/maybe/no, and notes. Saving again replaces it. Removed with the CV.",
        params: InviteParams,
        body: z.object({
          ratings: z.record(z.string().max(64), Rating).refine((r) => Object.keys(r).length <= 40, "Too many ratings"),
          overall: Overall,
          notes: z.string().max(FEEDBACK_NOTES_MAX).refine(noNul, "Invalid text").nullable().optional(),
        }),
        response: {
          200: z.object({
            feedback: z.array(FeedbackOut),
            summary: z.object({ yes: z.number().int(), maybe: z.number().int(), no: z.number().int() }),
          }),
        },
      },
    },
    async (request) => {
      const access = await companyAccess(request, request.params.companyId, { write: true, roles: ALL_ROLES });
      const { role } = access;
      const userId = currentUser(request).id;
      const submission = await findVisibleSubmission(access, userId, request.params.submissionId);
      await saveFeedback(submission, request.params.inviteId, request.body, userId);
      const feedback = await feedbackFor(submission, userId, role);
      return { feedback: feedback.entries.map(feedbackOut), summary: feedback.summary };
    },
  );

  app.post(
    "/companies/:companyId/submissions/:submissionId/offers",
    {
      config: { rateLimit: { max: 30, timeWindow: "1 hour" } },
      schema: {
        tags: ["employer"],
        description:
          "Sends a job offer to a platform applicant: pay, start date, the date to answer by (1 to 14 days ahead) and a " +
          "note. Moves them to Offer, puts it in the candidate's Offers and tells them. One open offer at a time " +
          "(offer_open). People the team added get none (not_platform): move them to Offer instead.",
        params: SubmissionParams,
        body: z.object({
          amount: z.number().int().min(1).max(2_000_000_000),
          currency: Currency,
          period: Period,
          gross: z.boolean().nullable().optional(),
          startDate: day.nullable().optional(),
          answerBy: day,
          note: z.string().max(OFFER_NOTE_MAX).refine(noNul, "Invalid text").nullable().optional(),
        }),
        response: { 201: z.object({ offer: OfferOut }) },
      },
    },
    async (request, reply) => {
      const { company } = await companyAccess(request, request.params.companyId, { write: true, roles: DECIDING_ROLES });
      const submission = await findSubmission(company.id, request.params.submissionId);
      const offer = await sendOffer(submission, request.body, currentUser(request).id);
      return reply.status(201).send({ offer: offerOut(offer) });
    },
  );

  app.post(
    "/companies/:companyId/submissions/:submissionId/offers/:offerId/withdraw",
    {
      config: { rateLimit: { max: 30, timeWindow: "1 hour" } },
      schema: {
        tags: ["employer"],
        description: "Withdraws an open offer. The candidate is told; what the offer filled into their own fields is taken back.",
        params: SubmissionParams.extend({ offerId: z.uuid() }),
        response: { 200: z.object({ offer: OfferOut }) },
      },
    },
    async (request) => {
      const { company } = await companyAccess(request, request.params.companyId, { write: true, roles: DECIDING_ROLES });
      const submission = await findSubmission(company.id, request.params.submissionId);
      return { offer: offerOut(await withdrawOffer(submission, request.params.offerId, currentUser(request).id)) };
    },
  );
};
