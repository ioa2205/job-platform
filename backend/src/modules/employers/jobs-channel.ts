/**
 * The optional Telegram channel of verified vacancies (EMPLOYER_ADMIN_PLAN.md M7 step 4, owner decision 9.7).
 *
 * Only when `TELEGRAM_JOBS_CHANNEL` is set and a bot token exists: when a verified company's posting first goes live,
 * the bot sends one message to the channel and stores its id in `postings.channelMessageId`; when the posting closes,
 * the message is edited to say so. When an admin takes the vacancy down, suspends the company or the company is no
 * longer verified, the message is withdrawn (deleted, or marked closed if Telegram refuses) and never posted again,
 * so the channel never vouches for something we no longer stand behind. All of this is best effort: a Telegram
 * failure is logged and never undoes the posting.
 * Only the vacancy's public fields go out (the same as the public page), never contacts or apply methods.
 */
import { and, eq, gte, inArray, isNull } from "drizzle-orm";
import { InlineKeyboard } from "grammy";
import { config } from "../../config.js";
import { db } from "../../db/client.js";
import { companies, postings, vacancies, type Locale } from "../../db/schema.js";
import { t } from "../../i18n.js";
import { logger } from "../../logger.js";
import { botApi, escapeHtml, formatSalary } from "../notifications/telegram.js";

/** What the module needs from Telegram; tests replace it with a fake. */
export type JobsChannelTransport = {
  send(chat: string, html: string, button: { text: string; url: string } | null): Promise<number>;
  edit(chat: string, messageId: number, html: string): Promise<void>;
  remove(chat: string, messageId: number): Promise<void>;
};

const botTransport = (): JobsChannelTransport | null => {
  const bot = botApi();
  if (!bot) return null;
  const opts = { parse_mode: "HTML" as const, link_preview_options: { is_disabled: true } };
  return {
    async send(chat, html, button) {
      const message = await bot.sendMessage(chat, html, {
        ...opts,
        reply_markup: button ? new InlineKeyboard().url(button.text, button.url) : undefined,
      });
      return message.message_id;
    },
    async edit(chat, messageId, html) {
      await bot.editMessageText(chat, messageId, html, opts);
    },
    async remove(chat, messageId) {
      await bot.deleteMessage(chat, messageId);
    },
  };
};

let override: JobsChannelTransport | null = null;
/** Tests only: `null` restores the bot. */
export function setJobsChannelTransport(transport: JobsChannelTransport | null): void {
  override = transport;
}
const transport = () => override ?? botTransport();

/** The channel speaks the market's main language. */
const LOCALE: Locale = "uz";
export const DESCRIPTION_LIMIT = 600;
/** Marks a message being sent, so two publications at once cannot both post. Never a real Telegram message id. */
const SENDING = 0;
/** The message was withdrawn: never edited or posted again. */
export const WITHDRAWN = -1;

/** "@name" or "-100…" from the configuration; the bare lower-case handle is what collection sources store. */
export function jobsChannelHandle(): string | null {
  const c = config.TELEGRAM_JOBS_CHANNEL;
  return c.startsWith("@") ? c.slice(1).toLowerCase() : null;
}

type VacancyRow = typeof vacancies.$inferSelect;

export function channelText(v: VacancyRow, companyName: string, closed = false): string {
  const lines: string[] = [];
  if (closed) lines.push(`<b>${escapeHtml(t(LOCALE, "jobs_channel_closed"))}</b>`, "");
  lines.push(`<b>${escapeHtml(v.title)}</b>`);
  lines.push(`${escapeHtml(companyName)} · ✓ ${escapeHtml(t(LOCALE, "jobs_channel_verified"))}`);
  lines.push(`💰 ${escapeHtml(formatSalary(v, LOCALE))}`);
  const place = [v.locationText ?? v.city, v.workFormat ? t(LOCALE, `jobs_channel_format.${v.workFormat}`) : null].filter(Boolean);
  if (place.length) lines.push(`📍 ${escapeHtml(place.join(" · "))}`);
  const description = v.description.trim();
  const short = description.length > DESCRIPTION_LIMIT ? `${description.slice(0, DESCRIPTION_LIMIT).trimEnd()}…` : description;
  if (short) lines.push("", escapeHtml(short));
  return lines.join("\n");
}

/** What a withdrawn message says when it cannot be deleted: no company, no badge, no link. */
export function withdrawnText(v: Pick<VacancyRow, "title">): string {
  return `<b>${escapeHtml(t(LOCALE, "jobs_channel_withdrawn"))}</b>

${escapeHtml(v.title)}`;
}

const publicLink = (vacancyId: string) =>
  config.WEB_APP_URL.startsWith("https://") ? `${config.WEB_APP_URL}/v/${vacancyId}` : null;

/**
 * Posts a live posting of a verified, active company once. Safe to call after every publication: a posting that
 * already has a message (or is being sent) is skipped.
 */
