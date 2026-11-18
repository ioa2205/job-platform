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
import { acceptInvite, candidateInvites, declineInvite, type CandidateInvite } from "../employers/invites.js";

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
        description: "Interview invitations waiting for the candidate's answer, soonest first, with the job title.",
        response: { 200: z.object({ items: z.array(CandidateInviteOut.extend({ vacancyId: z.uuid(), title: z.string() })) }) },
      },
    },
    async (request) => {
      const rows = await candidateInvites(currentUser(request).id, { proposedOnly: true });
      const now = Date.now();
      return {
        items: rows
          .filter((r) => r.startsAt.getTime() > now)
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
          "Accepts an interview invitation: adds it to Interviews (calendar file, brief and reminders as for any interview) " +
          "and moves the application to Interview. Accepting twice returns the same interview. invite_expired when its " +
          "time has passed, invite_not_open when the employer cancelled it or the outcome is final.",
        params: Params,
        response: { 200: Answer },
      },
    },
    async (request) => {
      const userId = currentUser(request).id;
      await acceptInvite(userId, request.params.id, request.params.inviteId);
      return { invite: candidateInviteOut(await one(userId, request.params.id, request.params.inviteId)) };
    },
  );

  app.post(
    "/applications/:id/invites/:inviteId/decline",
    {
      config: { rateLimit: { max: 60, timeWindow: "1 hour" } },
      schema: {
        tags: ["applications"],
        description: "\"I can't\": the time does not suit, or no longer interested. The employer is told; nothing else changes.",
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
};
