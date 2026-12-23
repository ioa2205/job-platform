/**
 * Telegram bot: sign-up, account linking, Apply/Save/Skip on alerts, and checking any vacancy the
 * candidate forwards or pastes. Runs in processes with the "bot" role (long polling).
 */
import { and, desc, eq, gt, isNull, sql } from "drizzle-orm";
import { Bot, InlineKeyboard, InputFile, type Context } from "grammy";
import type { Message } from "grammy/types";
import { aiStatus } from "../ai/index.js";
import { config } from "../config.js";
import { db } from "../db/client.js";
import { events, matches, users, vacancies, type Locale } from "../db/schema.js";
import { noteText, t } from "../i18n.js";
import { fetchTrusted } from "../lib/http.js";
import { logger } from "../logger.js";
import {
  AuthError,
  consumeOneTimeCode,
  createOneTimeCode,
  describeAccountForConfirmation,
  linkTelegram,
  peekOneTimeCode,
  userForTelegram,
  type User,
} from "../modules/auth/service.js";
import { renderCvPdf } from "../modules/applications/pdf.js";
import { materialsAreCurrent } from "../modules/applications/materials.js";
import { restoreSourceProjectLinks } from "../modules/profile/cv-source-links.js";
import {
  ApplicationError,
  createApplication,
  instructionsFor,
  markSent,
  prepareApplication,
  type ApplicationRow,
} from "../modules/applications/service.js";
import { approveApplication, SendingError, undoApplication } from "../modules/applications/sending.js";
import { channelState } from "../modules/assistant/service.js";
import { answerCheckIn } from "../modules/tracking/follow-ups.js";
import { answerLoginRequest, findLoginRequest } from "../modules/auth/telegram-confirm.js";
import { recordEvent } from "../modules/events/service.js";
import { enqueue } from "../jobs/queue.js";
import { escapeHtml, matchKeyboard, sendLoginLink, sourceUrl, vacancyCard } from "../modules/notifications/telegram.js";
import { jobLabel, localTime } from "../modules/notifications/telegram-channel.js";
import { addVacancyFromCandidate } from "../modules/vacancies/manual.js";
import { ensureCatalogue } from "../modules/matching/catalogue.js";
import { visibleVacancy } from "../modules/vacancies/visibility.js";
import { assessmentText } from "../modules/matching/copy.js";
import { telegramClientOptions } from "./transport.js";
import { employerSideEnabled } from "../modules/employers/flag.js";
import { companiesFor } from "../modules/employers/service.js";
import { registerAdded } from "./added.js";
import { offerHiringChoice, registerHiring } from "./hiring.js";

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const DECISION_RE = new RegExp(`^m:(${UUID}):(apply|save|skip)$`);
const REASON_RE = new RegExp(`^r:(${UUID}):(role|salary|location|company|other)$`);
const SENT_RE = new RegExp(`^a:(${UUID}):sent$`);
const SEND_RE = new RegExp(`^a:(${UUID}):send$`);
const UNDO_RE = new RegExp(`^u:(${UUID})$`);
const CHECK_IN_RE = new RegExp(`^f:(${UUID}):(responded|interview|rejected|waiting)$`);
const LOGIN_RE = new RegExp(`^lr:(${UUID}):(ok|no)$`);
// Link codes are randomToken(24): 32 base64url characters, so "lk:<code>:ok" fits Telegram's 64-byte callback data.
const LINK_CODE_RE = /^[\w-]{20,48}$/;
const LINK_RE = /^lk:([\w-]{20,48}):(ok|no)$/;

