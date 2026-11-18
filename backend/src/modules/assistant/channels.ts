/**
 * What each application channel can do (PLAN.md → Application channels). A level above a channel's maximum
 * is locked, with a reason the candidate can understand. Automatic sending (levels 2–3) also needs a sender
 * for the channel (see applications/senders.ts), and some senders need a connected account.
 */
import type { ApplicationChannel, AssistantLevel } from "../../db/schema.js";

export type LockReason =
  // Sending from the candidate's own Telegram account risks the account (PLAN.md → Decisions 2).
  | "account_safety"
  // HH.uz applications need HeadHunter's approval for the API.
  | "awaiting_hh_approval"
  // Forms and websites: the browser assistant comes later.
  | "coming_later"
  // Phone-only: the candidate has to call.
  | "needs_you"
  // Email: connect Gmail (or Outlook later) first.
  | "connect_mailbox"
  // The channel is failing and dropped back to Prepare for a while.
  | "channel_degraded";

export const ALL_CHANNELS: ApplicationChannel[] = ["platform", "email", "hh", "telegram", "form", "url", "phone"];

export type ChannelLimits = {
  maxLevel: AssistantLevel;
  lock: LockReason | null;
  dailyCap: number;
  // The lowest level the candidate can choose. The platform channel has no "send it yourself" path, so it starts at
  // Send on approval.
  minLevel?: AssistantLevel;
};

export const CHANNEL_LIMITS: Record<ApplicationChannel, ChannelLimits> = {
  // Delivered to the employer's inbox on the platform (EMPLOYER_ADMIN_PLAN.md M5), only while EMPLOYER_SIDE is on.
  platform: { maxLevel: 3, lock: null, dailyCap: 25, minLevel: 2 },
  email: { maxLevel: 3, lock: null, dailyCap: 25 },
  hh: { maxLevel: 1, lock: "awaiting_hh_approval", dailyCap: 25 },
  telegram: { maxLevel: 1, lock: "account_safety", dailyCap: 25 },
  form: { maxLevel: 1, lock: "coming_later", dailyCap: 25 },
  url: { maxLevel: 1, lock: "coming_later", dailyCap: 25 },
  phone: { maxLevel: 1, lock: "needs_you", dailyCap: 25 },
};

/** Send on approval, the default level (PLAN.md), capped by what the channel supports. */
export const DEFAULT_LEVEL: AssistantLevel = 2;

/** Prepared applications the candidate must review before Autopilot unlocks. */
export const AUTOPILOT_UNLOCK_REVIEWS = 5;
