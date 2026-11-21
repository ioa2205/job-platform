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
 *
 * HIRING_PLAN.md H11 adds the company's own channel (D15, connected in `company-channel.ts`) with the same rules: a
 * verified company's posting is posted there once when it goes live (`postings.companyChannelPost`, which keeps the
 * channel's id with the message), edited when it closes and withdrawn when we stop standing behind it. Failures are
 * recorded on the company (`telegramChannel.lastError`) so the Company page can show them.
 */
import { and, eq, isNull, sql } from "drizzle-orm";
import { InlineKeyboard } from "grammy";
import { config } from "../../config.js";
import { db } from "../../db/client.js";
import { companies, postings, vacancies, type CompanyChannelError, type Locale } from "../../db/schema.js";
import { t } from "../../i18n.js";
import { logger } from "../../logger.js";
import { botApi, escapeHtml, formatSalary } from "../notifications/telegram.js";
import { employerSidePublic } from "./flag.js";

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

export function channelText(v: VacancyRow, companyName: string, closed = false, locale: Locale = LOCALE): string {
  const lines: string[] = [];
  if (closed) lines.push(`<b>${escapeHtml(t(locale, "jobs_channel_closed"))}</b>`, "");
  lines.push(`<b>${escapeHtml(v.title)}</b>`);
  lines.push(`${escapeHtml(companyName)} · ✓ ${escapeHtml(t(locale, "jobs_channel_verified"))}`);
  lines.push(`💰 ${escapeHtml(formatSalary(v, locale))}`);
  const place = [v.locationText ?? v.city, v.workFormat ? t(locale, `jobs_channel_format.${v.workFormat}`) : null].filter(Boolean);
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

const publicLink = (vacancyId: string) => (config.WEB_APP_URL.startsWith("https://") ? `${config.WEB_APP_URL}/v/${vacancyId}` : null);

/**
 * Posts a live posting of a verified, active company once. Safe to call after every publication: a posting that
 * already has a message (or is being sent) is skipped.
 */
export async function postToJobsChannel(postingId: string): Promise<boolean> {
  // H11: the company's own channel is independent of the platform's (either may be missing or fail).
  await postToCompanyChannel(postingId);
  return postToPlatformChannel(postingId);
}

async function postToPlatformChannel(postingId: string): Promise<boolean> {
  // Public by nature: never during the admins-only preview.
  if (!employerSidePublic()) return false;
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
    .where(
      and(
        eq(postings.id, postingId),
        isNull(postings.channelMessageId),
        eq(postings.status, "published"),
        // Checked again in the claim itself: a suspension or lost verification since the read above wins.
        sql`exists (select 1 from companies c where c.id = ${postings.companyId} and c.verification = 'verified' and c.suspended_at is null)`,
      ),
    )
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
      await takeDown(tg, chat, messageId, row.vacancy.title, postingId);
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
  await markCompanyChannelClosed(postingIds);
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
 * Withdraws the channel messages of these postings (or of every posting of a company): deleted, or edited to a neutral
 * line when Telegram refuses the deletion. Used for takedowns, suspensions and lost verification. The rows are marked
 * withdrawn first, in one statement, so a send in progress (0) sees it and takes its own message down again, and two
 * withdrawals never both act on one message.
 */
export async function withdrawFromJobsChannel(target: { postingIds: string[] } | { companyId: string }): Promise<void> {
  await withdrawFromCompanyChannel(target);
  const chat = config.TELEGRAM_JOBS_CHANNEL;
  const tg = chat ? transport() : null;
  if (!chat || !tg) return;
  if ("postingIds" in target && !target.postingIds.length) return;
  const which =
    "postingIds" in target
      ? sql`p.id in (${sql.join(
          target.postingIds.map((id) => sql`${id}::uuid`),
          sql`, `,
        )})`
      : sql`p.company_id = ${target.companyId}::uuid`;
  const rows = await db.execute<{ id: string; messageId: string | number; title: string | null }>(sql`
    with claimed as (
      select p.id, p.channel_message_id from postings p
      where ${which} and p.channel_message_id >= ${SENDING}
      for update
    )
    update postings set channel_message_id = ${WITHDRAWN}
    from claimed where postings.id = claimed.id
    returning postings.id, claimed.channel_message_id as "messageId",
      coalesce((select v.title from vacancies v where v.id = postings.vacancy_id), postings.content->>'title') as title`);
  for (const row of rows) {
    const messageId = Number(row.messageId);
    if (messageId > SENDING) await takeDown(tg, chat, messageId, row.title ?? "", row.id);
  }
}

/** Deletes a message, or edits it to the neutral withdrawn line when Telegram refuses. Failures are logged. */
async function takeDown(tg: JobsChannelTransport, chat: string, messageId: number, title: string, postingId: string) {
  try {
    await tg.remove(chat, messageId);
  } catch {
    try {
      // Leave nothing that names the company or vouches for it.
      await tg.edit(chat, messageId, withdrawnText({ title }));
    } catch (err) {
      logger.warn({ err: err instanceof Error ? err.message : err, postingId }, "Could not withdraw a jobs channel message");
    }
  }
}

// ── The company's own channel (HIRING_PLAN.md H11, D15) ─────────────────────

/** The company's channel speaks the team's language where the bot has one (uz, ru, en). */
export const companyChannelLocale = (workingLanguage: string): Locale =>
  workingLanguage === "ru" ? "ru" : workingLanguage === "en" ? "en" : "uz";

/** Records why the last post or edit failed, for the Company page; a later success clears it. */
async function channelResult(companyId: string, error: CompanyChannelError | null) {
  const value = error
    ? sql`jsonb_set(jsonb_set(${companies.telegramChannel}, '{lastError}', to_jsonb(${error}::text)), '{lastErrorAt}', to_jsonb(${new Date().toISOString()}::text))`
    : sql`jsonb_set(jsonb_set(${companies.telegramChannel}, '{lastError}', 'null'::jsonb), '{lastErrorAt}', 'null'::jsonb)`;
  await db
    .update(companies)
    .set({ telegramChannel: value })
    .where(and(eq(companies.id, companyId), sql`${companies.telegramChannel} is not null`));
}

const messageIdOf = sql`(${postings.companyChannelPost}->>'messageId')::bigint`;

/**
 * Posts a live posting of a verified, active company to the company's own connected channel, once. Safe to call after
 * every publication. Never during the admins' preview, and never without a bot.
 */
export async function postToCompanyChannel(postingId: string): Promise<boolean> {
  if (!employerSidePublic()) return false;
  const tg = transport();
  if (!tg) return false;
  const [row] = await db
    .select({ posting: postings, company: companies, vacancy: vacancies })
    .from(postings)
    .innerJoin(companies, eq(companies.id, postings.companyId))
    .innerJoin(vacancies, eq(vacancies.id, postings.vacancyId))
    .where(eq(postings.id, postingId));
  const channel = row?.company.telegramChannel;
  if (
    !row ||
    !channel ||
    row.posting.status !== "published" ||
    row.posting.companyChannelPost !== null ||
    row.company.verification !== "verified" ||
    row.company.suspendedAt ||
    row.vacancy.status !== "active"
  )
    return false;
  const chatId = channel.chatId;
  const [claimed] = await db
    .update(postings)
    .set({ companyChannelPost: { chatId, messageId: SENDING } })
    .where(
      and(
        eq(postings.id, postingId),
        isNull(postings.companyChannelPost),
        eq(postings.status, "published"),
        sql`exists (select 1 from companies c where c.id = ${postings.companyId} and c.verification = 'verified'
          and c.suspended_at is null and (c.telegram_channel->>'chatId')::bigint = ${chatId})`,
      ),
    )
    .returning({ id: postings.id });
  if (!claimed) return false;
  const locale = companyChannelLocale(row.company.workingLanguage);
  try {
    const link = publicLink(row.vacancy.id);
    const messageId = await tg.send(
      String(chatId),
      channelText(row.vacancy, row.company.name, false, locale),
      link ? { text: t(locale, "jobs_channel_apply"), url: link } : null,
    );
    const [kept] = await db
      .update(postings)
      .set({ companyChannelPost: { chatId, messageId } })
      .where(and(eq(postings.id, postingId), sql`${messageIdOf} = ${SENDING}`))
      .returning({ id: postings.id });
    if (!kept) {
      await takeDown(tg, String(chatId), messageId, row.vacancy.title, postingId);
      return false;
    }
    await channelResult(row.company.id, null);
    return true;
  } catch (err) {
    await db
      .update(postings)
      .set({ companyChannelPost: null })
      .where(and(eq(postings.id, postingId), sql`${messageIdOf} = ${SENDING}`));
    await channelResult(row.company.id, "post_failed");
    logger.warn({ err: err instanceof Error ? err.message : err, postingId }, "Could not post a vacancy to the company's channel");
    return false;
  }
}

/** Edits the company-channel messages of postings that closed. Best effort; a failure is shown on the Company page. */
export async function markCompanyChannelClosed(postingIds: string[]): Promise<void> {
  const tg = postingIds.length ? transport() : null;
  if (!tg) return;
  for (const postingId of postingIds) {
    const [row] = await db
      .select({ post: postings.companyChannelPost, company: companies, vacancy: vacancies })
      .from(postings)
      .innerJoin(companies, eq(companies.id, postings.companyId))
      .innerJoin(vacancies, eq(vacancies.id, postings.vacancyId))
      .where(eq(postings.id, postingId));
    if (!row?.post || row.post.messageId <= 0) continue;
    try {
      const locale = companyChannelLocale(row.company.workingLanguage);
      await tg.edit(String(row.post.chatId), row.post.messageId, channelText(row.vacancy, row.company.name, true, locale));
    } catch (err) {
      await channelResult(row.company.id, "edit_failed");
      logger.warn({ err: err instanceof Error ? err.message : err, postingId }, "Could not mark a company channel message closed");
    }
  }
}

/** Withdraws company-channel messages like the platform's (takedowns, suspensions, lost verification). */
export async function withdrawFromCompanyChannel(target: { postingIds: string[] } | { companyId: string }): Promise<void> {
  const tg = transport();
  if (!tg) return;
  if ("postingIds" in target && !target.postingIds.length) return;
  const which =
    "postingIds" in target
      ? sql`p.id in (${sql.join(
          target.postingIds.map((id) => sql`${id}::uuid`),
          sql`, `,
        )})`
      : sql`p.company_id = ${target.companyId}::uuid`;
  const rows = await db.execute<{ id: string; chatId: string | number; messageId: string | number; title: string | null }>(sql`
    with claimed as (
      select p.id, p.company_channel_post as post from postings p
      where ${which} and p.company_channel_post is not null and (p.company_channel_post->>'messageId')::bigint >= ${SENDING}
      for update
    )
    update postings set company_channel_post = jsonb_set(claimed.post, '{messageId}', to_jsonb(${WITHDRAWN}::int))
    from claimed where postings.id = claimed.id
    returning postings.id, claimed.post->>'chatId' as "chatId", claimed.post->>'messageId' as "messageId",
      coalesce((select v.title from vacancies v where v.id = postings.vacancy_id), postings.content->>'title') as title`);
  for (const row of rows) {
    const messageId = Number(row.messageId);
    if (messageId > SENDING) await takeDown(tg, String(row.chatId), messageId, row.title ?? "", row.id);
  }
}