// Per-user limit for vacancy checks (each may call the AI provider).
const recentChecks = new Map<number, number[]>();
const CHECK_WINDOW_MS = 10 * 60_000;
function allowCheck(telegramId: number): boolean {
  const now = Date.now();
  // Forget people with no recent checks so the map stays bounded.
  if (recentChecks.size > 5_000) {
    for (const [id, stamps] of recentChecks) if (stamps.every((ts) => now - ts >= CHECK_WINDOW_MS)) recentChecks.delete(id);
  }
  const list = (recentChecks.get(telegramId) ?? []).filter((ts) => now - ts < CHECK_WINDOW_MS);
  if (list.length >= 15) return false;
  list.push(now);
  recentChecks.set(telegramId, list);
  return true;
}

async function account(ctx: Context): Promise<User | null> {
  if (!ctx.from || ctx.from.is_bot) return null;
  // The assistant is personal: ignore groups and channels (no implicit accounts, AI calls or match cards there).
  if (ctx.chat?.type !== "private") return null;
  const user = await userForTelegram({
    id: ctx.from.id,
    first_name: ctx.from.first_name,
    last_name: ctx.from.last_name,
    username: ctx.from.username,
    language_code: ctx.from.language_code,
  });
  if (user.status === "active") return user;
  await tellSuspendedOnce(ctx, user);
  return null;
}

export const SUSPENDED_NOTICE_INTERVAL_MS = 86_400_000;

/**
 * A suspended account (EMPLOYER_ADMIN_PLAN.md M4) gets one short message a day, whatever it sends, and nothing else:
 * no sign-in links, no cards, no AI calls.
 */
async function tellSuspendedOnce(ctx: Context, user: User): Promise<void> {
  const [recent] = await db
    .select({ id: events.id })
    .from(events)
    .where(
      and(
        eq(events.userId, user.id),
        eq(events.type, "bot.suspended_notice"),
        gt(events.createdAt, new Date(Date.now() - SUSPENDED_NOTICE_INTERVAL_MS)),
      ),
    )
    .limit(1);
  if (ctx.callbackQuery) await ctx.answerCallbackQuery().catch(() => undefined);
  if (recent) return;
  await recordEvent({ userId: user.id, actor: "system", type: "bot.suspended_notice" });
  await ctx.reply(t(user.locale, "account_suspended"));
}

function appButton(locale: Locale): InlineKeyboard | undefined {
  if (!config.WEB_APP_URL.startsWith("https://")) return undefined;
  return new InlineKeyboard().webApp(t(locale, "open_app"), config.WEB_APP_URL);
}

function applyInstructions(locale: Locale, all: Array<{ type: string; value: string }>): string {
  // "platform" carries a posting id, not a contact: the assistant sends those itself (sendApplicationKit).
  const methods = all.filter((m) => m.type !== "platform");
  if (!methods.length) return t(locale, "apply_unknown");
  return methods.map((m) => `• ${escapeHtml(t(locale, `apply_${m.type}`, { value: m.value }))}`).join("\n");
}

/**
 * Apply from Telegram: create the application, prepare the materials right away, and hand the candidate
 * everything needed to send it (message, CV file, a button to the recruiter) plus an "I sent it" button.
 */
async function startApplication(ctx: Context, user: User, matchId: string, methods: Array<{ type: string; value: string }>) {
  const locale = user.locale;
  let application: ApplicationRow | null;
  try {
    ({ application } = await createApplication(user.id, matchId));
  } catch (err) {
    if (!(err instanceof ApplicationError)) throw err;
    const key = {
      likely_scam: "apply_blocked_scam",
      recent_application_to_employer: "apply_blocked_repeat",
      blocked_company: "apply_blocked_company",
    }[err.code as string];
    await ctx.reply(`${t(locale, key ?? "apply_no_method")}\n\n${applyInstructions(locale, methods)}`, {
      parse_mode: "HTML",
      link_preview_options: { is_disabled: true },
    });
    return;
  }
  if (application.status === "preparing") {
    const status = await ctx.reply(t(locale, "preparing_application"));
    application = await prepareApplication(application.id).catch(async () => {
      await enqueue("prepare-application", { applicationId: application!.id });
      return null;
    });
    await ctx.api.deleteMessage(status.chat.id, status.message_id).catch(() => undefined);
  }
  if (!application?.materials) {
    await ctx.reply(t(locale, "application_later"));
    return;
  }
  await sendApplicationKit(ctx, user, application);
}

