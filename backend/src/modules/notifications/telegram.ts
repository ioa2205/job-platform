/**
 * Telegram rendering helpers (vacancy cards, match buttons) and sign-in links sent through the bot.
 * Works in any process (API, worker, bot) because it only needs the bot token, not a running bot.
 */
import { and, eq, isNotNull, ne } from "drizzle-orm";
import { InlineKeyboard, type Api } from "grammy";
import { config } from "../../config.js";
import { createTelegramApi } from "../../bot/transport.js";
import { db } from "../../db/client.js";
import { listings, sources, type matches, type users, type vacancies, vacancyListings, type Locale } from "../../db/schema.js";
import { noteText, t } from "../../i18n.js";
import { assessmentText } from "../matching/copy.js";

type VacancyRow = typeof vacancies.$inferSelect;
type MatchRow = typeof matches.$inferSelect;
type UserRow = typeof users.$inferSelect;

let api: Api | null = null;
export function botApi(): Api | null {
  if (!config.TELEGRAM_BOT_TOKEN) return null;
  return (api ??= createTelegramApi());
}

export const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const webAppIsPublic = () => config.WEB_APP_URL.startsWith("https://");

function formatAmount(n: number): string {
  return Math.round(n)
    .toLocaleString("ru-RU")
    .replace(/\u00A0|\u202F/g, " ");
}

export function formatSalary(
  v: Pick<VacancyRow, "salaryMin" | "salaryMax" | "salaryCurrency" | "salaryNegotiable">,
  locale: Locale,
): string {
  if (v.salaryMin === null && v.salaryMax === null) return t(locale, v.salaryNegotiable ? "salary_negotiable_short" : "salary_unknown");
  const unit =
    v.salaryCurrency === "USD"
      ? "$"
      : v.salaryCurrency === "EUR"
        ? "€"
        : v.salaryCurrency === "RUB"
          ? "₽"
          : locale === "ru"
            ? "сум"
            : "so‘m";
  const prefix = unit.length === 1 ? unit : "";
  const suffix = unit.length === 1 ? "" : ` ${unit}`;
  if (v.salaryMin !== null && v.salaryMax !== null && v.salaryMin !== v.salaryMax) {
    return `${prefix}${formatAmount(v.salaryMin)} – ${prefix}${formatAmount(v.salaryMax)}${suffix}`;
  }
  const amount = v.salaryMax ?? v.salaryMin!;
  const from = v.salaryMax === null ? (locale === "ru" ? "от " : locale === "en" ? "from " : "") : "";
  const uzFrom = v.salaryMax === null && locale === "uz" ? " dan" : "";
  return `${from}${prefix}${formatAmount(amount)}${suffix}${uzFrom}`;
}

export function vacancyCard(
  locale: Locale,
  v: VacancyRow,
  m: Pick<MatchRow, "level" | "score" | "reasons" | "gaps" | "unknowns"> & Partial<Pick<MatchRow, "assessment">>,
  header?: string,
): string {
  const lines: string[] = [];
  if (header) lines.push(`<b>${escapeHtml(header)}</b>`, "");
  lines.push(`<b>${escapeHtml(v.title)}</b>`);
  const meta = [v.company, v.city]
    .filter(Boolean)
    .map((x) => escapeHtml(x!))
    .join(" · ");
  if (meta) lines.push(meta);
  lines.push(`💰 ${escapeHtml(formatSalary(v, locale))}`);
  if (config.CANDIDATE_ASSESSMENT_MODE === "enabled" && m.assessment) {
    lines.push(`🎯 ${escapeHtml(assessmentText(locale, m.assessment.fit))}`);
    lines.push(escapeHtml(assessmentText(locale, "confidence")));
    for (const r of m.assessment.reasons.slice(0, 1)) lines.push(`✅ ${escapeHtml(assessmentText(locale, r))}`);
    for (const u of m.assessment.uncertainties.slice(0, 1)) lines.push(`❔ ${escapeHtml(assessmentText(locale, u))}`);
    lines.push(escapeHtml(assessmentText(locale, "next")));
  } else {
    lines.push(`🎯 ${t(locale, `level_${m.level}`)} (${m.score}/100)`);
    for (const r of m.reasons.slice(0, 2)) lines.push(`✅ ${escapeHtml(noteText(locale, r))}`);
    for (const g of m.gaps.slice(0, 1)) lines.push(`⚠️ ${escapeHtml(noteText(locale, g))}`);
    for (const u of m.unknowns.slice(0, 1)) lines.push(`❔ ${escapeHtml(noteText(locale, u))}`);
  }
  if (v.flags.some((f) => f.severity === "warning"))
    lines.push(
      "🚩 " +
        (locale === "ru"
          ? "Проверьте работодателя внимательно"
          : locale === "en"
            ? "Check this employer carefully"
            : "Ish beruvchini diqqat bilan tekshiring"),
    );
  return lines.join("\n");
}

export async function sourceUrl(vacancyId: string): Promise<string | null> {
  const [row] = await db
    .select({ url: listings.url })
    .from(vacancyListings)
    .innerJoin(listings, eq(listings.id, vacancyListings.listingId))
    .innerJoin(sources, eq(sources.id, listings.sourceId))
    .where(and(eq(vacancyListings.vacancyId, vacancyId), isNotNull(listings.url), ne(sources.kind, "manual")))
    .limit(1);
  return row?.url ?? null;
}

export function matchKeyboard(locale: Locale, matchId: string, vacancyId: string, source: string | null): InlineKeyboard {
  const kb = new InlineKeyboard()
    .text(`✅ ${t(locale, "apply")}`, `m:${matchId}:apply`)
    .text(`⭐ ${t(locale, "save")}`, `m:${matchId}:save`)
    .text(`✖ ${t(locale, "skip")}`, `m:${matchId}:skip`);
  const row2: Array<[string, string]> = [];
  if (webAppIsPublic()) row2.push([t(locale, "details"), `${config.WEB_APP_URL}/jobs/${vacancyId}`]);
  if (source?.startsWith("https://")) row2.push([t(locale, "source"), source]);
  if (row2.length) {
    kb.row();
    for (const [label, url] of row2) kb.url(label, url);
  }
  return kb;
}

export async function sendLoginLink(user: UserRow, code: string): Promise<void> {
  const bot = botApi();
  if (!bot || !user.telegramId) return;
  const url = `${config.WEB_APP_URL}/auth/magic?code=${encodeURIComponent(code)}`;
  const text = `${t(user.locale, "login_link")}\n\n${webAppIsPublic() ? "" : escapeHtml(url)}`;
  await bot.sendMessage(user.telegramId, text, {
    parse_mode: "HTML",
    reply_markup: webAppIsPublic() ? new InlineKeyboard().url(t(user.locale, "sign_in"), url) : undefined,
    link_preview_options: { is_disabled: true },
  });
}
