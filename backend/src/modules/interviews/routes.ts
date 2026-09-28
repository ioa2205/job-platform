import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { ApiError } from "../../http/errors.js";
import { currentUser, requireUser } from "../../http/security.js";
import { ApplicationError } from "../applications/service.js";
import { isSafeHttpUrl } from "../applications/service.js";
import { generatePrep, practice } from "./prep.js";
import {
  createInterview,
  deleteInterview,
  getInterview,
  interviewIcs,
  InterviewError,
  listInterviews,
  updateInterview,
  type InterviewRow,
} from "./service.js";

const Format = z.enum(["online", "in_person", "phone"]);
const Sourced = z.object({ text: z.string(), factIds: z.array(z.string()) });
const Feedback = z.object({
  score: z.number(),
  strengths: z.array(z.string()),
  improvements: z.array(z.string()),
  suggestion: z.string().nullable(),
});

const InterviewOut = z.object({
  id: z.uuid(),
  applicationId: z.uuid().nullable(),
  vacancyId: z.uuid().nullable(),
  title: z.string(),
  company: z.string().nullable(),
  startsAt: z.string(),
  durationMinutes: z.number(),
  format: Format,
  location: z.string().nullable(),
  meetingUrl: z.string().nullable(),
  contactName: z.string().nullable(),
  notes: z.string().nullable(),
  status: z.enum(["scheduled", "done", "cancelled"]),
  outcome: z.enum(["waiting", "next_round", "offer", "rejected"]).nullable(),
  prep: z
    .object({
      brief: z.object({
        role: z.array(z.string()),
        company: z.array(z.string()),
        sources: z.array(z.object({ label: z.string(), url: z.string().nullable() })),
      }),
      questions: z.array(
        z.object({
          id: z.string(),
          question: z.string(),
          why: z.string(),
          outline: z.array(Sourced),
          practice: z.array(z.object({ answer: z.string(), feedback: Feedback, at: z.string() })),
        }),
      ),
      language: z.string(),
      generatedBy: z.string(),
      generatedAt: z.string(),
    })
    .nullable(),
});

const out = (i: InterviewRow) => ({
  id: i.id,
  applicationId: i.applicationId,
  vacancyId: i.vacancyId,
  title: i.title,
  company: i.company,
  startsAt: i.startsAt.toISOString(),
  durationMinutes: i.durationMinutes,
  format: i.format,
  location: i.location,
  meetingUrl: i.meetingUrl,
  contactName: i.contactName,
  notes: i.notes,
  status: i.status,
  outcome: i.outcome,
  prep: i.prep,
});

const MeetingUrl = z
  .string()
  .max(500)
  .refine((v) => isSafeHttpUrl(v), "Must be an http(s) link")
  .nullable();

const Fields = z.object({
  title: z.string().min(1).max(200).optional(),
  company: z.string().max(200).nullable().optional(),
  startsAt: z.iso.datetime({ offset: true }),
  durationMinutes: z.number().int().min(5).max(600).optional(),
  format: Format.optional(),
  location: z.string().max(300).nullable().optional(),
  meetingUrl: MeetingUrl.optional(),
  contactName: z.string().max(200).nullable().optional(),
  notes: z.string().max(3000).nullable().optional(),
});

function fail(err: unknown): never {
  if (err instanceof InterviewError || err instanceof ApplicationError) throw new ApiError(err.status, err.code, err.message);
  throw err;
}