async function sendApplicationKit(ctx: Context, user: User, app: ApplicationRow) {
  const locale = user.locale;
  if (!(await materialsAreCurrent(app.userId, app.materials))) {
    await ctx.reply(t(locale, "cv_profile_changed"), {
      reply_markup: new InlineKeyboard().url(t(locale, "open_link"), `${config.WEB_APP_URL.replace(/\/$/, "")}/applications/${app.id}`),
    });
    return;
  }
  const m = app.materials!;
  const how = instructionsFor(app);
  // A channel with nothing for the candidate to open (the platform) and automatic sending allowed: offer Send, which
  // approves it with the usual undo window, instead of "I sent it".
  if (!how.link && (await channelState(user.id, app.channel)).effective >= 2) {
    await ctx.reply([`<b>${escapeHtml(t(locale, "application_ready"))}</b>`, escapeHtml(t(locale, `send_how_${app.channel}`))].join("\n"), {
      parse_mode: "HTML",
      link_preview_options: { is_disabled: true },
    });
    await ctx.reply(m.message.body, {
      link_preview_options: { is_disabled: true },
      reply_markup: new InlineKeyboard()
        .text(`✅ ${t(locale, "send_now")}`, `a:${app.id}:send`)
        .row()
        .url(t(locale, "open_link"), `${config.WEB_APP_URL.replace(/\/$/, "")}/applications/${app.id}`),
    });
    return;
  }
  const steps = t(locale, `send_how_${app.channel === "hh" || app.channel === "url" ? "form" : app.channel}`, {
    target: app.channel === "telegram" ? `@${app.target}` : app.target,
    subject: m.message.subject ?? "",
  });
  const removed = app.check?.removed.length ?? 0;
  await ctx.reply(
    [
      `<b>${escapeHtml(t(locale, "application_ready"))}</b>`,
      escapeHtml(steps),
      removed ? `\n${escapeHtml(t(locale, "removed_claims", { count: removed }))}` : "",
    ]
      .filter(Boolean)
      .join("\n"),
    { parse_mode: "HTML", link_preview_options: { is_disabled: true } },
  );
  // The message on its own, so it can be copied or forwarded as is.
  await ctx.reply(m.message.body, { link_preview_options: { is_disabled: true } });
  const pdf = await renderCvPdf(await restoreSourceProjectLinks(app.userId, m.cv), app.language);
  const fileName = `CV_${
    (m.cv.fullName ?? "CV")
      .replace(/[^\p{L}\p{N} _-]/gu, "")
      .trim()
      .replace(/\s+/g, "_") || "CV"
  }.pdf`;
  const keyboard = new InlineKeyboard();
  if (how.link?.startsWith("https://")) keyboard.url(t(locale, app.channel === "telegram" ? "open_chat" : "open_link"), how.link).row();
  keyboard.text(`✅ ${t(locale, "i_sent_it")}`, `a:${app.id}:sent`);
  await ctx.replyWithDocument(new InputFile(pdf, fileName), { reply_markup: keyboard });
}

async function ownedMatch(userId: string, matchId: string) {
  const [row] = await db
    .select({ match: matches, vacancy: vacancies })
    .from(matches)
    .innerJoin(vacancies, eq(vacancies.id, matches.vacancyId))
    .where(and(eq(matches.id, matchId), eq(matches.userId, userId), visibleVacancy(userId)))
    .limit(1);
  return row ?? null;
}

