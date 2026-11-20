/**
 * Applicant cards in Telegram (HIRING_PLAN.md H5 step 2, decision D3).
 *
 * - **When.** The members are told once per applicant (`submissions.notice_sent_at`), when the assistant's review is
 *   ready or 180 seconds after delivery, whichever comes first. The delayed `employer-applicant-notice` job covers a
 *   late review. The daily cap (10 a company, then one summary) is unchanged (`notifyNewApplicant`).
 * - **What.** "{title}: new applicant", the name as written in the CV, the summary and "Must-haves: 4 of 5". Never
 *   contacts or files: Telegram keeps messages after we delete a CV. A flagged CV says "Read this CV yourself".
 * - **Who.** Only members whose setting is `instant` get cards in Telegram (`telegramAllowed`); everyone gets the
 *   in-app notification, which carries no name.
 * - **Afterwards.** The chat and message ids are stored (`submissions.telegram_cards`) so that a decision, in Telegram
 *   or on the web, edits every card to say it ("Shortlisted by you"), and a withdrawal edits it to "An applicant
 *   withdrew" without the name or summary. Editing is best effort: a deleted chat or message is skipped.
 *
 * Callback data is `ha:<action>:<submissionId>` (at most 43 bytes; Telegram allows 64). The bot checks every tap.
 */
