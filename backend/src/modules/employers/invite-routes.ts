/**
 * Interview invitations, employer side, under /api/v1/employer/companies/:companyId (EMPLOYER_ADMIN_PLAN.md M6).
 * Registered inside `employerRoutes` (flag and sign-in first); every route checks membership with `companyAccess`
 * and finds the applicant by its id and the company id together. Not-yours is 404.
 */
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { currentUser } from "../../http/security.js";
import { hasControlChars } from "../../lib/text.js";
import { companyAccess, DECIDING_ROLES } from "./access.js";
import { isHttpsUrl } from "./contacts.js";
import { cancelInvite, createInvite, slotsOf, SLOTS_MAX, type Invite } from "./invites.js";
import { findSubmission } from "./submissions.js";
import { checkMembers, INTERVIEWERS_MAX } from "./team.js";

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
  /** H7: `scheduled` is an interview the team booked for someone they added (no invitation sent). */
  kind: z.enum(["invite", "scheduled"]),
  /** Every offered time, earliest first; `chosenSlot` is the one the candidate picked. */
  slots: z.array(z.object({ startsAt: z.string(), durationMinutes: z.number().int() })),
  chosenSlot: z.number().int().nullable(),
  outcome: z.enum(["next_round", "offer", "not_fit", "no_show"]).nullable(),
  outcomeAt: z.string().nullable(),
  /** H12: the colleagues taking part. They can open this applicant while it waits or is agreed. */
  interviewerIds: z.array(z.uuid()),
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
  kind: i.kind,
  slots: slotsOf(i),
  chosenSlot: i.chosenSlot,
  outcome: i.outcome,
  outcomeAt: i.outcomeAt ? i.outcomeAt.toISOString() : null,
  interviewerIds: i.interviewerIds,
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
          "Invites the applicant to an interview at one of up to three times (`slots`), each from one hour to 60 days " +
          "ahead and at least 30 minutes apart. One invitation can wait for an answer at a time (invite_exists); to " +
          "suggest other times, cancel it and invite again. The candidate picks a time and is told in the app and in " +
          "Telegram. For someone the team added (H6) this books the interview at one time instead (`kind: scheduled`, " +
          "from now to 60 days ahead), tells nobody and moves them to Interview. The older single `startsAt` and " +
          "`durationMinutes` are still accepted. Refused for a final outcome (invalid_transition).",
        params: SubmissionParams,
        body: z.object({
          slots: z
            .array(z.object({ startsAt: z.iso.datetime({ offset: true }), durationMinutes: z.number().int().min(15).max(240) }))
            .min(1)
            .max(SLOTS_MAX)
            .optional(),
          startsAt: z.iso.datetime({ offset: true }).optional(),
          durationMinutes: z.number().int().min(15).max(240).optional(),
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
          /** H12: colleagues taking part (any role; at most ten). They get the interview reminders. */
          interviewerIds: z.array(z.uuid()).max(INTERVIEWERS_MAX).optional(),
        }),
        response: { 201: z.object({ invite: InviteOut }) },
      },
    },
    async (request, reply) => {
      const { company } = await companyAccess(request, request.params.companyId, { write: true, roles: DECIDING_ROLES });
      const submission = await findSubmission(company.id, request.params.submissionId);
      const { startsAt, slots, interviewerIds, ...rest } = request.body;
      const invite = await createInvite(
        submission,
        {
          ...rest,
          interviewerIds: interviewerIds ? await checkMembers(company.id, interviewerIds) : [],
          slots: slots?.map((s) => ({ startsAt: new Date(s.startsAt), durationMinutes: s.durationMinutes })),
          startsAt: startsAt ? new Date(startsAt) : undefined,
        },
        currentUser(request).id,
      );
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
      const { company } = await companyAccess(request, request.params.companyId, { write: true, roles: DECIDING_ROLES });
      const submission = await findSubmission(company.id, request.params.submissionId);
      return { invite: inviteOut(await cancelInvite(submission, request.params.inviteId, currentUser(request).id)) };
    },
  );
};
