import { and, eq } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { db } from "../../db/client.js";
import { dailyPlanChoices, dailyPlanSettings } from "../../db/schema.js";
import { ApiError } from "../../http/errors.js";
import { currentUser, requireUser } from "../../http/security.js";
import { recordEvent } from "../events/service.js";
import { dailyPlan } from "./service.js";

const Action = z.object({
  id: z.string(),
  revision: z.string(),
  kind: z.enum(["interview", "deadline", "attention", "review", "follow_up", "clarify", "discover"]),
  title: z.string(),
  reason: z.string(),
  minutes: z.number(),
  destination: z.string(),
  readiness: z.enum(["ready", "needs_you", "handoff"]),
  urgent: z.boolean(),
  priority: z.number(),
  dueAt: z.string().nullable(),
});
const Plan = z.object({
  version: z.string(),
  localDate: z.string(),
  timezone: z.string(),
  budget: z.number(),
  paused: z.boolean(),
  primary: z.array(Action),
  urgentOverflow: z.array(Action),
  hidden: z.array(Action),
  estimatedMinutes: z.number(),
});
export const planningRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook("preHandler", requireUser);
  app.get("/daily-plan", { schema: { tags: ["insights"], response: { 200: Plan } } }, async (request) =>
    dailyPlan(currentUser(request).id),
  );
  app.put(
    "/daily-plan/settings",
    {
      schema: {
        tags: ["insights"],
        body: z
          .object({
            budget: z.union([z.literal(5), z.literal(15), z.literal(30)]),
            timezone: z
              .string()
              .max(100)
              .refine((v) => {
                try {
                  new Intl.DateTimeFormat("en", { timeZone: v });
                  return true;
                } catch {
                  return false;
                }
              })
              .optional(),
          })
          .strict(),
        response: { 200: Plan },
      },
    },
    async (request) => {
      const userId = currentUser(request).id;
      await db
        .insert(dailyPlanSettings)
        .values({ userId, ...request.body })
        .onConflictDoUpdate({ target: dailyPlanSettings.userId, set: { ...request.body, updatedAt: new Date() } });
      await recordEvent({ userId, actor: "candidate", type: "plan.budget_changed", data: { budget: request.body.budget } });
      return dailyPlan(userId);
    },
  );
  app.post(
    "/daily-plan/choice",
    {
      schema: {
        tags: ["insights"],
        body: z
          .object({
            actionKey: z.string().max(150),
            revision: z.string().max(200),
            choice: z.enum(["snooze", "dismiss", "restore"]),
            until: z.iso.datetime().optional(),
          })
          .strict(),
        response: { 200: Plan },
      },
    },
    async (request) => {
      const userId = currentUser(request).id;
      const { actionKey, revision, choice } = request.body;
      const plan = await dailyPlan(userId);
      if (!plan.all.some((a) => a.id === actionKey && a.revision === revision))
        throw new ApiError(409, "plan_action_stale", "This action has changed. Refresh your plan.");
      if (choice === "restore")
        await db.delete(dailyPlanChoices).where(and(eq(dailyPlanChoices.userId, userId), eq(dailyPlanChoices.actionKey, actionKey)));
      else {
        const until = choice === "snooze" && request.body.until ? new Date(request.body.until) : null;
        if (choice === "snooze" && (!until || until <= new Date() || until.getTime() > Date.now() + 30 * 86400000))
          throw new ApiError(400, "invalid_snooze", "Choose a time within the next 30 days");
        await db
          .insert(dailyPlanChoices)
          .values({ userId, actionKey, revision, choice, until })
          .onConflictDoUpdate({
            target: [dailyPlanChoices.userId, dailyPlanChoices.actionKey],
            set: { revision, choice, until, createdAt: new Date() },
          });
      }
      await recordEvent({
        userId,
        actor: "candidate",
        type: `plan.${choice}`,
        data: { kind: plan.all.find((a) => a.id === actionKey)?.kind },
      });
      return dailyPlan(userId);
    },
  );
};
