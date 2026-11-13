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

export function validateOptionalJobSearch(s: Record<string, unknown>): Partial<JobSearch> {
  const full = validateJobSearch(s);
  const out: Partial<JobSearch> = {};
  if (typeof s.tab === "string" && ["new", "explore", "saved", "applied", "skipped"].includes(s.tab)) out.tab = full.tab;
  for (const key of [
    "q",
    "location",
    "workFormat",
    "salaryMin",
    "salaryCurrency",
    "salaryPeriod",
    "statedSalary",
    "days",
    "confidence",
    "sort",
    "compare",
  ] as const) {
    if (s[key] !== undefined && full[key] !== undefined) (out as Record<string, unknown>)[key] = full[key];
  }
  return out;
}

export function cleanJobSearch(search: Partial<JobSearch>): JobSearch {
  const out: JobSearch = { tab: feedTab(search.tab) };
  if (search.q) out.q = search.q;
  if (search.location) out.location = search.location;
  if (search.workFormat && search.workFormat !== "any") out.workFormat = search.workFormat;
  if (search.salaryMin !== undefined && search.salaryMin > 0) out.salaryMin = search.salaryMin;
  if (search.salaryMin !== undefined && search.salaryMin > 0 && search.salaryCurrency) out.salaryCurrency = search.salaryCurrency;
  if (search.salaryMin !== undefined && search.salaryMin > 0 && search.salaryPeriod) out.salaryPeriod = search.salaryPeriod;
  if (search.statedSalary && search.statedSalary !== "false") out.statedSalary = search.statedSalary;
  if (search.days !== undefined && search.days > 0) out.days = search.days;
  if (search.confidence && search.confidence !== "any") out.confidence = search.confidence;
  if (search.sort && search.sort !== "fit") out.sort = search.sort;
  if (search.compare) out.compare = search.compare;
  return out;
}

export function hasSearchFilterParams(search?: Partial<JobSearch>): boolean {
  if (!search) return false;
  return Boolean(
    search.q ||
    search.location ||
    (search.workFormat && search.workFormat !== "any") ||
    (search.salaryMin !== undefined && search.salaryMin > 0) ||
    search.statedSalary === "true" ||
    (search.days !== undefined && search.days > 0) ||
    (search.confidence && search.confidence !== "any") ||
    (search.sort && search.sort !== "fit") ||
    search.compare,
  );
}

export function hasActiveJobSearch(search?: Partial<JobSearch>): boolean {
  if (!search) return false;
  return (search.tab !== undefined && search.tab !== "new") || hasSearchFilterParams(search);
}

const LAST_SEARCH_KEY = "jobs.lastSearch";
let lastJobSearch: JobSearch = { tab: "new" };

export function saveLastJobSearch(search: JobSearch): void {
  const normalized = validateJobSearch(search as Record<string, unknown>);
  lastJobSearch = normalized;
  try {
    if (typeof sessionStorage !== "undefined") sessionStorage.setItem(LAST_SEARCH_KEY, JSON.stringify(normalized));
  } catch {
    // Ignore storage failures in restricted contexts.
  }
}

export function readLastJobSearch(): JobSearch {
  try {
    if (typeof sessionStorage !== "undefined") {
      const raw = sessionStorage.getItem(LAST_SEARCH_KEY);
      if (raw) return validateJobSearch(JSON.parse(raw) as Record<string, unknown>);
    }
  } catch {
    // Ignore malformed storage values and fall back to memory state.
  }
  return validateJobSearch(lastJobSearch as Record<string, unknown>);
}
