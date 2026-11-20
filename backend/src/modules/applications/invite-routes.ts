/**
 * Interview invitations, candidate side (EMPLOYER_ADMIN_PLAN.md M6): the open ones for Today, and Accept or
 * "I can't" on one of the candidate's own applications. Another person's invitation is 404.
 *
 * These routes act only on invitations that already exist, so they stay available when EMPLOYER_SIDE is turned off
 * again: a candidate can still answer an invitation they were sent.
 */
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { currentUser, requireUser } from "../../http/security.js";
import { answerOffer, candidateOffers, type CandidateOffer } from "../employers/offers.js";
import {
  acceptInvite,
  candidateInvites,
  declineInvite,
  lastSlotStart,
  slotsOf,
  SLOTS_MAX,
  type CandidateInvite,
} from "../employers/invites.js";

export const CandidateInviteOut = z.object({
  id: z.uuid(),
  applicationId: z.uuid(),
  // The company's display name: "{company} invites you to an interview".
  company: z.string(),
  startsAt: z.string(),
  durationMinutes: z.number().int(),
  format: z.enum(["online", "in_person", "phone"]),
  location: z.string().nullable(),
  meetingUrl: z.string().nullable(),
  note: z.string().nullable(),
  status: z.enum(["proposed", "accepted", "declined", "cancelled", "expired"]),
  declineReason: z.enum(["time", "not_interested"]).nullable(),
  respondedAt: z.string().nullable(),
  // The candidate's interview, once accepted.
  interviewId: z.uuid().nullable(),
  /** H7: the times offered (1–3), earliest first; `startsAt` is the earliest until one is chosen, then the chosen one. */
  slots: z.array(z.object({ startsAt: z.string(), durationMinutes: z.number().int() })),
  chosenSlot: z.number().int().nullable(),
});

export const candidateInviteOut = (i: CandidateInvite) => ({
  id: i.id,
  applicationId: i.applicationId,
  company: i.company,
  startsAt: i.startsAt.toISOString(),
  durationMinutes: i.durationMinutes,
  format: i.format,
  location: i.location,
  meetingUrl: i.meetingUrl,
  note: i.note,
  status: i.status,
  declineReason: i.declineReason,
  respondedAt: i.respondedAt ? i.respondedAt.toISOString() : null,
  interviewId: i.interviewId,
  slots: slotsOf(i),
  chosenSlot: i.chosenSlot,
});

/** H7: a job offer from an employer here, as the candidate sees it. */
export const CandidateOfferOut = z.object({
  id: z.uuid(),
  applicationId: z.uuid(),
  vacancyId: z.uuid(),
  title: z.string(),
  company: z.string(),
  amount: z.number().int(),
  currency: z.enum(["UZS", "USD", "EUR", "RUB"]),
  period: z.enum(["month", "hour", "day", "week", "year", "project"]),
  gross: z.boolean().nullable(),
  startDate: z.string().nullable(),
  answerBy: z.string(),
  note: z.string().nullable(),
  status: z.enum(["sent", "accepted", "discuss", "declined", "withdrawn", "expired"]),
  respondedAt: z.string().nullable(),
  createdAt: z.string(),
});

export const candidateOfferOut = (r: CandidateOffer) => ({
  id: r.offer.id,
  applicationId: r.applicationId,
  vacancyId: r.vacancyId,
  title: r.title,
  company: r.company,
  amount: r.offer.amount,
  currency: r.offer.currency,
  period: r.offer.period,
  gross: r.offer.gross,
  startDate: r.offer.startDate,
  answerBy: r.offer.answerBy,
  note: r.offer.note,
  status: r.offer.status,
  respondedAt: r.offer.respondedAt ? r.offer.respondedAt.toISOString() : null,
  createdAt: r.offer.createdAt.toISOString(),
});

const Params = z.object({ id: z.uuid(), inviteId: z.uuid() });
const Answer = z.object({ invite: CandidateInviteOut });

async function one(userId: string, applicationId: string, inviteId: string) {
  const rows = await candidateInvites(userId, { applicationId });
  return rows.find((r) => r.id === inviteId)!;
}