export async function postToJobsChannel(postingId: string): Promise<boolean> {
  const chat = config.TELEGRAM_JOBS_CHANNEL;
  const tg = chat ? transport() : null;
  if (!chat || !tg) return false;
  const [row] = await db
    .select({ posting: postings, company: companies, vacancy: vacancies })
    .from(postings)
    .innerJoin(companies, eq(companies.id, postings.companyId))
    .innerJoin(vacancies, eq(vacancies.id, postings.vacancyId))
    .where(eq(postings.id, postingId));
  if (
    !row ||
    row.posting.status !== "published" ||
    row.posting.channelMessageId !== null ||
    row.company.verification !== "verified" ||
    row.company.suspendedAt ||
    row.vacancy.status !== "active"
  )
    return false;
  const [claimed] = await db
    .update(postings)
    .set({ channelMessageId: SENDING })
    .where(and(eq(postings.id, postingId), isNull(postings.channelMessageId)))
    .returning({ id: postings.id });
  if (!claimed) return false;
  try {
    const link = publicLink(row.vacancy.id);
    const messageId = await tg.send(
      chat,
      channelText(row.vacancy, row.company.name),
      link ? { text: t(LOCALE, "jobs_channel_apply"), url: link } : null,
    );
    // Kept only if nothing withdrew the posting while the message was on its way; otherwise it comes straight down.
    const [kept] = await db
      .update(postings)
      .set({ channelMessageId: messageId })
      .where(and(eq(postings.id, postingId), eq(postings.channelMessageId, SENDING)))
      .returning({ id: postings.id });
    if (!kept) {
      await tg.remove(chat, messageId).catch((err: unknown) => {
        logger.warn({ err: err instanceof Error ? err.message : err, postingId }, "Could not remove a withdrawn jobs channel message");
      });
      return false;
    }
    return true;
  } catch (err) {
    // Released, so the next publication of this posting (an edit, a resume) tries again.
    await db
      .update(postings)
      .set({ channelMessageId: null })
      .where(and(eq(postings.id, postingId), eq(postings.channelMessageId, SENDING)));
    logger.warn({ err: err instanceof Error ? err.message : err, postingId }, "Could not post a vacancy to the jobs channel");
    return false;
  }
}

/** Edits the channel message of postings that closed so readers know. Best effort; failures are logged. */
export async function markJobsChannelClosed(postingIds: string[]): Promise<void> {
  const chat = config.TELEGRAM_JOBS_CHANNEL;
  const tg = chat ? transport() : null;
  if (!chat || !tg) return;
  for (const postingId of postingIds) {
    try {
      const [row] = await db
        .select({ messageId: postings.channelMessageId, company: companies.name, vacancy: vacancies })
        .from(postings)
        .innerJoin(companies, eq(companies.id, postings.companyId))
        .innerJoin(vacancies, eq(vacancies.id, postings.vacancyId))
        .where(eq(postings.id, postingId));
      if (!row?.messageId || row.messageId <= 0) continue;
      await tg.edit(chat, row.messageId, channelText(row.vacancy, row.company, true));
    } catch (err) {
      logger.warn({ err: err instanceof Error ? err.message : err, postingId }, "Could not mark a jobs channel message closed");
    }
  }
}

/**
 * Withdraws the channel messages of these postings (or of every posting of a company): deleted, or marked closed when
 * Telegram refuses the deletion. Used for takedowns, suspensions and lost verification.
 */
export async function withdrawFromJobsChannel(target: { postingIds: string[] } | { companyId: string }): Promise<void> {
  const chat = config.TELEGRAM_JOBS_CHANNEL;
  const tg = chat ? transport() : null;
  if (!chat || !tg) return;
  if ("postingIds" in target && !target.postingIds.length) return;
  const rows = await db
    .select({ id: postings.id, messageId: postings.channelMessageId, vacancy: vacancies })
    .from(postings)
    .innerJoin(vacancies, eq(vacancies.id, postings.vacancyId))
    .where(
      and(
        "postingIds" in target ? inArray(postings.id, target.postingIds) : eq(postings.companyId, target.companyId),
        // 0 = being sent right now: marking it withdrawn makes the sender take its message down again.
        gte(postings.channelMessageId, SENDING),
      ),
    );
  for (const row of rows) {
    const messageId = row.messageId!;
    try {
      if (messageId > SENDING) {
        try {
          await tg.remove(chat, messageId);
        } catch {
          // Telegram refused the deletion: leave nothing that names the company or vouches for it.
          await tg.edit(chat, messageId, withdrawnText(row.vacancy));
        }
      }
      await db
        .update(postings)
        .set({ channelMessageId: WITHDRAWN })
        .where(and(eq(postings.id, row.id), eq(postings.channelMessageId, messageId)));
    } catch (err) {
      logger.warn({ err: err instanceof Error ? err.message : err, postingId: row.id }, "Could not withdraw a jobs channel message");
    }
  }
}
