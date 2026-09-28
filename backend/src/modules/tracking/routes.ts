import { eq } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { db } from "../../db/client.js";
import { applications } from "../../db/schema.js";
import { ApiError } from "../../http/errors.js";
import { currentUser, requireUser } from "../../http/security.js";
import { recordEvent } from "../events/service.js";
import { ApplicationError, getApplication, setStatus } from "../applications/service.js";
import { answerCheckIn, followUp, markFollowUpSent, sendFollowUpFromGmail, updateFollowUpDraft } from "./follow-ups.js";

const Draft = z.object({ subject: z.string().max(300).nullable(), body: z.string().min(1).max(5000) });
const FollowUpOut = z.object({ draft: Draft, due: z.boolean(), sentAt: z.string().nullable(), canSendFromMailbox: z.boolean() });
const Offer = z.object({
  salary: z.number().int().min(0).max(10_000_000_000).nullable(),
  currency: z.enum(["UZS", "USD", "EUR", "RUB"]),
  period: z.enum(["month", "hour", "day", "week", "year", "project"]),
  gross: z.boolean().nullable(),
  startDate: z.iso.date().nullable(),
  deadline: z.iso.date().nullable(),
  notes: z.string().max(2000).nullable(),
});

function fail(err: unknown): never {
  if (err instanceof ApplicationError) throw new ApiError(err.status, err.code, err.message);
  throw err;
}

export const trackingRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook("preHandler", requireUser);

  app.get(
    "/applications/:id/follow-up",
    {
      schema: {
        tags: ["tracking"],
        description: "A polite follow-up for a sent application (created on first request). `due` is true after 7 days without a reply.",
        params: z.object({ id: z.uuid() }),
        response: { 200: FollowUpOut },
      },
    },
    async (request) => followUp(currentUser(request).id, request.params.id).catch(fail),
  );

  app.put(
    "/applications/:id/follow-up",
    {
      schema: { tags: ["tracking"], params: z.object({ id: z.uuid() }), body: Draft, response: { 200: FollowUpOut } },
    },
    async (request) => {
      const user = currentUser(request);
      await updateFollowUpDraft(user.id, request.params.id, request.body).catch(fail);
      return followUp(user.id, request.params.id);
    },
  );

  app.post(
    "/applications/:id/follow-up/send",
    {
      config: { rateLimit: { max: 20, timeWindow: "1 hour" } },
      schema: {
        tags: ["tracking"],
        description:
          "Sends the follow-up from the candidate's Gmail in the original thread (email applications sent from Gmail only). Otherwise 409: the candidate sends it and calls /follow-up/sent.",
        params: z.object({ id: z.uuid() }),
        response: { 200: FollowUpOut },
      },
    },
    async (request) => {
      const user = currentUser(request);
      const result = await sendFollowUpFromGmail(user.id, request.params.id).catch(fail);
      if (result === "unavailable") throw new ApiError(409, "send_yourself", "Send this follow-up yourself, then mark it sent");
      if (result === "failed") throw new ApiError(502, "send_failed", "Gmail did not accept the message. Try again or send it yourself.");
      return followUp(user.id, request.params.id);
    },
  );

  app.post(
    "/applications/:id/follow-up/sent",
    { schema: { tags: ["tracking"], params: z.object({ id: z.uuid() }), response: { 200: FollowUpOut } } },
    async (request) => {
      const user = currentUser(request);
      await markFollowUpSent(user.id, request.params.id, "candidate").catch(fail);
      return followUp(user.id, request.params.id);
    },
  );

  app.post(
    "/applications/:id/check-in",
    {
      schema: {
        tags: ["tracking"],
        description: 'The candidate\'s answer to "Any reply?": responded, interview, rejected, or waiting (prepares a follow-up).',
        params: z.object({ id: z.uuid() }),
        body: z.object({ answer: z.enum(["responded", "interview", "rejected", "waiting"]) }),
        response: { 200: z.object({ result: z.enum(["updated", "draft_ready"]) }) },
      },
    },
    async (request) => ({ result: await answerCheckIn(currentUser(request).id, request.params.id, request.body.answer).catch(fail) }),
  );

  app.put(
    "/applications/:id/offer",
    {
      schema: {
        tags: ["tracking"],
        description: "Records the offer's details for comparison (GET /offers). Moves the application to Offer when that is a valid step.",
        params: z.object({ id: z.uuid() }),
        body: Offer,
      },
    },
    async (request, reply) => {
      const user = currentUser(request);
      const a = await getApplication(user.id, request.params.id).catch(fail);
      if (a.status !== "offer") await setStatus(user.id, a.id, "offer").catch(fail);
      await db.update(applications).set({ offer: request.body, updatedAt: new Date() }).where(eq(applications.id, a.id));
      await recordEvent({
        userId: user.id,
        actor: "candidate",
        type: "application.offer_recorded",
        entityType: "application",
        entityId: a.id,
      });
      return reply.status(204).send();
    },
  );
};
