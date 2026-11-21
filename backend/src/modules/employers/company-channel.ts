/**
 * Connecting a company's own Telegram channel (HIRING_PLAN.md H11 step 3, D15).
 *
 * Only a verified company, only an owner, and only when both checks pass at connection time:
 * - our bot is an administrator of the channel and may post there (`getChatMember` for the bot);
 * - the connecting member's own Telegram account (linked through a Telegram sign-in, never typed) is the channel's
 *   creator or an administrator (`getChatMember` for that account).
 * So nobody can make us post into a channel that isn't theirs. The company may disconnect at any time; posting itself
 * lives with the jobs channel code (`jobs-channel.ts`).
 */
import { eq } from "drizzle-orm";
import { db } from "../../db/client.js";
import { companies, users, type CompanyChannel } from "../../db/schema.js";
import { ApiError } from "../../http/errors.js";
import { logger } from "../../logger.js";
import { botApi } from "../notifications/telegram.js";
import type { Company } from "./access.js";

export type ChatInfo = { id: number; type: string; title: string | null };
export type MemberInfo = { status: string; canPost: boolean };

/** What connecting needs from Telegram; tests replace it with a fake. */
export type ChannelAdminTransport = {
  /** The chat behind an @username, or null when Telegram doesn't know it. */
  chat(username: string): Promise<ChatInfo | null>;
  /** A user's status in a chat; `canPost` is the administrator right to post in a channel. */
  member(chatId: number, userId: number): Promise<MemberInfo>;
  botId(): Promise<number>;
};

const botTransport = (): ChannelAdminTransport | null => {
  const bot = botApi();
  if (!bot) return null;
  let me: number | null = null;
  return {
    async chat(username) {
      try {
        const chat = await bot.getChat(username);
        return { id: chat.id, type: chat.type, title: "title" in chat ? (chat.title ?? null) : null };
      } catch {
        return null;
      }
    },
    async member(chatId, userId) {
      const m = await bot.getChatMember(chatId, userId);
      return { status: m.status, canPost: m.status === "creator" || (m.status === "administrator" && !!m.can_post_messages) };
    },
    async botId() {
      return (me ??= (await bot.getMe()).id);
    },
  };
};

let override: ChannelAdminTransport | null = null;
/** Tests only: `null` restores the bot. */
export function setChannelAdminTransport(transport: ChannelAdminTransport | null): void {
  override = transport;
}
const transport = () => override ?? botTransport();

/** "@name", "name", "t.me/name" or "https://t.me/name": Telegram's public usernames are 5–32 letters, digits, "_". */
export function channelUsername(value: string): string | null {
  const match = /^(?:https?:\/\/)?(?:t\.me\/|telegram\.me\/)?@?([A-Za-z][A-Za-z0-9_]{3,30}[A-Za-z0-9])\/?$/.exec(value.trim());
  return match ? `@${match[1]}` : null;
}

const refuse = (status: number, code: string, message: string) => new ApiError(status, code, message);

/**
 * Connects (or replaces) the company's channel after checking both rights. Codes: `not_verified`,
 * `telegram_not_linked` (the member has no Telegram sign-in), `invalid_channel`, `channel_not_found`,
 * `not_a_channel`, `bot_not_admin`, `bot_cannot_post`, `not_channel_admin`, `telegram_unavailable`.
 */
export async function connectChannel(company: Company, memberId: string, input: string): Promise<CompanyChannel> {
  if (company.verification !== "verified") {
    throw refuse(409, "not_verified", "Only a verified company can connect its own channel");
  }
  const username = channelUsername(input);
  if (!username) throw refuse(400, "invalid_channel", "Enter the channel's public @username");
  const member = await db.query.users.findFirst({ where: eq(users.id, memberId), columns: { telegramId: true } });
  if (!member?.telegramId) {
    throw refuse(409, "telegram_not_linked", "Sign in with Telegram once so we can check you administer the channel");
  }
  const tg = transport();
  if (!tg) throw refuse(503, "telegram_unavailable", "Telegram is not available right now");
  let chat: ChatInfo | null;
  let bot: MemberInfo;
  let person: MemberInfo;
  try {
    chat = await tg.chat(username);
    if (!chat) throw refuse(404, "channel_not_found", "Telegram doesn't know this channel");
    if (chat.type !== "channel") throw refuse(409, "not_a_channel", "This is not a channel");
    bot = await tg.member(chat.id, await tg.botId());
    person = await tg
      .member(chat.id, member.telegramId)
      .catch((): MemberInfo => ({ status: "left", canPost: false }));
  } catch (error) {
    if (error instanceof ApiError) throw error;
    logger.warn({ err: error instanceof Error ? error.message : error, companyId: company.id }, "Telegram channel check failed");
    throw refuse(503, "telegram_unavailable", "Telegram is not available right now");
  }
  if (bot.status !== "administrator" && bot.status !== "creator") {
    throw refuse(409, "bot_not_admin", "Add the bot to the channel as an administrator first");
  }
  if (!bot.canPost) throw refuse(409, "bot_cannot_post", "Allow the bot to post messages in the channel");
  if (person.status !== "creator" && person.status !== "administrator") {
    throw refuse(403, "not_channel_admin", "Your Telegram account must be an administrator of this channel");
  }
  const channel: CompanyChannel = {
    username,
    chatId: chat.id,
    title: chat.title,
    connectedBy: memberId,
    connectedAt: new Date().toISOString(),
    lastError: null,
    lastErrorAt: null,
  };
  await db.update(companies).set({ telegramChannel: channel, updatedAt: new Date() }).where(eq(companies.id, company.id));
  return channel;
}

/** Disconnects the channel. Messages already posted stay where they are (they are the company's). */
export async function disconnectChannel(companyId: string): Promise<boolean> {
  const [row] = await db
    .update(companies)
    .set({ telegramChannel: null, updatedAt: new Date() })
    .where(eq(companies.id, companyId))
    .returning({ id: companies.id });
  return !!row;
}

/** What members see of the connection: never the member who connected it or the chat id. */
export function channelOut(channel: CompanyChannel | null) {
  return channel
    ? {
        username: channel.username,
        title: channel.title,
        connectedAt: channel.connectedAt,
        lastError: channel.lastError,
        lastErrorAt: channel.lastErrorAt,
      }
    : null;
}