async function imageFromMessage(ctx: Context, msg: Message): Promise<{ type: "image"; mediaType: "image/jpeg"; data: string } | null> {
  const photo = msg.photo?.at(-1);
  if (!photo || !aiStatus().enabled) return null;
  const file = await ctx.api.getFile(photo.file_id);
  if (!file.file_path) return null;
  const res = await fetchTrusted(`https://api.telegram.org/file/bot${config.TELEGRAM_BOT_TOKEN}/${file.file_path}`, {
    maxBytes: 10 * 1024 * 1024,
  });
  return res.status === 200 ? { type: "image", mediaType: "image/jpeg", data: res.body.toString("base64") } : null;
}

/** Checks a forwarded or pasted vacancy for the person as a candidate: a card with Apply, Save and Skip. */
async function checkVacancy(ctx: Context, user: User, message: Message): Promise<unknown> {
  const chatId = ctx.chat!.id;
  const text = message.text ?? message.caption ?? "";
  const image = await imageFromMessage(ctx, message).catch(() => null);
  if (!text.trim() && !image) return ctx.reply(t(user.locale, "not_a_vacancy"));

  const status = await ctx.reply(t(user.locale, "processing_vacancy"));
  const forward = message.forward_origin;
  const forwardUrl =
    forward?.type === "channel" && forward.chat.username ? `https://t.me/${forward.chat.username}/${forward.message_id}` : undefined;
  try {
    const result = await addVacancyFromCandidate(user.id, {
      text,
      url: forwardUrl,
      images: image ? [image] : [],
    });
    await ctx.api.deleteMessage(chatId, status.message_id).catch(() => undefined);
    if (result.status === "not_vacancy") return ctx.reply(t(user.locale, "not_a_vacancy"));
    if (result.status === "unreadable") return ctx.reply(t(user.locale, "link_unreadable"));
    const row = await ownedMatch(user.id, result.matchId);
    if (!row) return;
    const excluded = config.CANDIDATE_ASSESSMENT_MODE === "enabled" ? row.match.assessment?.conflicts[0] : row.match.excludedBy;
    if (excluded) {
      await ctx.reply(
        t(user.locale, "vacancy_hidden", {
          reason: config.CANDIDATE_ASSESSMENT_MODE === "enabled" ? assessmentText(user.locale, excluded) : noteText(user.locale, excluded),
        }),
      );
    }
    await ctx.reply(vacancyCard(user.locale, row.vacancy, row.match), {
      parse_mode: "HTML",
      reply_markup: matchKeyboard(user.locale, row.match.id, row.vacancy.id, forwardUrl ?? (await sourceUrl(row.vacancy.id))),
      link_preview_options: { is_disabled: true },
    });
    if (user.onboardingStep !== "done") await ctx.reply(t(user.locale, "onboarding_needed"), { reply_markup: appButton(user.locale) });
  } catch (err) {
    logger.error({ err }, "Vacancy check from Telegram failed");
    await ctx.api.editMessageText(chatId, status.message_id, t(user.locale, "error")).catch(() => undefined);
  }
}

const updates = new Set<Promise<void>>();

function trackUpdate(work: Promise<void>): Promise<void> {
  updates.add(work);
  const forget = () => updates.delete(work);
  work.then(forget, forget);
  return work;
}

/** Waits for updates that are still being handled. */
export async function updatesSettled(): Promise<void> {
  await Promise.allSettled([...updates]);
}

