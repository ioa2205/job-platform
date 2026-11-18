/**
 * Interview invitations, employer side, under /api/v1/employer/companies/:companyId (EMPLOYER_ADMIN_PLAN.md M6).
 * Registered inside `employerRoutes` (flag and sign-in first); every route checks membership with `companyAccess`
 * and finds the applicant by its id and the company id together. Not-yours is 404.
 */
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { currentUser } from "../../http/security.js";
import { hasControlChars } from "../../lib/text.js";
import { companyAccess } from "./access.js";
import { isHttpsUrl } from "./contacts.js";
import { cancelInvite, createInvite, type Invite } from "./invites.js";
import { findSubmission } from "./submissions.js";

const noNul = (v: string) => !v.includes("\0");

export const InviteOut = z.object({
  id: z.uuid(),
  startsAt: z.string(),
  durationMinutes: z.number().int(),
  format: z.enum(["online", "in_person", "phone"]),
  location: z.string().nullable(),
  meetingUrl: z.string().nullable(),
  note: z.string().nullable(),
  status: z.enum(["proposed", "accepted", "declined", "cancelled", "expired"]),
  declineReason: z.enum(["time", "not_interested"]).nullable(),
  respondedAt: z.string().nullable(),
  createdAt: z.string(),
});

export const inviteOut = (i: Invite) => ({
  id: i.id,
  startsAt: i.startsAt.toISOString(),
  durationMinutes: i.durationMinutes,
  format: i.format,
  location: i.location,
  meetingUrl: i.meetingUrl,
  note: i.note,
  status: i.status,
  declineReason: i.declineReason,
  respondedAt: i.respondedAt ? i.respondedAt.toISOString() : null,
  createdAt: i.createdAt.toISOString(),
});

const SubmissionParams = z.object({ companyId: z.uuid(), submissionId: z.uuid() });

export const inviteRoutes: FastifyPluginAsyncZod = async (app) => {
  app.post(
    "/companies/:companyId/submissions/:submissionId/invites",
    {
      config: { rateLimit: { max: 60, timeWindow: "1 hour" } },
      schema: {
        tags: ["employer"],
        description:
          "Invites the applicant to an interview from one hour to 60 days ahead. One invitation can wait for an answer at a " +
          "time (invite_exists); to suggest another time, cancel it and invite again. The candidate is told in the app " +
          "and in Telegram. Refused for a final outcome (invalid_transition).",
        params: SubmissionParams,
        body: z.object({
          startsAt: z.iso.datetime({ offset: true }),
          durationMinutes: z.number().int().min(15).max(240),
          format: z.enum(["online", "in_person", "phone"]),
          location: z.string().max(300).refine(noNul, "Invalid text").nullable().optional(),
          meetingUrl: z
            .string()
            .max(500)
            // URL parsing silently drops tabs and line breaks, so they are refused before it: the link reaches the
            // candidate's calendar file.
            .refine((v) => !hasControlChars(v) && !/\s/.test(v) && isHttpsUrl(v, 500), "Must be an https link")
            .nullable()
            .optional(),
          note: z.string().max(500).refine(noNul, "Invalid text").nullable().optional(),
        }),
        response: { 201: z.object({ invite: InviteOut }) },
      },
    },
    async (request, reply) => {
      const { company } = await companyAccess(request, request.params.companyId, { write: true });
      const submission = await findSubmission(company.id, request.params.submissionId);
      const { startsAt, ...rest } = request.body;
      const invite = await createInvite(submission, { ...rest, startsAt: new Date(startsAt) }, currentUser(request).id);
      return reply.status(201).send({ invite: inviteOut(invite) });
    },
  );

  app.post(
    "/companies/:companyId/submissions/:submissionId/invites/:inviteId/cancel",
    {
      config: { rateLimit: { max: 60, timeWindow: "1 hour" } },
      schema: {
        tags: ["employer"],
        description:
          "Cancels an invitation waiting for an answer or already accepted. An accepted one also cancels the candidate's " +
          "interview. The candidate is told.",
        params: SubmissionParams.extend({ inviteId: z.uuid() }),
        response: { 200: z.object({ invite: InviteOut }) },
      },
    },
    async (request) => {
      const { company } = await companyAccess(request, request.params.companyId, { write: true });
      const submission = await findSubmission(company.id, request.params.submissionId);
      return { invite: inviteOut(await cancelInvite(submission, request.params.inviteId, currentUser(request).id)) };
    },
  );
};