export const candidateInviteRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook("preHandler", requireUser);

  app.get(
    "/applications/invites",
    {
      schema: {
        tags: ["applications"],
        description:
          "Interview invitations waiting for the candidate's answer while any offered time is ahead, soonest first, with the job title.",
        response: { 200: z.object({ items: z.array(CandidateInviteOut.extend({ vacancyId: z.uuid(), title: z.string() })) }) },
      },
    },
    async (request) => {
      const rows = await candidateInvites(currentUser(request).id, { proposedOnly: true });
      const now = Date.now();
      return {
        items: rows
          .filter((r) => lastSlotStart(r).getTime() > now)
          .map((r) => ({ ...candidateInviteOut(r), vacancyId: r.vacancyId, title: r.title })),
      };
    },
  );

  app.post(
    "/applications/:id/invites/:inviteId/accept",
    {
      config: { rateLimit: { max: 60, timeWindow: "1 hour" } },
      schema: {
        tags: ["applications"],
        description:
          "Accepts an interview invitation at one of the offered times (`slotIndex`, needed when more than one was " +
          "offered: slot_required): adds it to Interviews (calendar file, brief and reminders as for any interview) and " +
          "moves the application to Interview. Accepting twice returns the same interview. slot_passed when that time " +
          "has passed, invite_expired when every time has, invite_not_open when the employer cancelled it or the " +
          "outcome is final.",
        params: Params,
        body: z
          .object({
            slotIndex: z
              .number()
              .int()
              .min(0)
              .max(SLOTS_MAX - 1)
              .optional(),
          })
          .nullish(),
        response: { 200: Answer },
      },
    },
    async (request) => {
      const userId = currentUser(request).id;
      await acceptInvite(userId, request.params.id, request.params.inviteId, request.body?.slotIndex);
      return { invite: candidateInviteOut(await one(userId, request.params.id, request.params.inviteId)) };
    },
  );

  app.post(
    "/applications/:id/invites/:inviteId/decline",
    {
      config: { rateLimit: { max: 60, timeWindow: "1 hour" } },
      schema: {
        tags: ["applications"],
        description: '"I can\'t": the time does not suit, or no longer interested. The employer is told; nothing else changes.',
        params: Params,
        body: z.object({ reason: z.enum(["time", "not_interested"]) }),
        response: { 200: Answer },
      },
    },
    async (request) => {
      const userId = currentUser(request).id;
      await declineInvite(userId, request.params.id, request.params.inviteId, request.body.reason);
      return { invite: candidateInviteOut(await one(userId, request.params.id, request.params.inviteId)) };
    },
  );

  app.get(
    "/applications/offers",
    {
      schema: {
        tags: ["applications"],
        description: "Job offers from employers here that wait for the candidate's answer (sent, or being talked about), newest first.",
        response: { 200: z.object({ items: z.array(CandidateOfferOut) }) },
      },
    },
    async (request) => ({ items: (await candidateOffers(currentUser(request).id, { openOnly: true })).map(candidateOfferOut) }),
  );

  app.post(
    "/applications/:id/offers/:offerId/answer",
    {
      config: { rateLimit: { max: 30, timeWindow: "1 hour" } },
      schema: {
        tags: ["applications"],
        description:
          'Answers a job offer: accept, "let\'s talk" (it stays open), or decline. Declining withdraws the application, ' +
          "so the employer no longer keeps the CV. The employer is told. offer_closed when it was withdrawn, expired " +
          "or already answered.",
        params: z.object({ id: z.uuid(), offerId: z.uuid() }),
        body: z.object({ answer: z.enum(["accept", "discuss", "decline"]) }),
        response: { 200: z.object({ offer: CandidateOfferOut }) },
      },
    },
    async (request) => {
      const userId = currentUser(request).id;
      await answerOffer(userId, request.params.id, request.params.offerId, request.body.answer);
      const [row] = (await candidateOffers(userId, { applicationId: request.params.id })).filter(
        (r) => r.offer.id === request.params.offerId,
      );
      return { offer: candidateOfferOut(row!) };
    },
  );
};