export function createBot(options: { apiRoot?: string } = {}): Bot {
  const bot = new Bot(config.TELEGRAM_BOT_TOKEN, {
    client: telegramClientOptions(options.apiRoot),
  });
  // A slow answer (a vacancy check) may outlive its webhook request; vercel.ts waits for it before the instance sleeps.
  bot.use((_ctx, next) => trackUpdate(next()));

  bot.command("start", async (ctx) => {
    const user = await account(ctx);
    if (!user) return;
    const payload = ctx.match?.trim() ?? "";
    if (payload.startsWith("link_")) {
      // Never link on Start alone: a link someone else sent would attach this Telegram to their profile.
      // Show which profile asked and link only after the candidate confirms.
      const code = payload.slice(5);
      const target = LINK_CODE_RE.test(code) ? await peekOneTimeCode(code, "telegram_link") : null;
      if (!target) return ctx.reply(t(user.locale, "link_failed"));
      if (target.id === user.id) return ctx.reply(t(user.locale, "link_success"));
      return ctx.reply(t(user.locale, "link_confirm_prompt", { app: config.APP_NAME, account: describeAccountForConfirmation(target) }), {
        reply_markup: new InlineKeyboard()
          .text(`✅ ${t(user.locale, "login_confirm")}`, `lk:${code}:ok`)
          .text(t(user.locale, "login_not_me"), `lk:${code}:no`),
      });
    }
    if (payload.startsWith("login_")) {
      // "Confirm in Telegram" from the website: ask before signing the browser in.
      const request = await findLoginRequest(payload.slice(6));
      if (!request) return ctx.reply(t(user.locale, "login_expired"));
      const prompt = request.device
        ? t(user.locale, "login_confirm_prompt", { app: config.APP_NAME, device: request.device })
        : t(user.locale, "login_confirm_prompt_web", { app: config.APP_NAME });
      return ctx.reply(prompt, {
        reply_markup: new InlineKeyboard()
          .text(`✅ ${t(user.locale, "login_confirm")}`, `lr:${request.id}:ok`)
          .text(t(user.locale, "login_not_me"), `lr:${request.id}:no`),
      });
    }
    if (payload === "hire" && employerSideEnabled(user)) {
      // Employers arrive from "Post a vacancy" links: one message and a button to the hiring workspace.
      const url = new URL("/employer/start", config.WEB_APP_URL).toString();
      const hasCompany = (await companiesFor(user)).length > 0;
      const text = t(user.locale, hasCompany ? "hire_welcome_back" : "hire_welcome", { app: config.APP_NAME });
      if (!url.startsWith("https://"))
        return ctx.reply(`${text}

${url}`);
      return ctx.reply(text, { reply_markup: new InlineKeyboard().webApp(t(user.locale, "hire_open"), url) });
    }
    const isNew = Date.now() - user.createdAt.getTime() < 60_000;
    const text = isNew || user.onboardingStep !== "done" ? t(user.locale, "welcome") : t(user.locale, "welcome_back");
    const tail = config.WEB_APP_URL.startsWith("https://") ? "" : `\n\n${config.WEB_APP_URL}`;
    await ctx.reply(`${text}${tail}\n\n${t(user.locale, "send_vacancy_hint")}`, { reply_markup: appButton(user.locale) });
  });

  bot.command("help", async (ctx) => {
    const user = await account(ctx);
    if (user) await ctx.reply(t(user.locale, "help"));
  });

  bot.command("pause", async (ctx) => {
    const user = await account(ctx);
    if (!user) return;
    await db.update(users).set({ paused: true }).where(eq(users.id, user.id));
    await recordEvent({ userId: user.id, actor: "candidate", type: "assistant.paused", data: { via: "telegram" } });
    await ctx.reply(t(user.locale, "paused"));
  });

  bot.command("resume", async (ctx) => {
    const user = await account(ctx);
    if (!user) return;
    await db.update(users).set({ paused: false }).where(eq(users.id, user.id));
    await recordEvent({ userId: user.id, actor: "candidate", type: "assistant.resumed", data: { via: "telegram" } });
    await ctx.reply(t(user.locale, "resumed"));
  });

  bot.command("login", async (ctx) => {
    const user = await account(ctx);
    if (!user) return;
    await sendLoginLink(user, await createOneTimeCode(user.id, "login", 15));
  });

  bot.command("language", async (ctx) => {
    const user = await account(ctx);
    if (!user) return;
    await ctx.reply(t(user.locale, "choose_language"), {
      reply_markup: new InlineKeyboard().text("O‘zbekcha", "l:uz").text("Русский", "l:ru").text("English", "l:en"),
    });
  });

  bot.command("feed", async (ctx) => {
    const user = await account(ctx);
    if (!user) return;
    if (user.onboardingStep !== "done" && !user.discoveryReady)
      return ctx.reply(t(user.locale, "onboarding_needed"), { reply_markup: appButton(user.locale) });
    await ensureCatalogue(user.id);
    const top = await db
      .select({ match: matches, vacancy: vacancies })
      .from(matches)
      .innerJoin(vacancies, eq(vacancies.id, matches.vacancyId))
      .where(
        and(
          eq(matches.userId, user.id),
          visibleVacancy(user.id),
          eq(matches.decision, "none"),
          config.CANDIDATE_ASSESSMENT_MODE === "enabled"
            ? sql`${matches.assessment}->>'eligibility' = 'eligible'`
            : isNull(matches.excludedBy),
          eq(vacancies.status, "active"),
          sql`(${vacancies.expiresAt} is null or ${vacancies.expiresAt} > now()) and (${vacancies.deadline} is null or ${vacancies.deadline} > now())`,
        ),
      )
      .orderBy(
        config.CANDIDATE_ASSESSMENT_MODE === "enabled" ? sql`(${matches.assessment}->>'rank')::int desc` : desc(matches.score),
        desc(vacancies.id),
      )
      .limit(5);
    if (!top.length) return ctx.reply(t(user.locale, "feed_empty"));
    for (const { match, vacancy } of top) {
      await ctx.reply(vacancyCard(user.locale, vacancy, match), {
        parse_mode: "HTML",
        reply_markup: matchKeyboard(user.locale, match.id, vacancy.id, await sourceUrl(vacancy.id)),
        link_preview_options: { is_disabled: true },
      });
    }
  });

  bot.callbackQuery(/^l:(uz|ru|en)$/, async (ctx) => {
    const user = await account(ctx);
    if (!user) return;
    const locale = ctx.match[1] as Locale;
    await db.update(users).set({ locale }).where(eq(users.id, user.id));
    await ctx.answerCallbackQuery({ text: t(locale, "language_set") });
    await ctx.editMessageText(t(locale, "language_set"));
  });

  bot.callbackQuery(DECISION_RE, async (ctx) => {
    const user = await account(ctx);
    if (!user) return;
    const [, matchId, decision] = ctx.match as RegExpMatchArray as [string, string, "apply" | "save" | "skip"];
    const row = await ownedMatch(user.id, matchId);
    if (!row) return ctx.answerCallbackQuery();
    await db.update(matches).set({ decision, decidedAt: new Date(), updatedAt: new Date() }).where(eq(matches.id, matchId));
    await recordEvent({
      userId: user.id,
      actor: "candidate",
      type: `match.${decision}`,
      entityType: "match",
      entityId: matchId,
      data: { via: "telegram" },
    });
    if (decision === "save") return ctx.answerCallbackQuery({ text: t(user.locale, "saved") });
    await ctx.answerCallbackQuery();
    if (decision === "skip") {
      await ctx.editMessageReplyMarkup({
        reply_markup: new InlineKeyboard()
          .text(t(user.locale, "reason_role"), `r:${matchId}:role`)
          .text(t(user.locale, "reason_salary"), `r:${matchId}:salary`)
          .row()
          .text(t(user.locale, "reason_location"), `r:${matchId}:location`)
          .text(t(user.locale, "reason_company"), `r:${matchId}:company`)
          .text(t(user.locale, "reason_other"), `r:${matchId}:other`),
      });
      return ctx.reply(t(user.locale, "skipped"));
    }
    await ctx.editMessageReplyMarkup({ reply_markup: undefined });
    await startApplication(ctx, user, matchId, row.vacancy.applyMethods);
  });

  bot.callbackQuery(SENT_RE, async (ctx) => {
    const user = await account(ctx);
    if (!user) return;
    const applicationId = ctx.match[1]!;
    try {
      await markSent(user.id, applicationId, "telegram");
      await ctx.answerCallbackQuery({ text: t(user.locale, "marked_sent") });
      await ctx.editMessageReplyMarkup({ reply_markup: undefined });
      await ctx.reply(t(user.locale, "marked_sent"));
    } catch (err) {
      await ctx.answerCallbackQuery({ text: err instanceof ApplicationError ? err.message : t(user.locale, "error") });
    }
  });

  bot.callbackQuery(LOGIN_RE, async (ctx) => {
    const user = await account(ctx);
    if (!user) return;
    const confirm = ctx.match[2] === "ok";
    const done = await answerLoginRequest(ctx.match[1]!, user, confirm);
    await ctx.answerCallbackQuery();
    await ctx.editMessageReplyMarkup({ reply_markup: undefined }).catch(() => undefined);
    await ctx.reply(t(user.locale, !done ? "login_expired" : confirm ? "login_confirmed" : "login_declined"));
  });

  bot.callbackQuery(LINK_RE, async (ctx) => {
    const user = await account(ctx);
    if (!user) return;
    const [, code, answer] = ctx.match as RegExpMatchArray as [string, string, "ok" | "no"];
    await ctx.answerCallbackQuery();
    await ctx.editMessageReplyMarkup({ reply_markup: undefined }).catch(() => undefined);
    if (answer === "no") {
      // Use the code up so the same link cannot be tried again.
      await consumeOneTimeCode(code, "telegram_link").catch(() => undefined);
      return ctx.reply(t(user.locale, "link_declined"));
    }
    try {
      const webUserId = await consumeOneTimeCode(code, "telegram_link");
      await linkTelegram(webUserId, { id: ctx.from.id, username: ctx.from.username });
      const linked = await db.query.users.findFirst({ where: eq(users.id, webUserId) });
      return ctx.reply(t(linked?.locale ?? user.locale, "link_success"));
    } catch (err) {
      return ctx.reply(t(user.locale, err instanceof AuthError && err.code === "telegram_in_use" ? "telegram_in_use" : "link_failed"));
    }
  });

  bot.callbackQuery(CHECK_IN_RE, async (ctx) => {
    const user = await account(ctx);
    if (!user) return;
    const answer = ctx.match[2] as "responded" | "interview" | "rejected" | "waiting";
    try {
      const result = await answerCheckIn(user.id, ctx.match[1]!, answer);
      await ctx.answerCallbackQuery();
      await ctx.editMessageReplyMarkup({ reply_markup: undefined }).catch(() => undefined);
      await ctx.reply(t(user.locale, result === "draft_ready" ? "fu_waiting_reply" : "fu_saved"), { reply_markup: appButton(user.locale) });
    } catch {
      await ctx.answerCallbackQuery({ text: t(user.locale, "error") });
    }
  });

  bot.callbackQuery(SEND_RE, async (ctx) => {
    const user = await account(ctx);
    if (!user) return;
    try {
      const app = await approveApplication(user.id, ctx.match[1]!);
      const vacancy = await db.query.vacancies.findFirst({ where: eq(vacancies.id, app.vacancyId) });
      await ctx.answerCallbackQuery();
      await ctx.editMessageReplyMarkup({ reply_markup: undefined }).catch(() => undefined);
      await ctx.reply(
        t(user.locale, "scheduled_note", {
          job: jobLabel(vacancy?.title ?? "", vacancy?.company ?? null),
          time: localTime(app.sendAt!.toISOString()),
        }),
        { reply_markup: new InlineKeyboard().text(`↩ ${t(user.locale, "undo")}`, `u:${app.id}`) },
      );
    } catch (err) {
      const known = err instanceof ApplicationError || err instanceof SendingError;
      await ctx.answerCallbackQuery({ text: known ? err.message : t(user.locale, "error") });
    }
  });

  bot.callbackQuery(UNDO_RE, async (ctx) => {
    const user = await account(ctx);
    if (!user) return;
    try {
      await undoApplication(user.id, ctx.match[1]!);
      await ctx.answerCallbackQuery();
      await ctx.editMessageReplyMarkup({ reply_markup: undefined }).catch(() => undefined);
      await ctx.reply(t(user.locale, "undone"));
    } catch (err) {
      const late = err instanceof SendingError && err.code === "too_late";
      await ctx.answerCallbackQuery({ text: t(user.locale, late ? "undo_too_late" : "error") });
    }
  });

  bot.callbackQuery(REASON_RE, async (ctx) => {
    const user = await account(ctx);
    if (!user) return;
    const [, matchId, reason] = ctx.match as RegExpMatchArray as [string, string, string];
    const row = await ownedMatch(user.id, matchId);
    if (row) {
      await db.update(matches).set({ skipReason: reason, updatedAt: new Date() }).where(eq(matches.id, matchId));
      await recordEvent({
        userId: user.id,
        actor: "candidate",
        type: "match.skip_reason",
        entityType: "match",
        entityId: matchId,
        data: { reason },
      });
    }
    await ctx.answerCallbackQuery({ text: t(user.locale, "thanks_feedback") });
    await ctx.editMessageReplyMarkup({ reply_markup: undefined });
  });

  // Applicant cards, forwarded posts and voice notes from company members, /hire (HIRING_PLAN.md H5).
  registerHiring(bot, { account, checkAsCandidate: checkVacancy, allowCheck });
  // CVs and photos from company members: add them as applicants, or make a vacancy draft (HIRING_PLAN.md H6).
  registerAdded(bot, { account, checkAsCandidate: checkVacancy, allowCheck });

  // Any other message: treat it as a vacancy to check (forwarded post, pasted text, link, or screenshot). A company
  // member is first asked whether they are hiring or looking for work (H5).
  bot.on(["message:text", "message:photo", "message:caption"], async (ctx) => {
    const user = await account(ctx);
    if (!user || !ctx.message) return;
    if (ctx.message.text?.startsWith("/")) return;
    if (!allowCheck(ctx.from!.id)) return;
    if (await offerHiringChoice(ctx, user, ctx.message)) return;
    await checkVacancy(ctx, user, ctx.message);
  });

  bot.catch((err) => logger.error({ err: err.error, update: err.ctx.update.update_id }, "Bot error"));
  return bot;
}

