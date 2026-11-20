/**
 * Adding CVs from Telegram (HIRING_PLAN.md H6 step 8). A company member sends the bot a PDF, a DOCX or a photo.
 *
 * - **Documents:** "Add this CV as an applicant to:" with up to 8 live vacancies, [It's a vacancy I'm hiring for]
 *   (its text goes through paste-to-fill into a draft) and [Cancel].
 * - **Photos:** "What is this?" [A CV for one of my vacancies] [A vacancy I'm hiring for] (the H2 draft from a photo)
 *   [Something else] (today's behaviour: the vacancy check for the person as a candidate).
 * - **Before adding:** "Only add CVs that people sent you for this vacancy." [Add]. **After:** "Added. I'll send the
 *   card when it's read." The H5 card follows once the CV is read and checked.
 *
 * Like the H5 flows, nothing is kept between taps: the bot's question replies to the member's message, and each
 * answer reads the file back from `reply_to_message`. Every tap checks the member again (`telegramMember`), and the
 * vacancy is looked up by its id and the member's companies together.
 */
import { and, desc, eq, inArray } from "drizzle-orm";
import { InlineKeyboard, type Bot, type Context } from "grammy";
import type { Message } from "grammy/types";
import { config } from "../config.js";
import { db } from "../db/client.js";
import { postings, vacancies, type Locale } from "../db/schema.js";
import { ApiError } from "../http/errors.js";
import { t } from "../i18n.js";
import { fetchTrusted } from "../lib/http.js";
import { sniffFileType } from "../lib/storage.js";
import type { User } from "../modules/auth/service.js";
import { ADDED_MAX_BYTES, addApplicants } from "../modules/employers/added.js";
import {
  draftFromTelegramPhoto,
  draftFromTelegramPost,
  telegramCompanies,
  telegramMember,
  type TelegramDraft,
} from "../modules/employers/drafts.js";
import { readDocument } from "../modules/profile/cv.js";
import type { HiringDeps } from "./hiring.js";

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
/** `hd:<postingId>` this vacancy (asks to confirm), `hd:v` a vacancy I'm hiring for, `hd:x` cancel. */
const DOC_RE = new RegExp(`^hd:(v|x|${UUID})$`);
/** `hk:<postingId>` confirmed: add it. */
const ADD_RE = new RegExp(`^hk:(${UUID})$`);
/** Photo: `hf:c` a CV, `hf:v` a vacancy I'm hiring for, `hf:o` something else. */
const PHOTO_RE = /^hf:(c|v|o)$/;
/** The company for a vacancy draft from a document or a photo. */
const DRAFT_RE = new RegExp(`^hw:(${UUID})$`);
/** Live vacancies offered as buttons. */
export const MAX_VACANCY_BUTTONS = 8;
const MAX_COMPANY_BUTTONS = 8;

/** The member's message the bot's question replied to: the document or the photo. */
function original(ctx: Context): Message | undefined {
  const message = ctx.callbackQuery?.message;
  return message && "reply_to_message" in message ? message.reply_to_message : undefined;
}

const edit = (ctx: Context, text: string, keyboard?: InlineKeyboard) =>
  ctx.editMessageText(text, keyboard ? { reply_markup: keyboard } : undefined).catch(() => undefined);

/** The member's live vacancies across their companies, newest first. */
async function liveVacancies(user: User) {
  const companies = await telegramCompanies(user);
  if (!companies.length) return [];
  return db
    .select({ id: postings.id, title: vacancies.title })
    .from(postings)
    .innerJoin(vacancies, eq(vacancies.id, postings.vacancyId))
    .where(
      and(
        inArray(
          postings.companyId,
          companies.map((c) => c.id),
        ),
        eq(postings.status, "published"),
      ),
    )
    .orderBy(desc(postings.publishedAt), desc(postings.id))
    .limit(MAX_VACANCY_BUTTONS);
}

