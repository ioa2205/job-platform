/**
 * Hiring from Telegram (HIRING_PLAN.md H5): applicant card buttons, forwarded posts and voice notes from company
 * members, and `/hire`. Registered by `createBot` before its "any other message" handler.
 *
 * Every tap is checked again (`telegramMember`): the Telegram account belongs to a user, who is a member of the
 * applicant's company with a role that may decide, the EMPLOYER_SIDE rules allow it and the company is not suspended.
 * Otherwise the answer is "Open the app to do this". Decisions go through `changeStage`, exactly like the web, so the
 * candidate hears the same and every card is edited to show the decision.
 *
 * Forwarded posts and voice notes carry no state of their own: the bot's question replies to the member's message, and
 * the answer's callback reads that message back (`reply_to_message`). After a restart nothing is lost.
 */
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { InlineKeyboard, type Bot, type Context } from "grammy";
import type { Message } from "grammy/types";
import { aiProvider } from "../ai/index.js";
import { config } from "../config.js";
import { db } from "../db/client.js";
import { interviewInvites, postings, submissions, vacancies, type Locale } from "../db/schema.js";
import { ApiError } from "../http/errors.js";
import { t } from "../i18n.js";
import { fetchTrusted } from "../lib/http.js";
import type { User } from "../modules/auth/service.js";
import {
  CARD_RE,
  cardData,
  cardKeyboard,
  cardText,
  openButton,
  REASON_CODES,
  UNDECIDED,
  type ReasonCode,
} from "../modules/employers/applicant-cards.js";
import { VOICE_MAX_SECONDS } from "../modules/employers/assistant/draft.js";
import {
  draftFromTelegramPost,
  draftFromTelegramVoice,
  telegramCompanies,
  telegramMember,
  type TelegramDraft,
} from "../modules/employers/drafts.js";
import { employerSideEnabled } from "../modules/employers/flag.js";
import { changeStage } from "../modules/employers/submissions.js";
import { OUTCOME_CODES, OUTCOME_RE } from "../modules/employers/interview-messages.js";
import { recordOutcome } from "../modules/employers/interviews.js";
import { WAITING_AFTER_DAYS } from "../modules/employers/submission-notices.js";
import { escapeHtml } from "../modules/notifications/telegram.js";

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
/** Forwarded post: `hp:h` I'm hiring, `hp:c` I'm looking for work, `hp:<companyId>` the company chosen. */
const POST_RE = new RegExp(`^hp:(h|c|${UUID})$`);
/** Voice note: `hv:y` make a draft, `hv:n` no, `hv:<companyId>` the company chosen. */
const VOICE_RE = new RegExp(`^hv:(y|n|${UUID})$`);
/** A text shorter than this is never taken for a vacancy someone is hiring for. */
export const POST_MIN_CHARS = 40;
const VOICE_MAX_BYTES = 5 * 1024 * 1024;
/** Companies offered as buttons when a member belongs to several. */
const MAX_COMPANY_BUTTONS = 8;
/** Vacancies listed per company by /hire. */
const HIRE_LIST_MAX = 10;

export type HiringDeps = {
  account: (ctx: Context) => Promise<User | null>;
  /** Today's behaviour for a forwarded or pasted vacancy: check it for the person as a candidate. */
  checkAsCandidate: (ctx: Context, user: User, message: Message) => Promise<unknown>;
  allowCheck: (telegramId: number) => boolean;
};

const html = { parse_mode: "HTML" as const, link_preview_options: { is_disabled: true } };
const appPath = (path: string) => `${config.WEB_APP_URL.replace(/\/$/, "")}${path}`;

/** A reply with one button to a page of the web app; without a public (https) web app the link is in the text. */
async function replyWithPage(ctx: Context, locale: Locale, text: string, path: string, label: string) {
  const kb = openButton(new InlineKeyboard(), locale, path, label);
  if (kb.inline_keyboard.flat().length) return ctx.reply(text, { reply_markup: kb });
  return ctx.reply(`${text}\n\n${appPath(path)}`, { link_preview_options: { is_disabled: true } });
}

async function answerDraft(ctx: Context, locale: Locale, result: TelegramDraft) {
  if (result.ok) {
    const key = result.read ? "hire_draft_ready" : "hire_draft_unread";
    return replyWithPage(ctx, locale, t(locale, key), `/employer/vacancies/${result.postingId}/edit`, t(locale, "hire_draft_open"));
  }
  const key = {
    no_access: "card_open_app",
    too_many_drafts: "hire_too_many_drafts",
    rate_limited: "hire_rate_limited",
    not_drafted: "voice_send_text",
  }[result.code];
  return ctx.reply(t(locale, key));
}

