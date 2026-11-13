import { localeInfo, useI18n, type CodeNamespace } from "@/i18n";
import { formatDate } from "@/lib/dates";
import { formatBytes, formatDuration, formatMs, formatPercent, formatUsd } from "./format";

export function useAdminFormats(timezone = "Asia/Tashkent") {
  const { locale, t, tCode, formatNumber } = useI18n();
  const fallback = t("admin.unknown");

  return {
    locale,
    number: formatNumber,
    t,
    tCode: (ns: CodeNamespace, code: string) => tCode(ns, code) ?? code,
    date: (value: string | null | undefined, withTime = false) =>
      value
        ? formatDate(value, locale, {
            dateStyle: "medium",
            ...(withTime ? { timeStyle: "short" as const } : {}),
            timeZone: timezone,
          })
        : fallback,
    usd: (value: number | null | undefined) => formatUsd(locale, value ?? null, fallback),
    uzs: (value: number | null | undefined) =>
      value === null || value === undefined ? fallback : `${formatNumber(Math.round(value))} UZS`,
    bytes: (value: number | null | undefined) => formatBytes(locale, value ?? null, fallback),
    duration: (seconds: number | null | undefined) => formatDuration(seconds ?? null, fallback),
    ms: (value: number | null | undefined) => formatMs(value ?? null, fallback),
    pct: (value: number | null | undefined, isFraction = true) => formatPercent(locale, value ?? null, isFraction, fallback),
    taskLabel: (task: string) => tCode("admin", task) ?? task,
    categoryLabel: (category: string) => tCode("admin", `cat_${category}`) ?? category,
    periodLabel: (period: string) => tCode("admin", `period_${period}`) ?? period,
    funnelLabel: (step: string) => tCode("admin", `funnel_${step}`) ?? step,
    tag: localeInfo[locale].tag,
  };
}