export async function startBot(): Promise<Bot | null> {
  if (!config.TELEGRAM_BOT_TOKEN) {
    logger.warn("TELEGRAM_BOT_TOKEN is not set; the Telegram bot is off");
    return null;
  }
  const bot = createBot();
  await bot.api.setMyCommands([
    { command: "feed", description: "Best matching jobs / Лучшие вакансии / Mos vakansiyalar" },
    { command: "hire", description: "Your live vacancies / Ваши вакансии / Vakansiyalaringiz" },
    { command: "pause", description: "Pause the assistant" },
    { command: "resume", description: "Resume the assistant" },
    { command: "login", description: "Sign-in link for the web app" },
    { command: "language", description: "Change language" },
    { command: "help", description: "Help" },
  ]);
  if (config.TELEGRAM_WEBHOOK_URL) {
    // Production: Telegram pushes updates to the API process (POST /telegram/webhook); nothing polls.
    await bot.api.setWebhook(config.TELEGRAM_WEBHOOK_URL, { secret_token: config.TELEGRAM_WEBHOOK_SECRET });
    logger.info("Telegram bot webhook registered");
    return null;
  }
  void bot.start({ drop_pending_updates: false, onStart: (me) => logger.info(`Telegram bot @${me.username} started`) });
  return bot;
}