/** The member's message the bot's question replied to: the forwarded post or the voice note. */
function original(ctx: Context): Message | undefined {
  const message = ctx.callbackQuery?.message;
  return message && "reply_to_message" in message ? message.reply_to_message : undefined;
}

/** One company: go on with it. Several: the question becomes "Which company?" with one button each. */
async function pickCompany(ctx: Context, user: User, prefix: "hp" | "hv"): Promise<string | null> {
  const companies = await telegramCompanies(user);
  if (companies.length === 1) return companies[0]!.id;
  if (!companies.length) {
    await ctx.editMessageText(t(user.locale, "card_open_app")).catch(() => undefined);
    return null;
  }
  const kb = new InlineKeyboard();
  for (const c of companies.slice(0, MAX_COMPANY_BUTTONS)) kb.text(c.name.slice(0, 60), `${prefix}:${c.id}`).row();
  await ctx.editMessageText(t(user.locale, "hire_which_company"), { reply_markup: kb }).catch(() => undefined);
  return null;
}

async function voiceAudio(ctx: Context, message: Message): Promise<{ type: "audio"; mediaType: "audio/ogg"; data: string } | null> {
  const voice = message.voice;
  if (!voice || voice.duration > VOICE_MAX_SECONDS || (voice.file_size ?? 0) > VOICE_MAX_BYTES) return null;
  const file = await ctx.api.getFile(voice.file_id);
  if (!file.file_path) return null;
  const res = await fetchTrusted(`https://api.telegram.org/file/bot${config.TELEGRAM_BOT_TOKEN}/${file.file_path}`, {
    maxBytes: VOICE_MAX_BYTES,
  });
  return res.status === 200 ? { type: "audio", mediaType: "audio/ogg", data: res.body.toString("base64") } : null;
}

async function draftPost(ctx: Context, user: User, companyId: string) {
  const text = original(ctx)?.text ?? original(ctx)?.caption ?? "";
  if (text.trim().length < POST_MIN_CHARS) return ctx.editMessageText(t(user.locale, "hire_send_again")).catch(() => undefined);
  await ctx.editMessageText(t(user.locale, "hire_making_draft")).catch(() => undefined);
  return answerDraft(ctx, user.locale, await draftFromTelegramPost(user.id, companyId, text));
}

async function draftVoice(ctx: Context, user: User, companyId: string) {
  const message = original(ctx);
  if (!message?.voice) return ctx.editMessageText(t(user.locale, "hire_send_again")).catch(() => undefined);
  await ctx.editMessageText(t(user.locale, "hire_making_draft")).catch(() => undefined);
  const audio = await voiceAudio(ctx, message).catch(() => null);
  if (!audio) return ctx.reply(t(user.locale, "voice_send_text"));
  return answerDraft(ctx, user.locale, await draftFromTelegramVoice(user.id, companyId, audio));
}

/** Whether the bot can turn a voice note into a draft at all: an AI provider that listens, and employer AI on. */
export function voiceSupported(): boolean {
  return config.EMPLOYER_AI === "on" && aiProvider()?.supportsAudio === true;
}

/**
 * Before the candidate check of a forwarded or pasted text: a company member is asked whether they are hiring or
 * looking for work. Returns false (today's behaviour) for everyone else and for short texts.
 */
export async function offerHiringChoice(ctx: Context, user: User, message: Message): Promise<boolean> {
  const text = message.text ?? message.caption ?? "";
  if (text.trim().length < POST_MIN_CHARS || !(await telegramCompanies(user)).length) return false;
  await ctx.reply(t(user.locale, "hire_or_apply"), {
    reply_parameters: { message_id: message.message_id },
    reply_markup: new InlineKeyboard().text(t(user.locale, "hire_im_hiring"), "hp:h").text(t(user.locale, "hire_im_looking"), "hp:c"),
  });
  return true;
}