import { and, eq, inArray, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { InlineKeyboard, type Api } from "grammy";
import { config } from "../../config.js";
import { db } from "../../db/client.js";
import {
  applicantReviews,
  submissions,
  users,
  vacancies,
  type Locale,
  type SubmissionRejectionReason,
  type SubmissionStage,
  type TelegramCard,
} from "../../db/schema.js";
import { t } from "../../i18n.js";
import { logger } from "../../logger.js";
import { enqueue } from "../../jobs/queue.js";
import { botApi, escapeHtml } from "../notifications/telegram.js";
import { telegramAllowed } from "./member-settings.js";
import { notifyNewApplicant } from "./submission-notices.js";

/** Seconds after delivery when the card goes out even if the review is not ready. */
export const NOTICE_DELAY_SECONDS = 180;
/** More cards than this for one applicant are not tracked (a company of that size uses the brief). */
const MAX_TRACKED_CARDS = 30;

/** One- or two-letter codes for the reasons, so callback data fits Telegram's 64 bytes. */
export const REASON_CODES = {
  pf: "position_filled",
  oc: "other_candidate",
  rn: "requirements_not_met",
  ns: "not_stated",
  ur: "unreachable",
} as const satisfies Record<string, SubmissionRejectionReason>;
export type ReasonCode = keyof typeof REASON_CODES;

/** Stages at which the card still offers Shortlist and Not a fit. */
export const UNDECIDED: readonly SubmissionStage[] = ["new", "viewed"];

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
/** `s` shortlist, `n` Not a fit (shows reasons), `r<code>` a reason (asks to confirm), `c<code>` confirm, `x` cancel. */
export const CARD_RE = new RegExp(`^ha:(s|n|x|r(?:pf|oc|rn|ns|ur)|c(?:pf|oc|rn|ns|ur)):(${UUID})$`);

const webAppIsPublic = () => config.WEB_APP_URL.startsWith("https://");
const appUrl = (path: string) => `${config.WEB_APP_URL.replace(/\/$/, "")}${path}`;

/** "Open" in the Mini App when the web app is public (https), as candidate buttons do; otherwise no button. */
export function openButton(keyboard: InlineKeyboard, locale: Locale, path: string, label = t(locale, "card_open")): InlineKeyboard {
  return webAppIsPublic() ? keyboard.webApp(label, appUrl(path)) : keyboard;
}

type CardData = {
  submissionId: string;
  title: string;
  stage: SubmissionStage;
  fullName: string | null;
  removed: boolean;
  summary: string | null;
  mustMet: number | null;
  mustTotal: number | null;
  flagged: boolean;
  decidedBy: string | null;
  deciderName: string | null;
  cards: TelegramCard[];
  /** H6: someone the employer added, who hears nothing from us. */
  added: boolean;
};

export async function cardData(submissionId: string): Promise<CardData | null> {
  const [row] = await db
    .select({
      submission: submissions,
      title: vacancies.title,
      review: {
        status: applicantReviews.status,
        summary: applicantReviews.summary,
        counts: applicantReviews.counts,
        band: applicantReviews.band,
      },
      deciderName: users.displayName,
    })
    .from(submissions)
    .innerJoin(vacancies, eq(vacancies.id, submissions.vacancyId))
    .leftJoin(applicantReviews, eq(applicantReviews.submissionId, submissions.id))
    .leftJoin(users, eq(users.id, submissions.decidedBy))
    .where(eq(submissions.id, submissionId))
    .limit(1);
  if (!row) return null;
  const s = row.submission;
  const ready = row.review?.status === "ready";
  const counts = ready && row.review?.band !== "check" ? row.review?.counts : null;
  return {
    submissionId: s.id,
    title: row.title,
    stage: s.stage,
    fullName: s.snapshot?.fullName?.trim() || null,
    removed: !s.snapshot,
    summary: ready ? (row.review?.summary ?? null) : null,
    mustMet: counts && counts.mustTotal > 0 ? counts.mustMet : null,
    mustTotal: counts && counts.mustTotal > 0 ? counts.mustTotal : null,
    flagged: ready && row.review?.band === "check",
    decidedBy: s.decidedBy,
    deciderName: row.deciderName?.trim() || null,
    cards: s.telegramCards,
    added: s.source === "added",
  };
}

/** The decision line: "Shortlisted by you", "Not a fit by Dilnoza", or the stage alone when nobody is recorded. */
function decisionLine(locale: Locale, card: CardData, viewerId: string): string | null {
  if (UNDECIDED.includes(card.stage)) return null;
  const stage = t(locale, `card_stage.${card.stage}`);
  if (card.stage === "closed" || !card.decidedBy) return stage;
  if (card.decidedBy === viewerId) return t(locale, "card_by_you", { stage });
  return card.deciderName ? t(locale, "card_by_name", { stage, name: card.deciderName }) : stage;
}

/** The card's HTML text for one member. A removed CV (withdrawal, purge) shows neither the name nor the summary. */
export function cardText(locale: Locale, card: CardData, viewerId: string, confirm?: SubmissionRejectionReason): string {
  if (card.removed || card.stage === "withdrawn") return escapeHtml(t(locale, "card_withdrew"));
  const lines = [`<b>${escapeHtml(t(locale, "card_title", { title: card.title }))}</b>`];
  if (card.fullName) lines.push(escapeHtml(card.fullName));
  if (card.summary) lines.push("", escapeHtml(card.summary));
  if (card.flagged) lines.push("", escapeHtml(t(locale, "card_read_yourself")));
  else if (card.mustTotal !== null)
    lines.push("", escapeHtml(t(locale, "card_must_haves", { met: card.mustMet ?? 0, total: card.mustTotal })));
  const decision = decisionLine(locale, card, viewerId);
  if (decision) lines.push("", `<i>${escapeHtml(decision)}</i>`);
  if (confirm && !decision) {
    const name = card.fullName ?? t(locale, "card_this_person");
    // H6: people the employer added are never told by us; the employer tells them.
    const line = card.added
      ? t(locale, "card_added_not_told", { name })
      : t(locale, "card_will_be_told", { name, reason: t(locale, `employer_reason.${confirm}`) });
    lines.push("", `<b>${escapeHtml(line)}</b>`);
  }
  return lines.join("\n");
}

/** The buttons for one state of the card: the decision buttons, the reasons, or Confirm/Cancel. */
export function cardKeyboard(
  locale: Locale,
  card: CardData,
  mode: "card" | "reasons" | { confirm: ReasonCode } = "card",
): InlineKeyboard | undefined {
  if (card.removed || card.stage === "withdrawn") return undefined;
  const id = card.submissionId;
  const kb = new InlineKeyboard();
  const path = `/employer/applicants/${id}`;
  if (!UNDECIDED.includes(card.stage)) {
    openButton(kb, locale, path);
    return kb.inline_keyboard.flat().length ? kb : undefined;
  }
  if (mode === "reasons") {
    const codes = Object.keys(REASON_CODES) as ReasonCode[];
    codes.forEach((code, i) => {
      kb.text(t(locale, `card_reason.${REASON_CODES[code]}`), `ha:r${code}:${id}`);
      if (i % 2 === 1) kb.row();
    });
    return kb.row().text(t(locale, "card_cancel"), `ha:x:${id}`);
  }
  if (typeof mode === "object") {
    return kb.text(`✅ ${t(locale, "card_confirm")}`, `ha:c${mode.confirm}:${id}`).text(t(locale, "card_cancel"), `ha:x:${id}`);
  }
  kb.text(`⭐ ${t(locale, "card_shortlist")}`, `ha:s:${id}`).text(`✖ ${t(locale, "card_not_fit")}`, `ha:n:${id}`);
  if (webAppIsPublic()) openButton(kb.row(), locale, path);
  return kb;
}

/**
 * Sends the card to one member (the Telegram channel's delivery of `employer_new_applicant`). Returns false when the
 * member's setting or a missing Telegram account means no card.
 */
export async function sendCard(
  bot: Api,
  user: { id: string; telegramId: number | null; locale: Locale },
  n: { companyId: string; submissionId: string },
): Promise<boolean> {
  if (!user.telegramId || !(await telegramAllowed(user.id, n.companyId, "employer_new_applicant"))) return false;
  const card = await cardData(n.submissionId);
  if (!card || card.removed) return false;
  const sent = await bot.sendMessage(user.telegramId, cardText(user.locale, card, user.id), {
    parse_mode: "HTML",
    link_preview_options: { is_disabled: true },
    reply_markup: cardKeyboard(user.locale, card),
  });
  const entry: TelegramCard = { userId: user.id, chatId: sent.chat.id, messageId: sent.message_id };
  await db
    .update(submissions)
    .set({ telegramCards: sql`${submissions.telegramCards} || ${JSON.stringify([entry])}::jsonb` })
    .where(and(eq(submissions.id, n.submissionId), sql`jsonb_array_length(${submissions.telegramCards}) < ${MAX_TRACKED_CARDS}`));
  return true;
}

/**
 * Tells the members about one applicant, once. Claims `notice_sent_at` first, so the review finishing and the delayed
 * job at the same moment send one notice. Nothing is sent for an applicant who withdrew meanwhile.
 */
export async function sendApplicantNotice(submissionId: string, now = new Date()): Promise<"sent" | "skipped"> {
  const [claimed] = await db
    .update(submissions)
    .set({ noticeSentAt: now })
    .where(
      and(
        eq(submissions.id, submissionId),
        isNull(submissions.noticeSentAt),
        isNotNull(submissions.snapshot),
        ne(submissions.stage, "withdrawn"),
      ),
    )
    .returning({ companyId: submissions.companyId, postingId: submissions.postingId, vacancyId: submissions.vacancyId });
  if (!claimed) return "skipped";
  const vacancy = await db.query.vacancies.findFirst({ where: eq(vacancies.id, claimed.vacancyId), columns: { title: true } });
  await notifyNewApplicant({ companyId: claimed.companyId, postingId: claimed.postingId, submissionId, title: vacancy?.title ?? "" }, now);
  return "sent";
}

/**
 * At delivery: the card waits for the review, at most 180 seconds. Without a pending review (no AI, or applicants
 * delivered before H3) it goes now. A queue that cannot be reached sends at once rather than never. Never throws.
 */
export async function announceAtDelivery(submissionId: string): Promise<void> {
  try {
    const review = await db.query.applicantReviews.findFirst({
      where: eq(applicantReviews.submissionId, submissionId),
      columns: { status: true },
    });
    if (review?.status === "pending") {
      try {
        await enqueue("employer-applicant-notice", { submissionId }, { startAfter: NOTICE_DELAY_SECONDS, singletonKey: submissionId });
        return;
      } catch (err) {
        logger.warn({ err: err instanceof Error ? err.message : err, submissionId }, "Delayed applicant notice not queued");
      }
    }
    await sendApplicantNotice(submissionId);
  } catch (err) {
    logger.warn({ err: err instanceof Error ? err.message : err, submissionId }, "New applicant notice failed");
  }
}

async function editCard(bot: Api, entry: TelegramCard, card: CardData, locale: Locale): Promise<void> {
  try {
    await bot.editMessageText(entry.chatId, entry.messageId, cardText(locale, card, entry.userId), {
      parse_mode: "HTML",
      link_preview_options: { is_disabled: true },
      reply_markup: cardKeyboard(locale, card) ?? { inline_keyboard: [] },
    });
  } catch (err) {
    // "message is not modified", a deleted chat or a blocked bot: nothing to do.
    logger.debug({ err: err instanceof Error ? err.message : err, submissionId: card.submissionId }, "Card not edited");
  }
}

/** Edits every stored card of the applicant to show the current state. Best effort; never throws. */
export async function refreshCards(submissionId: string): Promise<number> {
  const bot = botApi();
  if (!bot) return 0;
  try {
    const card = await cardData(submissionId);
    if (!card?.cards.length) return 0;
    const ids = [...new Set(card.cards.map((c) => c.userId))];
    const locales = new Map(
      (await db.select({ id: users.id, locale: users.locale }).from(users).where(inArray(users.id, ids))).map((u) => [u.id, u.locale]),
    );
    for (const entry of card.cards) await editCard(bot, entry, card, locales.get(entry.userId) ?? "uz");
    return card.cards.length;
  } catch (err) {
    logger.warn({ err: err instanceof Error ? err.message : err, submissionId }, "Cards not refreshed");
    return 0;
  }
}

const pending = new Set<Promise<unknown>>();

/** Refreshes the cards without making the caller wait (a bulk answer of 100 people must stay fast). */
export function refreshCardsSoon(submissionId: string, hasCards: boolean): void {
  if (!hasCards || !config.TELEGRAM_BOT_TOKEN) return;
  const job: Promise<unknown> = refreshCards(submissionId).finally(() => pending.delete(job));
  pending.add(job);
}

/** Tests: waits until every refresh started so far has finished. */
export async function settleCardRefreshes(): Promise<void> {
  while (pending.size) await Promise.all([...pending]);
}
