/**
 * The candidate's automation settings and what they allow right now: the chosen level per channel, capped by
 * what the channel supports, the candidate's connected accounts, channel health, and the Autopilot unlock.
 */
import { and, eq, gte, inArray, sql } from "drizzle-orm";
import { config } from "../../config.js";
import { db } from "../../db/client.js";
import {
  applications,
  assistantSettings,
  DEFAULT_AUTOPILOT,
  type ApplicationChannel,
  type ApplicationStatus,
  type AssistantLevel,
  type AutopilotRules,
} from "../../db/schema.js";
import { senderFor } from "../applications/senders.js";
import { ALL_CHANNELS, AUTOPILOT_UNLOCK_REVIEWS, CHANNEL_LIMITS, DEFAULT_LEVEL, type LockReason } from "./channels.js";
import { isDegraded } from "./health.js";
import { employerSideEnabledFor } from "../employers/flag.js";

export type Settings = {
  levels: Partial<Record<ApplicationChannel, AssistantLevel>>;
  autopilot: AutopilotRules;
  dailyLimit: number;
  undoMinutes: number;
  testMode: boolean;
  repeatEmployerDays: number;
};

export const DEFAULT_SETTINGS: Settings = {
  levels: {},
  autopilot: DEFAULT_AUTOPILOT,
  dailyLimit: 10,
  undoMinutes: 10,
  testMode: false,
  repeatEmployerDays: 60,
};

