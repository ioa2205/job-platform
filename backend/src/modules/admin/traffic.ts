import { lt } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { db } from "../../db/client.js";
import { pageViews } from "../../db/schema.js";

export const PageCategory = z.enum([
  "home",
  "pricing",
  "privacy",
  "signup",
  "login",
  "onboarding",
  "today",
  "jobs",
  "applications",
  "interviews",
  "profile",
  "settings",
  "other",
]);

export const trafficRoutes: FastifyPluginAsyncZod = async (app) => {
  app.post(
    "/page-view",
    {
      config: { rateLimit: { max: 60, timeWindow: "1 minute" } },
      schema: {
        tags: ["analytics"],
        body: z.object({ id: z.uuid(), sessionId: z.uuid(), page: PageCategory }).strict(),
        response: { 202: z.object({ accepted: z.boolean() }) },
      },
    },
    async (request, reply) => {
      const ignored =
        request.auth?.user.role === "admin" ||
        request.headers.dnt === "1" ||
        request.headers["sec-gpc"] === "1" ||
        /bot|crawler|spider|headless/i.test(request.headers["user-agent"] ?? "");
      if (!ignored) {
        await db
          .insert(pageViews)
          .values({ ...request.body, userId: request.auth?.user.id ?? null })
          .onConflictDoNothing();
      }
      return reply.status(202).send({ accepted: !ignored });
    },
  );
};

export async function purgeOldTraffic() {
  await db.delete(pageViews).where(lt(pageViews.createdAt, new Date(Date.now() - 90 * 86_400_000)));
}
