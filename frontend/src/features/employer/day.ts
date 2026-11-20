import { queryOptions } from "@tanstack/react-query";
import { api, unwrap } from "@/api/client";
import type { paths } from "@/api/schema";
import type { Translator } from "@/i18n";
import { formatDate, greetingFor } from "@/lib/dates";

/**
 * The hiring day (HIRING_PLAN.md H8): what needs the member now (`/today`) and the weekly reports. The Overview reads
 * `/today` only; nothing here calls a model.
 */
type CompanyPath = "/api/v1/employer/companies/{companyId}";
export type Today = paths[`${CompanyPath}/today`]["get"]["responses"][200]["content"]["application/json"];
export type CardKind = Today["cards"][number];
export type LineCode = Today["line"]["code"];
export type WeekTotals = Today["week"]["current"];
export type TeamRow = NonNullable<Today["team"]>[number];
export type Report = paths[`${CompanyPath}/reports/{week}`]["get"]["responses"][200]["content"]["application/json"];
export type ReportNumbers = Report["vacancies"][number]["current"];
export type ReportSuggestion = Report["suggestions"][number];
export type ReportList = paths[`${CompanyPath}/reports`]["get"]["responses"][200]["content"]["application/json"]["items"];

export const dayKeys = {
  // Under the submissions key, so every decision on an applicant refreshes it.
  today: (companyId: string) => ["employer", "submissions", companyId, "today"] as const,
  reports: (companyId: string) => ["employer", "reports", companyId] as const,
  report: (companyId: string, week: string) => ["employer", "reports", companyId, week] as const,
};

export const todayQueryOptions = (companyId: string) =>
  queryOptions({
    queryKey: dayKeys.today(companyId),
    queryFn: (): Promise<Today> => unwrap(api.GET("/api/v1/employer/companies/{companyId}/today", { params: { path: { companyId } } })),
    refetchOnWindowFocus: true,
  });

export const reportsQueryOptions = (companyId: string) =>
  queryOptions({
    queryKey: dayKeys.reports(companyId),
    queryFn: async (): Promise<ReportList> =>
      (await unwrap(api.GET("/api/v1/employer/companies/{companyId}/reports", { params: { path: { companyId } } }))).items,
  });

export const reportQueryOptions = (companyId: string, week: string) =>
  queryOptions({
    queryKey: dayKeys.report(companyId, week),
    queryFn: (): Promise<Report> =>
      unwrap(api.GET("/api/v1/employer/companies/{companyId}/reports/{week}", { params: { path: { companyId, week } } })),
    retry: false,
  });

/** A week id from the URL: `latest` or a date; anything else reads as `latest`. */
export function reportWeekParam(value: unknown): string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : "latest";
}

/**
 * The page's opening: setup comes first for a company that never published (unless something already needs it), and
 * otherwise the line the server chose.
 */
export function headline(data: Pick<Today, "line" | "setup">): { code: LineCode | "setup"; count: number } {
  if (data.setup.firstVacancy && data.line.code === "all_clear") return { code: "setup", count: 0 };
  return data.line;
}

export function lineText(i18n: Translator, line: { code: LineCode | "setup"; count: number }): string {
  if (line.code === "all_clear" || line.code === "setup") return i18n.t(`employer.day.line.${line.code}`);
  return i18n.t(`employer.day.line.${line.code}`, { count: line.count });
}

/** "Good morning · Friday, 20 November" in the member's language. */
export function greetingLine(i18n: Translator, now: Date): string {
  const date = formatDate(now, i18n.locale, { weekday: "long", day: "numeric", month: "long" });
  return `${i18n.t(`employer.day.greeting.${greetingFor(now.getHours())}`)} · ${date}`;
}

/** At most four numbers in a row (section 8): applied, answered, interviews, hired. */
export const WEEK_NUMBERS = ["applied", "answered", "interviews", "hires"] as const satisfies readonly (keyof WeekTotals)[];

/** The report's numbers in two rows of four: how far the vacancy reached, then what the team did. */
export const REPORT_ROWS = [
  ["suggestedTo", "opened", "applied", "answered"],
  ["medianAnswerDays", "interviews", "offers", "hires"],
] as const satisfies readonly (readonly (keyof ReportNumbers)[])[];

/** Up, down or the same against the week before; the tone is plain because a change is not good or bad by itself. */
export function change(current: number | null, previous: number | null): "up" | "down" | "same" | null {
  if (current === null || previous === null) return null;
  return current > previous ? "up" : current < previous ? "down" : "same";
}

/**
 * "Mon, Nov 16 – Sun, Nov 22" for a report, from its week id (the Monday's date in Tashkent), so the range is the same
 * whatever the browser's time zone.
 */
export function reportRange(i18n: Translator, week: string): string {
  const options = { weekday: "short", day: "numeric", month: "short" } as const;
  const monday = new Date(`${week}T12:00:00`);
  const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6, 12);
  return i18n.t("employer.day.report.range", {
    from: formatDate(monday, i18n.locale, options),
    to: formatDate(sunday, i18n.locale, options),
  });
}

export function suggestionLine(i18n: Translator, s: ReportSuggestion): string {
  const title = s.title ?? i18n.t("employer.day.report.untitled");
  if (s.code === "pay_below_market") return i18n.t("employer.day.report.suggestions.pay_below_market", { title });
  if (s.code === "no_applicants") return i18n.t("employer.day.report.suggestions.no_applicants", { title });
  return s.days === null
    ? i18n.t("employer.day.report.suggestions.slow_answers_plain")
    : i18n.t("employer.day.report.suggestions.slow_answers", { count: s.days });
}

/** A team member's total, for "nothing yet" rows. */
export const teamTotal = (r: TeamRow) => r.shortlisted + r.rejected + r.invited + r.offered;