export class AssistantError extends Error {
  constructor(
    readonly code: "level_not_available" | "autopilot_locked",
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

export async function getSettings(userId: string): Promise<Settings> {
  const row = await db.query.assistantSettings.findFirst({ where: eq(assistantSettings.userId, userId) });
  if (!row) return DEFAULT_SETTINGS;
  return {
    levels: row.levels,
    autopilot: { ...DEFAULT_AUTOPILOT, ...row.autopilot },
    dailyLimit: row.dailyLimit,
    undoMinutes: row.undoMinutes,
    testMode: row.testMode,
    repeatEmployerDays: row.repeatEmployerDays,
  };
}

// Statuses that show the candidate reviewed a prepared application and let it go (or recorded it in test mode).
const REVIEWED: ApplicationStatus[] = [
  "approved",
  "sending",
  "submitted",
  "submission_unconfirmed",
  "test_recorded",
  "viewed",
  "responded",
  "interview",
  "offer",
  "rejected",
  "no_response",
];

export async function autopilotProgress(userId: string): Promise<{ reviewed: number; required: number; unlocked: boolean }> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(applications)
    .where(and(eq(applications.userId, userId), eq(applications.origin, "candidate"), inArray(applications.status, REVIEWED)));
  const reviewed = row?.n ?? 0;
  return { reviewed, required: AUTOPILOT_UNLOCK_REVIEWS, unlocked: reviewed >= AUTOPILOT_UNLOCK_REVIEWS };
}

export type ChannelState = {
  channel: ApplicationChannel;
  // What the candidate chose.
  chosen: AssistantLevel;
  // The highest level possible for this candidate now.
  max: AssistantLevel;
  // What the assistant actually does: min(chosen, max), and no Autopilot before it unlocks.
  effective: AssistantLevel;
  // Why levels above `max` are locked.
  lock: LockReason | null;
};

export async function channelState(
  userId: string,
  channel: ApplicationChannel,
  settings?: Settings,
  unlocked?: boolean,
  now = new Date(),
): Promise<ChannelState> {
  const s = settings ?? (await getSettings(userId));
  const limits = CHANNEL_LIMITS[channel];
  let max = limits.maxLevel;
  let lock = limits.lock;
  if (max >= 2) {
    const sender = senderFor(channel);
    const available = sender ? await sender.available(userId) : ({ ok: false, reason: "coming_later" } as const);
    if (!available.ok) {
      max = 1;
      lock = available.reason;
    } else if (await isDegraded(channel, now)) {
      max = 1;
      lock = "channel_degraded";
    }
  }
  const chosen = Math.max(s.levels[channel] ?? Math.min(DEFAULT_LEVEL, limits.maxLevel), limits.minLevel ?? 0) as AssistantLevel;
  let effective = Math.min(chosen, max) as AssistantLevel;
  if (effective === 3 && !(unlocked ?? (await autopilotProgress(userId)).unlocked)) effective = 2;
  return { channel, chosen, max, effective, lock };
}

export async function channelStates(userId: string, settings?: Settings): Promise<ChannelState[]> {
  const s = settings ?? (await getSettings(userId));
  const { unlocked } = await autopilotProgress(userId);
  const channels = visibleChannels(await employerSideEnabledFor(userId));
  return Promise.all(channels.map((c) => channelState(userId, c, s, unlocked)));
}

/** Channels the candidate can see: the platform channel exists only while the employer side is open to them. */
export function visibleChannels(employerSide: boolean): ApplicationChannel[] {
  return ALL_CHANNELS.filter((c) => c !== "platform" || employerSide);
}

/** Midnight in the service timezone, as a Date. */
export function startOfLocalDay(now = new Date(), timeZone = config.TIMEZONE): Date {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  const elapsed = (Number(parts.hour) * 3600 + Number(parts.minute) * 60 + Number(parts.second)) * 1000 + now.getMilliseconds();
  return new Date(now.getTime() - elapsed);
}

const AUTOMATIC: ApplicationStatus[] = [
  "approved",
  "sending",
  "submitted",
  "submission_unconfirmed",
  "failed",
  "test_recorded",
  "viewed",
  "responded",
  "interview",
  "offer",
  "rejected",
  "no_response",
];

/** Applications scheduled for automatic sending today (local day), optionally on one channel. */
export async function automaticToday(userId: string, channel?: ApplicationChannel, now = new Date()): Promise<number> {
  const conditions = [
    eq(applications.userId, userId),
    gte(applications.sendAt, startOfLocalDay(now)),
    inArray(applications.status, AUTOMATIC),
  ];
  if (channel) conditions.push(eq(applications.channel, channel));
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(applications)
    .where(and(...conditions));
  return row?.n ?? 0;
}

export type SettingsPatch = Partial<Omit<Settings, "autopilot">> & { autopilot?: Partial<AutopilotRules> };

export async function updateSettings(userId: string, patch: SettingsPatch): Promise<Settings> {
  const current = await getSettings(userId);
  const levels = { ...current.levels };
  if (patch.levels) {
    const { unlocked } = await autopilotProgress(userId);
    for (const [channel, level] of Object.entries(patch.levels) as Array<[ApplicationChannel, AssistantLevel]>) {
      const limits = CHANNEL_LIMITS[channel];
      if (level > limits.maxLevel || level < (limits.minLevel ?? 0)) {
        throw new AssistantError("level_not_available", `This level is not available for ${channel}`, { channel, reason: limits.lock });
      }
      if (level === 3 && !unlocked) {
        throw new AssistantError("autopilot_locked", `Autopilot unlocks after you review ${AUTOPILOT_UNLOCK_REVIEWS} applications`, {
          channel,
        });
      }
      levels[channel] = level;
    }
  }
  const next: Settings = {
    levels,
    autopilot: { ...current.autopilot, ...patch.autopilot },
    dailyLimit: patch.dailyLimit ?? current.dailyLimit,
    undoMinutes: patch.undoMinutes ?? current.undoMinutes,
    testMode: patch.testMode ?? current.testMode,
    repeatEmployerDays: patch.repeatEmployerDays ?? current.repeatEmployerDays,
  };
  await db
    .insert(assistantSettings)
    .values({ userId, ...next })
    .onConflictDoUpdate({ target: assistantSettings.userId, set: { ...next, updatedAt: new Date() } });
  return next;
}
