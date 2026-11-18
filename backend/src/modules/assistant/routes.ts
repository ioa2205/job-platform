import { eq } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { db } from "../../db/client.js";
import { users } from "../../db/schema.js";
import { ApiError } from "../../http/errors.js";
import { currentUser, requireUser } from "../../http/security.js";
import { recordEvent } from "../events/service.js";
import { automaticToday, autopilotProgress, AssistantError, channelStates, getSettings, updateSettings } from "./service.js";

const Channel = z.enum(["platform", "email", "hh", "telegram", "form", "url", "phone"]);
const Level = z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]);
const Rules = z.object({
  minScore: z.number().int().min(50).max(100),
  salaryMin: z.number().int().min(0).max(10_000_000_000).nullable(),
  allowUnknownSalary: z.boolean(),
});

const AssistantOut = z.object({
  paused: z.boolean(),
  testMode: z.boolean(),
  channels: z.array(
    z.object({
      channel: Channel,
      chosen: Level,
      max: Level,
      effective: Level,
      lock: z.string().nullable(),
    }),
  ),
  autopilot: z.object({ unlocked: z.boolean(), reviewed: z.number(), required: z.number(), rules: Rules }),
  limits: z.object({ dailyLimit: z.number(), usedToday: z.number(), undoMinutes: z.number(), repeatEmployerDays: z.number() }),
});

async function view(userId: string, paused: boolean) {
  const settings = await getSettings(userId);
  const [channels, progress, usedToday] = await Promise.all([
    channelStates(userId, settings),
    autopilotProgress(userId),
    automaticToday(userId),
  ]);
  return {
    paused,
    testMode: settings.testMode,
    channels,
    autopilot: { ...progress, rules: settings.autopilot },
    limits: {
      dailyLimit: settings.dailyLimit,
      usedToday,
      undoMinutes: settings.undoMinutes,
      repeatEmployerDays: settings.repeatEmployerDays,
    },
  };
}

export const assistantRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook("preHandler", requireUser);

  app.get(
    "/assistant",
    {
      schema: {
        tags: ["assistant"],
        description:
          "How much the assistant does on its own: level per channel (0 Suggest, 1 Prepare, 2 Send on approval, 3 Autopilot), what is locked and why, Autopilot unlock progress, limits and test mode.",
        response: { 200: AssistantOut },
      },
    },
    async (request) => {
      const user = currentUser(request);
      return view(user.id, user.paused);
    },
  );

  app.put(
    "/assistant",
    {
      schema: {
        tags: ["assistant"],
        description:
          "Change levels, Autopilot rules, limits or test mode. Levels above a channel's maximum and Autopilot before it unlocks are refused (409).",
        body: z.object({
          levels: z.partialRecord(Channel, Level).optional(),
          autopilot: Rules.partial().optional(),
          dailyLimit: z.number().int().min(1).max(50).optional(),
          undoMinutes: z.number().int().min(1).max(60).optional(),
          testMode: z.boolean().optional(),
          // Guardrail: candidates can shorten the window, within limits.
          repeatEmployerDays: z.number().int().min(14).max(365).optional(),
        }),
        response: { 200: AssistantOut },
      },
    },
    async (request) => {
      const user = currentUser(request);
      try {
        await updateSettings(user.id, request.body);
      } catch (err) {
        if (err instanceof AssistantError) throw new ApiError(409, err.code, err.message, err.details);
        throw err;
      }
      await recordEvent({
        userId: user.id,
        actor: "candidate",
        type: "assistant.settings_changed",
        data: { changed: Object.keys(request.body) },
      });
      return view(user.id, user.paused);
    },
  );

  app.post(
    "/assistant/pause",
    {
      schema: {
        tags: ["assistant"],
        description: "One-tap pause for everything: no alerts, no preparing, nothing sent. Approved applications wait.",
        body: z.object({ paused: z.boolean() }),
        response: { 200: AssistantOut },
      },
    },
    async (request) => {
      const user = currentUser(request);
      const { paused } = request.body;
      if (paused !== user.paused) {
        await db.update(users).set({ paused, updatedAt: new Date() }).where(eq(users.id, user.id));
        await recordEvent({
          userId: user.id,
          actor: "candidate",
          type: paused ? "assistant.paused" : "assistant.resumed",
          data: { via: "web" },
        });
      }
      return view(user.id, paused);
    },
  );
};