export function registerHiring(bot: Bot, deps: HiringDeps): void {
  // ── Applicant cards ────────────────────────────────────────────────
  bot.callbackQuery(CARD_RE, async (ctx) => {
    const user = await deps.account(ctx);
    if (!user) return;
    const locale = user.locale;
    const [, action, submissionId] = ctx.match as RegExpMatchArray as [string, string, string];
    const row = await db.query.submissions.findFirst({ where: eq(submissions.id, submissionId) });
    const access = row ? await telegramMember(user.id, row.companyId) : null;
    if (!row || !access) return ctx.answerCallbackQuery({ text: t(locale, "card_open_app"), show_alert: true });

    const show = async (mode: Parameters<typeof cardKeyboard>[2] = "card", confirm?: ReasonCode) => {
      const card = await cardData(submissionId);
      if (!card) return;
      const text = cardText(locale, card, user.id, confirm ? REASON_CODES[confirm] : undefined);
      await ctx
        .editMessageText(text, { ...html, reply_markup: cardKeyboard(locale, card, mode) ?? { inline_keyboard: [] } })
        .catch(() => undefined);
    };
    // A decided card (here or on the web), or one whose CV is gone: say so and show its current state.
    if (!UNDECIDED.includes(row.stage) || !row.snapshot) {
      const already =
        !row.snapshot || row.stage === "withdrawn"
          ? t(locale, "card_withdrew")
          : t(locale, "card_already", { stage: t(locale, `card_stage.${row.stage}`) });
      await ctx.answerCallbackQuery({ text: already });
      return show();
    }

    const decide = async (stage: "shortlisted" | "rejected", reason?: ReasonCode) => {
      try {
        await changeStage(row, stage, reason ? REASON_CODES[reason] : undefined, user.id);
      } catch (err) {
        if (!(err instanceof ApiError)) throw err;
        const fresh = await db.query.submissions.findFirst({ where: eq(submissions.id, submissionId) });
        await ctx.answerCallbackQuery({ text: t(locale, "card_already", { stage: t(locale, `card_stage.${fresh?.stage ?? row.stage}`) }) });
        return show();
      }
      await ctx.answerCallbackQuery({ text: t(locale, `card_stage.${stage}`) });
      // `changeStage` edits every stored card; this one too, in case it is not stored (more than 30 cards).
      return show();
    };

    if (action === "s") return decide("shortlisted");
    if (action === "n") {
      await ctx.answerCallbackQuery();
      return show("reasons");
    }
    if (action === "x") {
      await ctx.answerCallbackQuery();
      return show();
    }
    const code = action.slice(1) as ReasonCode;
    if (action.startsWith("r")) {
      await ctx.answerCallbackQuery();
      return show({ confirm: code }, code);
    }
    return decide("rejected", code);
  });

  // ── "How did it go?" after an interview (H7) ──────────────────────
  bot.callbackQuery(OUTCOME_RE, async (ctx) => {
    const user = await deps.account(ctx);
    if (!user) return;
    const locale = user.locale;
    const [, code, inviteId] = ctx.match as RegExpMatchArray as [string, string, string];
    const [row] = await db
      .select({ submission: submissions })
      .from(interviewInvites)
      .innerJoin(submissions, eq(submissions.id, interviewInvites.submissionId))
      .where(eq(interviewInvites.id, inviteId))
      .limit(1);
    const access = row ? await telegramMember(user.id, row.submission.companyId) : null;
    if (!row || !access) return ctx.answerCallbackQuery({ text: t(locale, "card_open_app"), show_alert: true });
    const outcome = OUTCOME_CODES[code]!;
    try {
      await recordOutcome(row.submission, inviteId, outcome, user.id);
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      return ctx.answerCallbackQuery({ text: t(locale, "card_open_app"), show_alert: true });
    }
    const label = t(locale, `outcome.${outcome}`);
    await ctx.answerCallbackQuery({ text: label });
    // The follow-up (invite again, the offer form, the reason for Not a fit) is on the applicant's page.
    const text = t(locale, "outcome_saved", { outcome: label });
    const kb = openButton(new InlineKeyboard(), locale, `/employer/applicants/${row.submission.id}`);
    await ctx
      .editMessageText(text, { reply_markup: kb.inline_keyboard.flat().length ? kb : { inline_keyboard: [] } })
      .catch(() => undefined);
  });

  // ── Forwarded posts from company members ──────────────────────────
  bot.callbackQuery(POST_RE, async (ctx) => {
    const user = await deps.account(ctx);
    if (!user) return;
    await ctx.answerCallbackQuery();
    const choice = ctx.match[1]!;
    if (choice === "c") {
      const message = original(ctx);
      await ctx.editMessageReplyMarkup({ reply_markup: undefined }).catch(() => undefined);
      if (!message) return ctx.reply(t(user.locale, "hire_send_again"));
      return deps.checkAsCandidate(ctx, user, message);
    }
    const companyId = choice === "h" ? await pickCompany(ctx, user, "hp") : choice;
    if (companyId) return draftPost(ctx, user, companyId);
  });

  // ── Voice notes from company members ──────────────────────────────
  bot.on("message:voice", async (ctx) => {
    const user = await deps.account(ctx);
    if (!user || !(await telegramCompanies(user)).length) return;
    if (!deps.allowCheck(ctx.from.id)) return;
    if (!voiceSupported()) return ctx.reply(t(user.locale, "voice_send_text"));
    if (ctx.message.voice.duration > VOICE_MAX_SECONDS)
      return ctx.reply(t(user.locale, "voice_too_long", { minutes: VOICE_MAX_SECONDS / 60 }));
    return ctx.reply(t(user.locale, "voice_ask"), {
      reply_parameters: { message_id: ctx.message.message_id },
      reply_markup: new InlineKeyboard().text(`✅ ${t(user.locale, "voice_yes")}`, "hv:y").text(t(user.locale, "voice_no"), "hv:n"),
    });
  });

  bot.callbackQuery(VOICE_RE, async (ctx) => {
    const user = await deps.account(ctx);
    if (!user) return;
    await ctx.answerCallbackQuery();
    const choice = ctx.match[1]!;
    if (choice === "n") return ctx.editMessageText(t(user.locale, "voice_declined")).catch(() => undefined);
    if (!voiceSupported()) return ctx.editMessageText(t(user.locale, "voice_send_text")).catch(() => undefined);
    const companyId = choice === "y" ? await pickCompany(ctx, user, "hv") : choice;
    if (companyId) return draftVoice(ctx, user, companyId);
  });

  // ── /hire: live vacancies with their new and waiting counts ───────
  bot.command("hire", async (ctx) => {
    const user = await deps.account(ctx);
    if (!user || !employerSideEnabled(user)) return;
    const companies = await telegramCompanies(user);
    if (!companies.length) {
      return replyWithPage(
        ctx,
        user.locale,
        t(user.locale, "hire_welcome", { app: config.APP_NAME }),
        "/employer/start",
        t(user.locale, "hire_open"),
      );
    }
    const waitingSince = new Date(Date.now() - WAITING_AFTER_DAYS * 86_400_000).toISOString();
    const rows = await db
      .select({
        id: postings.id,
        companyId: postings.companyId,
        title: vacancies.title,
        fresh: sql<number>`count(${submissions.id}) filter (where ${submissions.stage} in ('new', 'viewed'))::int`,
        waiting: sql<number>`count(${submissions.id}) filter (where ${submissions.stage} in ('new', 'viewed') and ${submissions.deliveredAt} <= ${waitingSince}::timestamptz)::int`,
      })
      .from(postings)
      .innerJoin(vacancies, eq(vacancies.id, postings.vacancyId))
      .leftJoin(submissions, and(eq(submissions.postingId, postings.id), eq(submissions.companyId, postings.companyId)))
      .where(
        and(
          inArray(
            postings.companyId,
            companies.map((c) => c.id),
          ),
          eq(postings.status, "published"),
        ),
      )
      .groupBy(postings.id, postings.companyId, vacancies.title, postings.publishedAt)
      .orderBy(asc(postings.publishedAt), asc(postings.id));
    if (!rows.length) {
      return replyWithPage(ctx, user.locale, t(user.locale, "hire_none"), "/employer/vacancies/new", t(user.locale, "hire_post"));
    }
    for (const company of companies) {
      const live = rows.filter((r) => r.companyId === company.id).slice(0, HIRE_LIST_MAX);
      if (!live.length) continue;
      const lines = [`<b>${escapeHtml(company.name)}</b>`];
      const kb = new InlineKeyboard();
      for (const p of live) {
        const counts = [t(user.locale, "hire_count_new", { count: p.fresh })];
        if (p.waiting) counts.push(t(user.locale, "hire_count_waiting", { count: p.waiting }));
        lines.push(`• ${escapeHtml(p.title)}: ${escapeHtml(counts.join(", "))}`);
        openButton(kb, user.locale, `/employer/vacancies/${p.id}`, p.title.slice(0, 40)).row();
      }
      const keyboard = kb.inline_keyboard.flat().length ? kb : undefined;
      await ctx.reply(lines.join("\n"), { ...html, reply_markup: keyboard });
    }
  });
}