export const interviewRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook("preHandler", requireUser);

  app.get(
    "/interviews",
    {
      schema: {
        tags: ["interviews"],
        querystring: z.object({ when: z.enum(["upcoming", "past", "all"]).default("upcoming") }),
        response: { 200: z.object({ items: z.array(InterviewOut) }) },
      },
    },
    async (request) => ({ items: (await listInterviews(currentUser(request).id, request.query.when)).map(out) }),
  );

  app.post(
    "/interviews",
    {
      schema: {
        tags: ["interviews"],
        description:
          "Records an interview. Linked to an application, it takes the job's title and company and moves the application to Interview.",
        body: Fields.extend({ applicationId: z.uuid().nullable().optional() }),
        response: { 201: z.object({ interview: InterviewOut }) },
      },
    },
    async (request, reply) => {
      const { startsAt, ...rest } = request.body;
      const row = await createInterview(currentUser(request).id, { ...rest, startsAt: new Date(startsAt) }).catch(fail);
      return reply.status(201).send({ interview: out(row) });
    },
  );

  app.get(
    "/interviews/:id",
    { schema: { tags: ["interviews"], params: z.object({ id: z.uuid() }), response: { 200: z.object({ interview: InterviewOut }) } } },
    async (request) => ({ interview: out(await getInterview(currentUser(request).id, request.params.id).catch(fail)) }),
  );

  app.patch(
    "/interviews/:id",
    {
      schema: {
        tags: ["interviews"],
        description: "Reschedule, add details, or record how it went. An outcome of offer or rejected also updates the application.",
        params: z.object({ id: z.uuid() }),
        body: Fields.partial().extend({
          status: z.enum(["scheduled", "done", "cancelled"]).optional(),
          outcome: z.enum(["waiting", "next_round", "offer", "rejected"]).nullable().optional(),
        }),
        response: { 200: z.object({ interview: InterviewOut }) },
      },
    },
    async (request) => {
      const { startsAt, ...rest } = request.body;
      const row = await updateInterview(currentUser(request).id, request.params.id, {
        ...rest,
        ...(startsAt ? { startsAt: new Date(startsAt) } : {}),
      }).catch(fail);
      return { interview: out(row) };
    },
  );

  app.delete("/interviews/:id", { schema: { tags: ["interviews"], params: z.object({ id: z.uuid() }) } }, async (request, reply) => {
    await deleteInterview(currentUser(request).id, request.params.id).catch(fail);
    return reply.status(204).send();
  });

  app.get(
    "/interviews/:id/calendar.ics",
    {
      schema: {
        tags: ["interviews"],
        description: "The interview as a calendar file (.ics) for Google Calendar, Outlook or a phone calendar, with a one-hour alarm.",
        params: z.object({ id: z.uuid() }),
      },
    },
    async (request, reply) => {
      const i = await getInterview(currentUser(request).id, request.params.id).catch(fail);
      reply
        .header("content-type", "text/calendar; charset=utf-8")
        .header("content-disposition", 'attachment; filename="interview.ics"')
        .header("cache-control", "private, no-store");
      return reply.send(interviewIcs(i));
    },
  );

  app.post(
    "/interviews/:id/prep",
    {
      config: { rateLimit: { max: 10, timeWindow: "1 hour" } },
      schema: {
        tags: ["interviews"],
        description:
          "Prepares (or prepares again) the brief and likely questions. The brief uses only the vacancy; answer points cite confirmed facts. Replaces earlier practice.",
        params: z.object({ id: z.uuid() }),
        response: { 200: z.object({ interview: InterviewOut }) },
      },
    },
    async (request) => ({ interview: out(await generatePrep(currentUser(request).id, request.params.id).catch(fail)) }),
  );

  app.post(
    "/interviews/:id/practice",
    {
      config: { rateLimit: { max: 60, timeWindow: "1 hour" } },
      schema: {
        tags: ["interviews"],
        description: "Feedback on a practice answer to one of the prepared questions. The last three attempts per question are kept.",
        params: z.object({ id: z.uuid() }),
        body: z.object({ questionId: z.string().max(100), answer: z.string().min(1).max(5000) }),
        response: { 200: z.object({ feedback: Feedback, practiced: z.number(), total: z.number() }) },
      },
    },
    async (request) => practice(currentUser(request).id, request.params.id, request.body.questionId, request.body.answer).catch(fail),
  );
};