/** "Add this CV as an applicant to:" with the live vacancies, a vacancy of my own, and Cancel. */
async function vacancyChoice(user: User, withDraft: boolean): Promise<{ text: string; keyboard: InlineKeyboard }> {
  const live = await liveVacancies(user);
  const kb = new InlineKeyboard();
  for (const v of live) kb.text(v.title.slice(0, 60), `hd:${v.id}`).row();
  if (withDraft) kb.text(t(user.locale, "added_its_vacancy"), "hd:v").row();
  kb.text(t(user.locale, "card_cancel"), "hd:x");
  return { text: t(user.locale, live.length ? "added_ask_doc" : "added_no_vacancies"), keyboard: kb };
}

/** Downloads a file the member sent, up to the size we accept. Null when Telegram does not give it. */
async function download(ctx: Context, fileId: string): Promise<Buffer | null> {
  const file = await ctx.api.getFile(fileId);
  if (!file.file_path) return null;
  const res = await fetchTrusted(`https://api.telegram.org/file/bot${config.TELEGRAM_BOT_TOKEN}/${file.file_path}`, {
    maxBytes: ADDED_MAX_BYTES,
  });
  return res.status === 200 ? res.body : null;
}

/** The CV file in the member's message: a document, or the largest size of a photo. */
async function fileOf(ctx: Context, message: Message): Promise<Buffer | null> {
  const id = message.document?.file_id ?? message.photo?.at(-1)?.file_id;
  if (!id) return null;
  if ((message.document?.file_size ?? 0) > ADDED_MAX_BYTES) return null;
  return download(ctx, id).catch(() => null);
}

async function answerDraft(ctx: Context, locale: Locale, result: TelegramDraft) {
  if (result.ok) {
    const path = `/employer/vacancies/${result.postingId}/edit`;
    const url = `${config.WEB_APP_URL.replace(/\/$/, "")}${path}`;
    const key = result.read ? "hire_draft_ready" : "hire_draft_unread";
    const kb = config.WEB_APP_URL.startsWith("https://") ? new InlineKeyboard().webApp(t(locale, "hire_draft_open"), url) : undefined;
    return kb ? ctx.reply(t(locale, key), { reply_markup: kb }) : ctx.reply(`${t(locale, key)}\n\n${url}`);
  }
  const key = {
    no_access: "card_open_app",
    too_many_drafts: "hire_too_many_drafts",
    rate_limited: "hire_rate_limited",
    not_drafted: "voice_send_text",
  }[result.code];
  return ctx.reply(t(locale, key));
}

/** A vacancy from the member's document (paste-to-fill on its text) or photo (the H2 draft from a photo). */
async function draftFrom(ctx: Context, user: User, companyId: string) {
  const message = original(ctx);
  if (!message) return edit(ctx, t(user.locale, "hire_send_again"));
  await edit(ctx, t(user.locale, "hire_making_draft"));
  const data = await fileOf(ctx, message);
  if (!data) return ctx.reply(t(user.locale, "added_bad_file"));
  if (message.photo) {
    const type = sniffFileType(data);
    if (type !== "image/jpeg" && type !== "image/png" && type !== "image/webp") return ctx.reply(t(user.locale, "added_bad_file"));
    const image = { type: "image" as const, mediaType: type, data: data.toString("base64") };
    return answerDraft(ctx, user.locale, await draftFromTelegramPhoto(user.id, companyId, image, message.caption ?? ""));
  }
  const type = sniffFileType(data);
  if (type !== "application/pdf" && type !== "application/vnd.openxmlformats-officedocument.wordprocessingml.document") {
    return ctx.reply(t(user.locale, "added_bad_file"));
  }
  const text = await readDocument(data, type)
    .then((r) => r.text)
    .catch(() => "");
  if (text.trim().length < 40) return ctx.reply(t(user.locale, "voice_send_text"));
  return answerDraft(ctx, user.locale, await draftFromTelegramPost(user.id, companyId, text));
}

/** One company: draft for it. Several: "Which company?" with one button each. */
async function pickCompanyForDraft(ctx: Context, user: User) {
  const companies = await telegramCompanies(user);
  if (!companies.length) return edit(ctx, t(user.locale, "card_open_app"));
  if (companies.length === 1) return draftFrom(ctx, user, companies[0]!.id);
  const kb = new InlineKeyboard();
  for (const c of companies.slice(0, MAX_COMPANY_BUTTONS)) kb.text(c.name.slice(0, 60), `hw:${c.id}`).row();
  return edit(ctx, t(user.locale, "hire_which_company"), kb);
}

