/**
 * Messages the assistant sends through the Telegram bot: match alerts, daily digests, sign-in links.
 * Works in any process (API, worker, bot) because it only needs the bot token, not a running bot.
 */
import { and, desc, eq, gte, isNull, isNotNull } from "drizzle-orm";
import { Api, InlineKeyboard } from "grammy";
import { config } from "../../config.js";
import { db } from "../../db/client.js";
import { listings, matches, preferences, users, vacancies, vacancyListings, type Locale } from "../../db/schema.js";
import { noteText, t } from "../../i18n.js";
import { logger } from "../../logger.js";
import { recordEvent } from "../events/service.js";

type VacancyRow = typeof vacancies.$inferSelect;
type MatchRow = typeof matches.$inferSelect;
type UserRow = typeof users.$inferSelect;

let api: Api | null = null;
export function botApi(): Api | null {
  if (!config.TELEGRAM_BOT_TOKEN) return null;
  return (api ??= new Api(config.TELEGRAM_BOT_TOKEN));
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
  m: Pick<MatchRow, "level" | "score" | "reasons" | "gaps" | "unknowns">,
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
  lines.push(`🎯 ${t(locale, `level_${m.level}`)} (${m.score}/100)`);
  for (const r of m.reasons.slice(0, 2)) lines.push(`✅ ${escapeHtml(noteText(locale, r))}`);
  for (const g of m.gaps.slice(0, 1)) lines.push(`⚠️ ${escapeHtml(noteText(locale, g))}`);
  for (const u of m.unknowns.slice(0, 1)) lines.push(`❔ ${escapeHtml(noteText(locale, u))}`);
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
    .where(and(eq(vacancyListings.vacancyId, vacancyId), isNotNull(listings.url)))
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

/** Instant alert for a strong new match. Respects pause, alert settings and prior decisions. */
export async function sendMatchAlert(matchId: string): Promise<boolean> {
  const bot = botApi();
  if (!bot) return false;
  const row = await db
    .select({ match: matches, vacancy: vacancies, user: users, prefs: preferences })
    .from(matches)
    .innerJoin(vacancies, eq(vacancies.id, matches.vacancyId))
    .innerJoin(users, eq(users.id, matches.userId))
    .leftJoin(preferences, eq(preferences.userId, matches.userId))
    .where(eq(matches.id, matchId))
    .limit(1);
  const r = row[0];
  if (!r || !r.user.telegramId || r.user.paused || r.match.notifiedAt || r.match.decision !== "none" || r.match.excludedBy) return false;
  const instant = r.prefs?.instantAlerts ?? true;
  const minScore = r.prefs?.alertMinScore ?? 75;
  if (!instant || r.match.score < minScore) return false;

  const source = await sourceUrl(r.vacancy.id);
  await bot.sendMessage(r.user.telegramId, vacancyCard(r.user.locale, r.vacancy, r.match, t(r.user.locale, "new_match")), {
    parse_mode: "HTML",
    reply_markup: matchKeyboard(r.user.locale, r.match.id, r.vacancy.id, source),
    link_preview_options: { is_disabled: true },
  });
  await db.update(matches).set({ notifiedAt: new Date() }).where(eq(matches.id, matchId));
  await recordEvent({ userId: r.user.id, actor: "assistant", type: "match.alert_sent", entityType: "match", entityId: matchId });
  return true;
}

function localHour(timeZone: string, now = new Date()): number {
  return Number(new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", hourCycle: "h23" }).format(now));
}

/** Daily shortlist for candidates whose chosen hour is now. Runs hourly. */
export async function sendDigests(now = new Date()): Promise<number> {
  const bot = botApi();
  if (!bot) return 0;
  const hour = localHour(config.TIMEZONE, now);
  const recipients = await db
    .select({ user: users })
    .from(users)
    .innerJoin(preferences, eq(preferences.userId, users.id))
    .where(and(isNotNull(users.telegramId), eq(users.paused, false), eq(users.onboardingStep, "done"), eq(preferences.digestHour, hour)));
  let sent = 0;
  for (const { user } of recipients) {
    const top = await db
      .select({ match: matches, vacancy: vacancies })
      .from(matches)
      .innerJoin(vacancies, eq(vacancies.id, matches.vacancyId))
      .where(
        and(
          eq(matches.userId, user.id),
          eq(matches.decision, "none"),
          isNull(matches.notifiedAt),
          isNull(matches.excludedBy),
          gte(matches.score, 45),
          eq(vacancies.status, "active"),
          gte(matches.createdAt, new Date(now.getTime() - 7 * 86_400_000)),
        ),
      )
      .orderBy(desc(matches.score), desc(matches.createdAt))
      .limit(5);
    if (!top.length) continue;
    try {
      await bot.sendMessage(user.telegramId!, `<b>${escapeHtml(t(user.locale, "digest_title", { count: top.length }))}</b>`, {
        parse_mode: "HTML",
      });
      for (const { match, vacancy } of top) {
        const source = await sourceUrl(vacancy.id);
        await bot.sendMessage(user.telegramId!, vacancyCard(user.locale, vacancy, match), {
          parse_mode: "HTML",
          reply_markup: matchKeyboard(user.locale, match.id, vacancy.id, source),
          link_preview_options: { is_disabled: true },
        });
        await db.update(matches).set({ notifiedAt: now }).where(eq(matches.id, match.id));
      }
      await recordEvent({ userId: user.id, actor: "assistant", type: "digest.sent", data: { count: top.length } });
      sent++;
    } catch (err) {
      logger.warn({ err, userId: user.id }, "Digest delivery failed");
    }
  }
  return sent;
}
