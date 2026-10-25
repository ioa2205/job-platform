import { feedTab, type FeedTab } from "./format";
export type JobSearch = {
  tab: FeedTab;
  q?: string;
  location?: string;
  workFormat?: "any" | "office" | "remote" | "hybrid";
  salaryMin?: number;
  salaryCurrency?: "UZS" | "USD" | "EUR" | "RUB";
  salaryPeriod?: "month" | "hour" | "day" | "week" | "year" | "project";
  statedSalary?: "true" | "false";
  days?: number;
  confidence?: "any" | "limited" | "moderate" | "supported";
  sort?: "fit" | "newest" | "salary";
  compare?: string;
};
const text = (s: unknown, max: number) => (typeof s === "string" ? s.trim().slice(0, max) : undefined);
const enumValue = <T extends string>(s: unknown, values: readonly T[]): T | undefined => (values.includes(s as T) ? (s as T) : undefined);
const number = (s: unknown, max: number) =>
  (typeof s === "number" || (typeof s === "string" && s !== "")) && Number.isFinite(Number(s)) && Number(s) >= 0 && Number(s) <= max
    ? Math.floor(Number(s))
    : undefined;
export function validateJobSearch(s: Record<string, unknown>): JobSearch {
  const ids = text(s.compare, 120)
    ?.split(",")
    .filter((id) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id));
  return {
    tab: feedTab(s.tab),
    q: text(s.q, 150),
    location: text(s.location, 100),
    workFormat: enumValue(s.workFormat, ["any", "office", "remote", "hybrid"]),
    salaryMin: number(s.salaryMin, 10000000000),
    salaryCurrency: enumValue(s.salaryCurrency, ["UZS", "USD", "EUR", "RUB"]),
    salaryPeriod: enumValue(s.salaryPeriod, ["month", "hour", "day", "week", "year", "project"]),
    statedSalary: enumValue(s.statedSalary, ["true", "false"]),
    days: number(s.days, 365),
    confidence: enumValue(s.confidence, ["any", "limited", "moderate", "supported"]),
    sort: enumValue(s.sort, ["fit", "newest", "salary"]),
    compare: [...new Set(ids)].slice(0, 3).join(",") || undefined,
  };
}
export function serverFilters(search: JobSearch) {
  const { compare: _compare, ...filters } = search;
  return filters;
}
