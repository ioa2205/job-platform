import { localeInfo, type Locale, type Translator } from "@/i18n";
import { formatDate } from "./date-format";
export { formatDate } from "./date-format";

export function formatDay(iso: string, locale: Locale, now = Date.now()): string {
  const date = new Date(iso);
  return formatDate(date, locale, {
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(date.getFullYear() !== new Date(now).getFullYear() ? { year: "numeric" as const } : {}),
  });
}

export function formatAgo(iso: string, now: number, locale: Locale): string {
  const elapsed = Math.max(0, now - new Date(iso).getTime());
  if (elapsed >= 7 * 86_400_000) return formatDay(iso, locale, now);
  const rtf = new Intl.RelativeTimeFormat(localeInfo[locale].tag, { numeric: "auto" });
  if (elapsed < 3_600_000) return rtf.format(-Math.floor(elapsed / 60_000), "minute");
  if (elapsed < 86_400_000) return rtf.format(-Math.floor(elapsed / 3_600_000), "hour");
  return rtf.format(-Math.floor(elapsed / 86_400_000), "day");
}

export function formatTime(iso: string, locale: Locale): string {
  return new Intl.DateTimeFormat(localeInfo[locale].tag, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
}

export function dayLabel(iso: string, now: number, locale: Locale, t: Translator["t"]): string {
  const day = new Date(iso).toDateString();
  const current = new Date(now);
  if (day === current.toDateString()) return t("today.day.today");
  current.setDate(current.getDate() + 1);
  return day === current.toDateString() ? t("today.day.tomorrow") : formatDay(iso, locale, now);
}

export function greetingFor(hour: number): "morning" | "afternoon" | "evening" {
  return hour >= 5 && hour < 12 ? "morning" : hour >= 12 && hour < 18 ? "afternoon" : "evening";
}
