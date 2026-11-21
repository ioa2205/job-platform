import { localeInfo, useI18n, type CodeNamespace } from "@/i18n";
import { formatDate } from "@/lib/dates";
import { formatBytes, formatDuration, formatMs, formatPercent, formatUsd } from "./format";

const OS_BRANDS: Record<string, string> = {
  Android: "Android",
  iOS: "iOS",
  Windows: "Windows",
  macOS: "macOS",
  Linux: "Linux",
};

const BROWSER_BRANDS: Record<string, string> = {
  Chrome: "Chrome",
  Safari: "Safari",
  Firefox: "Firefox",
  Edge: "Edge",
  Opera: "Opera",
  Telegram: "Telegram",
};

const PROVIDER_BRANDS: Record<string, string> = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  gemini: "Gemini",
  google: "Google",
  gmail: "Gmail",
  microsoft: "Microsoft",
  telegram: "Telegram",
  heuristic: "Heuristic",
};

const normalizeCode = (code: string) =>
  code
    .trim()
    .toLowerCase()
    .replace(/[.:/\s-]+/g, "_");

export function useAdminFormats(timezone = "Asia/Tashkent") {
  const { locale, t, tCode, formatNumber } = useI18n();
  const fallback = t("admin.unknown");
  const code = (ns: CodeNamespace, raw: string) => tCode(ns, raw) ?? raw;
  const adminCode = (prefix: string, raw: string, fb = raw) => tCode("admin", `${prefix}_${normalizeCode(raw)}`) ?? fb;

  const currencyLabel = (cur: string) => {
    const k = cur.trim().toUpperCase();
    return tCode("onboarding.prefs.currencies", k) ?? cur;
  };

  const providerLabel = (provider: string) => {
    const low = provider.trim().toLowerCase();
    if (low === "unknown") return t("admin.pl_unknown");
    return PROVIDER_BRANDS[low] ?? provider;
  };

  const osLabel = (os: string) => (os === "unknown" ? t("admin.pl_unknown") : (OS_BRANDS[os] ?? os));

  const browserLabel = (browser: string) => {
    if (browser === "unknown") return t("admin.pl_unknown");
    if (browser === "Yandex Browser") return t("admin.br_yandex_browser");
    if (browser === "Other") return t("admin.br_other");
    return BROWSER_BRANDS[browser] ?? browser;
  };

  return {
    locale,
    number: formatNumber,
    t,
    tCode: code,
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
      value === null || value === undefined ? fallback : `${formatNumber(Math.round(value))} ${t("money.uzs")}`,
    bytes: (value: number | null | undefined) =>
      formatBytes(locale, value ?? null, fallback, {
        b: t("admin.unitB"),
        kb: t("admin.unitKB"),
        mb: t("admin.unitMB"),
        gb: t("admin.unitGB"),
        tb: t("admin.unitTB"),
      }),
    duration: (seconds: number | null | undefined) =>
      formatDuration(
        seconds ?? null,
        fallback,
        {
          d: t("admin.unitD"),
          h: t("admin.unitH"),
          m: t("admin.unitM"),
          s: t("admin.unitS"),
        },
        locale !== "en",
      ),
    ms: (value: number | null | undefined) =>
      formatMs(value ?? null, fallback, {
        ms: t("admin.unitMs"),
        s: t("admin.unitS"),
      }),
    hours: (value: number | null | undefined) =>
      value === null || value === undefined
        ? t("admin.unavailable")
        : `${value.toFixed(1)}${locale === "en" ? "" : " "}${t("admin.unitHours")}`,
    pct: (value: number | null | undefined, isFraction = true) => formatPercent(locale, value ?? null, isFraction, fallback),
    taskLabel: (task: string) => tCode("admin", task) ?? task,
    categoryLabel: (category: string) => tCode("admin", `cat_${category}`) ?? category,
    periodLabel: (period: string) => tCode("admin", `period_${period}`) ?? period,
    funnelLabel: (step: string) => tCode("admin", `funnel_${step}`) ?? step,
    scopeLabel: (scope: string) => tCode("admin", scope) ?? scope,
    pageLabel: (page: string) => adminCode("page", page),
    eventLabel: (event: string) => adminCode("ev", event),
    listingStatusLabel: (status: string) => adminCode("ls", status),
    processingReasonLabel: (reason: string) => adminCode("pr", reason),
    marketLabel: (market: string) => adminCode("mk", market, market.toUpperCase()),
    vacancyStatusLabel: (status: string) => adminCode("vs", status),
    cityLabel: (city: string) =>
      city === "unknown" ? t("admin.pl_unknown") : city === "unspecified" ? t("admin.wf_unspecified") : adminCode("city", city, city),
    workFormatLabel: (format: string) => adminCode("wf", format),
    scheduleLabel: (schedule: string) => adminCode("ws", schedule),
    currencyLabel,
    postLanguageLabel: (lang: string) => adminCode("pl", lang),
    extractedByLabel: (value: string) => {
      const colon = value.indexOf(":");
      if (colon !== -1) {
        return `${providerLabel(value.slice(0, colon))}: ${value.slice(colon + 1)}`;
      }
      return adminCode("ex", value);
    },
    matchLevelLabel: (level: string) => code("jobs.level", level),
    matchDecisionLabel: (decision: string) => adminCode("md", decision),
    skipReasonLabel: (reason: string) => (reason === "unknown" ? t("admin.pl_unknown") : code("jobs.skipReasons", reason)),
    applicationOriginLabel: (origin: string) => adminCode("ao", origin),
    interviewStatusLabel: (status: string) => adminCode("is", status),
    interviewOutcomeLabel: (outcome: string) => (outcome === "pending" ? t("admin.io_pending") : code("interviews.outcome", outcome)),
    interviewFormatLabel: (format: string) => adminCode("if", format),
    authMethodLabel: (method: string) => adminCode("am", method),
    localeLabel: (loc: string) => adminCode("pl", loc),
    osLabel,
    browserLabel,
    deviceLabel: (device: string | null) => {
      if (!device) return fallback;
      const idx = device.indexOf(" on ");
      if (idx === -1) return browserLabel(osLabel(device));
      return `${browserLabel(device.slice(0, idx))} · ${osLabel(device.slice(idx + 4))}`;
    },
    providerLabel,
    connectionStatusLabel: (status: string) => adminCode("cn", status),
    salaryFloorText: (amount: number | null, currency: string | null, period: string | null) => {
      if (amount === null) return "—";
      const cur = currency ? (currency === "UZS" ? t("money.uzs") : currencyLabel(currency)) : "";
      const normPeriod = period === "monthly" ? "month" : period === "yearly" ? "year" : period;
      const per = normPeriod ? code("money.period", normPeriod) : "";
      return `${formatNumber(amount)}${cur ? ` ${cur}` : ""}${per ? ` ${per}` : ""}`;
    },
    aiErrorKindLabel: (kind: string) => adminCode("ae", kind),
    aiReasonLabel: (reason: string) => adminCode("ar", reason),
    versionLabel: (version: string) => (version === "unversioned" ? t("admin.ai_unversioned") : version),
    queueLabel: (queue: string) => adminCode("q", queue),
    catalogueStateLabel: (state: string) => adminCode("cs", state),
    exclusionLabel: (noteCode: string) =>
      noteCode === "literal_exclusion" ? t("admin.excl_literal_exclusion") : code("candidate.notes", noteCode),
    configAiProviderLabel: (provider: string) =>
      provider === "auto"
        ? t("admin.cfg_auto")
        : provider === "none"
          ? t("admin.cfg_none")
          : provider === "custom"
            ? t("admin.cfg_custom")
            : providerLabel(provider),
    configSmsProviderLabel: (provider: string) => adminCode("cfg", provider),
    configTelegramModeLabel: (mode: string) => adminCode("cfg", mode),
    configAssessmentModeLabel: (mode: string) => adminCode("cfg", mode),
    processRoleLabel: (role: string) => adminCode("role", role),
    actorLabel: (actor: string) => adminCode("actor", actor),
    entityTypeLabel: (entityType: string) => adminCode("ent", entityType),
    auditDetailEntries: (details: Record<string, unknown> | null): Array<{ key: string; text: string }> => {
      if (!details) return [];
      return Object.entries(details).map(([k, v]) => {
        const label = adminCode("det", k);
        let valueText: string;
        if (typeof v === "boolean") {
          valueText = v ? t("admin.bool_yes") : t("admin.bool_no");
        } else if (Array.isArray(v)) {
          valueText = v.join(", ");
        } else if (k === "channel") {
          valueText = code("channels.name", String(v));
        } else if (k === "category") {
          valueText = tCode("admin", `cat_${v}`) ?? String(v);
        } else if (k === "period") {
          valueText = tCode("admin", `period_${v}`) ?? String(v);
        } else if (k === "currency") {
          valueText = currencyLabel(String(v));
        } else if (k === "market") {
          valueText = adminCode("mk", String(v), String(v).toUpperCase());
        } else if (k === "reason") {
          valueText = tCode("admin", `emp_reason_${v}`) ?? tCode("admin", `emp_susp_${v}`) ?? String(v);
        } else if (k === "signal") {
          valueText = tCode("admin", `sig_${v}`) ?? String(v);
        } else if (k === "outcome") {
          valueText = tCode("admin", `vh_outcome_${v}`) ?? String(v);
        } else if (k === "image") {
          valueText = tCode("admin", `emp_image_${v}`) ?? String(v);
        } else if (k === "claimProof") {
          valueText = tCode("admin", `emp_proof_${v}`) ?? String(v);
        } else if (k === "decision" || k === "verification") {
          valueText = tCode("admin", `emp_state_${v}`) ?? String(v);
        } else if (k === "status") {
          valueText = tCode("applications.status", String(v)) ?? adminCode("vs", String(v), String(v));
        } else {
          valueText = String(v);
        }
        return { key: k, text: `${label}: ${valueText}` };
      });
    },
    tag: localeInfo[locale].tag,
  };
}