const ADD_ERRORS: Record<string, string> = {
  added_limit: "added_limit",
  unsupported_file: "added_bad_file",
  file_too_large: "added_bad_file",
  posting_not_open: "card_open_app",
  not_found: "card_open_app",
};

export function registerAdded(bot: Bot, deps: HiringDeps): void {
  bot.on("message:document", async (ctx, next) => {
    const user = await deps.account(ctx);
    if (!user || !(await telegramCompanies(user)).length) return next();
    if (!deps.allowCheck(ctx.from.id)) return;
    const choice = await vacancyChoice(user, true);
    return ctx.reply(choice.text, { reply_parameters: { message_id: ctx.message.message_id }, reply_markup: choice.keyboard });
  });

  bot.on("message:photo", async (ctx, next) => {
    const user = await deps.account(ctx);
    // People who are not company members keep today's behaviour (the vacancy check).
    if (!user || !(await telegramCompanies(user)).length) return next();
    if (!deps.allowCheck(ctx.from.id)) return;
    return ctx.reply(t(user.locale, "added_photo_ask"), {
      reply_parameters: { message_id: ctx.message.message_id },
      reply_markup: new InlineKeyboard()
        .text(t(user.locale, "added_photo_cv"), "hf:c")
        .row()
        .text(t(user.locale, "added_photo_vacancy"), "hf:v")
        .row()
        .text(t(user.locale, "added_photo_other"), "hf:o"),
    });
  });

  bot.callbackQuery(PHOTO_RE, async (ctx) => {
    const user = await deps.account(ctx);
    if (!user) return;
    await ctx.answerCallbackQuery();
    const choice = ctx.match[1]!;
    if (choice === "o") {
      const message = original(ctx);
      await ctx.editMessageReplyMarkup({ reply_markup: undefined }).catch(() => undefined);
      if (!message) return ctx.reply(t(user.locale, "hire_send_again"));
      return deps.checkAsCandidate(ctx, user, message);
    }
    if (choice === "v") return pickCompanyForDraft(ctx, user);
    const next = await vacancyChoice(user, false);
    return edit(ctx, next.text, next.keyboard);
  });

  bot.callbackQuery(DOC_RE, async (ctx) => {
    const user = await deps.account(ctx);
    if (!user) return;
    await ctx.answerCallbackQuery();
    const choice = ctx.match[1]!;
    if (choice === "x") return edit(ctx, t(user.locale, "added_cancelled"));
    if (choice === "v") return pickCompanyForDraft(ctx, user);
    return edit(
      ctx,
      t(user.locale, "added_consent"),
      new InlineKeyboard().text(`✅ ${t(user.locale, "added_add")}`, `hk:${choice}`).text(t(user.locale, "card_cancel"), "hd:x"),
    );
  });

  bot.callbackQuery(DRAFT_RE, async (ctx) => {
    const user = await deps.account(ctx);
    if (!user) return;
    await ctx.answerCallbackQuery();
    return draftFrom(ctx, user, ctx.match[1]!);
  });

  bot.callbackQuery(ADD_RE, async (ctx) => {
    const user = await deps.account(ctx);
    if (!user) return;
    const postingId = ctx.match[1]!;
    const posting = await db.query.postings.findFirst({ where: eq(postings.id, postingId), columns: { companyId: true } });
    const access = posting ? await telegramMember(user.id, posting.companyId) : null;
    if (!access) return ctx.answerCallbackQuery({ text: t(user.locale, "card_open_app"), show_alert: true });
    await ctx.answerCallbackQuery();
    const message = original(ctx);
    if (!message) return edit(ctx, t(user.locale, "hire_send_again"));
    const data = await fileOf(ctx, message);
    if (!data) return edit(ctx, t(user.locale, "added_bad_file"));
    try {
      await addApplicants(access.company, postingId, [{ data }], user.id, "telegram");
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      return edit(ctx, t(user.locale, ADD_ERRORS[err.code] ?? "card_open_app"));
    }
    return edit(ctx, t(user.locale, "added_done"));
  });
}
