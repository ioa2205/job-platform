/**
 * Automatic senders, one per channel that supports sending for the candidate. A sender reports honestly:
 * sent (with evidence), failed, or unknown ("unconfirmed") when the request may have reached the channel.
 * Channels without a sender stay at Prepare.
 */
import type { ApplicationChannel, ApplicationEvidence, users, vacancies } from "../../db/schema.js";
import type { LockReason } from "../assistant/channels.js";
import { googleConfigured } from "../connections/google.js";
import { employerSideRunning } from "../employers/flag.js";
import { gmailSender } from "./email-sender.js";
import { platformSender } from "./platform-sender.js";
import type { ApplicationRow } from "./service.js";

export type SendContext = {
  user: typeof users.$inferSelect;
  vacancy: typeof vacancies.$inferSelect;
  cvPdf: Buffer;
  cvFilename: string;
};

export type SendResult =
  | { ok: true; evidence: Pick<ApplicationEvidence, "kind" | "details"> }
  | {
      ok: false;
      code: string;
      message: string;
      // The request may have reached the channel: never resend automatically.
      unconfirmed?: boolean;
      // The channel itself is failing (counts towards dropping it back to Prepare), not this candidate's setup.
      channelFault: boolean;
    };

export interface ChannelSender {
  readonly channel: ApplicationChannel;
  /** Whether this candidate can send on the channel now (for example, a mailbox is connected). */
  available(userId: string): Promise<{ ok: true } | { ok: false; reason: LockReason }>;
  send(app: ApplicationRow, ctx: SendContext): Promise<SendResult>;
}

const senders = new Map<ApplicationChannel, ChannelSender>();
// Email goes out from the candidate's Gmail once the owner has registered the Google app.
if (googleConfigured()) senders.set("email", gmailSender);

export function registerSender(sender: ChannelSender): void {
  senders.set(sender.channel, sender);
}

export function unregisterSender(channel: ApplicationChannel): void {
  senders.delete(channel);
}

export function senderFor(channel: ApplicationChannel): ChannelSender | null {
  // The platform channel exists only while the employer side runs (`admins` or `on`, EMPLOYER_ADMIN_PLAN.md 4.7); in
  // `admins` mode only admin accounts can see a company's vacancy, so only they can apply to one. The flag is read at
  // call time, so turning it off stops every send in progress on this channel.
  if (channel === "platform") return employerSideRunning() ? (senders.get(channel) ?? platformSender) : null;
  return senders.get(channel) ?? null;
}
