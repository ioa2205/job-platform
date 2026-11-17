import type { Match, MatchNote, VacancyDetail, VacancySummary } from "@/api/types";
import { localeInfo, type Translator } from "@/i18n";

type Salary = Pick<VacancySummary, "salaryMin" | "salaryMax" | "salaryCurrency" | "salaryPeriod">;
const periods = ["month", "hour", "day", "week", "year", "project"] as const;
export function salaryPeriod(value: string | null, t: Translator["t"]): string | null {
  const period = periods.find((p) => p === value);
  return period ? t(`money.period.${period}`) : null;
}

export function formatSalary(v: Salary, i18n: Translator): { amount: string; period: string | null } | null {
  const { salaryMin: min, salaryMax: max, salaryCurrency: currency } = v;
  if (min === null && max === null) return null;
  const { t, locale } = i18n;
  const tag = localeInfo[locale].tag;
  const millions = currency === "UZS" && (min === null || min >= 1_000_000) && (max === null || max >= 1_000_000);
  const number = (n: number) =>
    new Intl.NumberFormat(tag, { maximumFractionDigits: millions ? 1 : 0 }).format(millions ? n / 1_000_000 : n);
  const amount = (n: number) =>
    currency && ["USD", "EUR", "RUB"].includes(currency)
      ? new Intl.NumberFormat(tag, { style: "currency", currency, maximumFractionDigits: 0 }).format(n)
      : number(n);
  let text =
    min !== null && max !== null
      ? min === max
        ? amount(min)
        : t("money.range", { from: amount(min), to: amount(max) })
      : amount((min ?? max)!);
  if (currency === "UZS") text = millions ? t("money.millionUzs", { amount: text }) : `${text} ${t("money.uzs")}`;
  if (min === null) text = t("money.upTo", { amount: text });
  else if (max === null) text = t("money.from", { amount: text });
  return { amount: text, period: salaryPeriod(v.salaryPeriod, t) };
}

export function salaryBasis(
  v: Pick<VacancyDetail, keyof Salary | "salaryGross" | "salaryText" | "salaryNegotiable">,
  t: Translator["t"],
): string {
  if (v.salaryMin === null && v.salaryMax === null) return t(v.salaryNegotiable ? "money.negotiable" : "money.notStated");
  return [
    salaryPeriod(v.salaryPeriod, t),
    v.salaryGross === null ? null : t(v.salaryGross ? "money.beforeTax" : "money.afterTax"),
    v.salaryText ? t("money.asStated") : null,
  ]
    .filter(Boolean)
    .join(", ");
}

export function workFormat(value: string | null, t: Translator["t"]): string {
  return value === "office" || value === "hybrid" || value === "remote" ? t(`work.format.${value}`) : "";
}

export function workSchedule(value: string | null, t: Translator["t"]): string {
  return value === "full_time" || value === "part_time" || value === "shift" || value === "flexible" ? t(`work.schedule.${value}`) : "";
}

export function placeLine(v: Pick<VacancySummary, "city" | "workFormat">, t: Translator["t"]): string {
  return [v.city, workFormat(v.workFormat, t)].filter(Boolean).join(", ");
}

export function noteText(i18n: Translator, note: MatchNote, kind: "reason" | "gap" | "unknown" | "excluded"): string {
  const fallback = kind === "reason" ? "notes.fallbackReason" : kind === "unknown" ? "notes.fallbackUnknown" : "notes.fallbackGap";
  return i18n.tCode("notes", note.code, note.params) ?? i18n.t(fallback);
}

export function levelOf(score: number | null): Match["level"] {
  return score !== null && score >= 75
    ? "strong"
    : score !== null && score >= 60
      ? "good"
      : score !== null && score >= 45
        ? "possible"
        : "low";
}

export const feedTabs = ["new", "explore", "saved", "applied", "skipped"] as const;
export type FeedTab = (typeof feedTabs)[number];
export function feedTab(value: unknown): FeedTab {
  return feedTabs.find((tab) => tab === value) ?? "new";
}

export function manualVacancy(value: string): { url: string } | { text: string } | null {
  const text = value.trim();
  return /^https?:\/\/\S+$/.test(text) ? { url: text } : text.length >= 30 ? { text } : null;
}

/**
 * Ways to contact the employer. A "platform" method carries the id of a vacancy posted on the platform, not a
 * contact; applying through it arrives with M5 of EMPLOYER_ADMIN_PLAN.md.
 */
export function contactMethods<M extends { type: string }>(methods: M[]): Array<M & { type: Exclude<M["type"], "platform"> }> {
  return methods.filter((m): m is M & { type: Exclude<M["type"], "platform"> } => m.type !== "platform");
}

export function warningFlags(flags: VacancySummary["flags"]): VacancySummary["flags"] {
  return flags.filter((flag) => flag.severity !== "info").sort((a, b) => Number(b.severity === "danger") - Number(a.severity === "danger"));
}

/** Required languages are free text (often canonical English names), unlike the post's language code. */
export function requiredLanguage(value: string, i18n: Translator): string {
  const codes: Record<string, string> = { english: "en", russian: "ru", uzbek: "uz", en: "en", ru: "ru", uz: "uz", uz_cyrl: "uz_cyrl" };
  const code = codes[value.toLowerCase()];
  return code ? (i18n.tCode("languages", code) ?? i18n.t("languages.fallback")) : value;
}

export function shouldPollApplication(status: string | undefined, attempts: number): boolean {
  return status === "preparing" && attempts < 40;
}
