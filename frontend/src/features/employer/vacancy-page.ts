/**
 * The vacancy list and the vacancy page (HIRING_PLAN.md H1): which pill a posting sits under, the order that puts
 * people waiting for an answer first, the short counts line, the pipeline strip and the 30-day chart points.
 */
import type { Translator } from "@/i18n";
import { formatDay } from "@/lib/dates";
import { shownStatus } from "./posting-status";
import type { Posting, PostingCounts, PostingRow, SeriesDay } from "./postings";
import type { ListState, Stage } from "./submissions";

export const VACANCY_FILTERS = ["live", "checking", "drafts", "closed"] as const;
export type VacancyFilter = (typeof VACANCY_FILTERS)[number];

/**
 * Live includes paused ones; Drafts includes refused ones and ones a moderator took down, since they need edits.
 */
export function filterOf(posting: Posting): VacancyFilter {
  switch (shownStatus(posting)) {
    case "published":
    case "paused":
      return "live";
    case "pending_review":
      return "checking";
    case "closed":
      return "closed";
    case "draft":
    case "rejected":
      return "drafts";
  }
}

/** The pill to open with: the one asked for, else Live, else the first that has anything. */
export function startFilter(rows: readonly Posting[], asked: VacancyFilter | undefined): VacancyFilter {
  if (asked) return asked;
  const has = (f: VacancyFilter) => rows.some((r) => filterOf(r) === f);
  return has("live") ? "live" : (VACANCY_FILTERS.find(has) ?? "live");
}

/** People waiting more than three days first, then vacancies with new people, then the most recently changed. */
export function orderVacancies<T extends PostingRow>(rows: readonly T[]): T[] {
  const rank = (r: PostingRow) => (r.counts.waiting > 0 ? 0 : r.counts.new > 0 ? 1 : 2);
  return [...rows].sort((a, b) => rank(a) - rank(b) || b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
}

/** "12 applicants · 4 new · 2 waiting · 9 days left": only the parts that say something. Drafts have none. */
export function countsLine(posting: Posting, counts: PostingCounts, { t }: Pick<Translator, "t">): string | null {
  if (posting.status === "draft") return null;
  const parts = [
    counts.applicants ? t("employer.vacancy.counts.applicants", { count: counts.applicants }) : t("employer.vacancy.counts.none"),
  ];
  if (counts.new) parts.push(t("employer.vacancy.counts.new", { count: counts.new }));
  if (counts.waiting) parts.push(t("employer.vacancy.counts.waiting", { count: counts.waiting }));
  if (counts.daysLeft !== null && posting.status === "published") {
    parts.push(
      counts.daysLeft > 0 ? t("employer.vacancy.counts.daysLeft", { count: counts.daysLeft }) : t("employer.vacancy.counts.lastDay"),
    );
  }
  return parts.join(" · ");
}

export type PipelineStep = {
  key: "new" | "shortlisted" | "contacted" | "interview" | "offer" | "hired" | "rejected" | "closed";
  count: number;
  /** The applicant list's filter when this step is chosen. */
  state: Pick<ListState, "stage" | "exact">;
};

/**
 * New → Shortlisted → Contacted → Interview → Offer → Hired, plus Not a fit, and Vacancy closed once anyone was closed
 * by the 14-day rule (H4). New means not answered yet (new or viewed).
 */
export function pipeline(counts: PostingCounts): PipelineStep[] {
  const by = (stage: Stage) => counts.byStage[stage] ?? 0;
  const exact = (stage: Stage) => ({ stage: "all" as const, exact: stage });
  return [
    { key: "new", count: by("new") + by("viewed"), state: { stage: "new" } },
    { key: "shortlisted", count: by("shortlisted"), state: exact("shortlisted") },
    { key: "contacted", count: by("contacted"), state: exact("contacted") },
    { key: "interview", count: by("interview"), state: exact("interview") },
    { key: "offer", count: by("offer"), state: exact("offer") },
    { key: "hired", count: by("hired"), state: exact("hired") },
    { key: "rejected", count: by("rejected"), state: exact("rejected") },
    ...(by("closed") ? [{ key: "closed" as const, count: by("closed"), state: exact("closed") }] : []),
  ];
}

/** Not a fit and Vacancy closed stand apart from the steps forward. */
export const isApartStep = (step: PipelineStep) => step.key === "rejected" || step.key === "closed";

/** Whether a step is the list's current filter. */
export const isCurrentStep = (step: PipelineStep, state: ListState) =>
  step.state.exact ? state.exact === step.state.exact : !state.exact && state.stage === step.state.stage;

/** The chart's days: short labels, the full date for the data table. Link opens are shown under Share instead. */
export function seriesPoints(series: readonly SeriesDay[], locale: Translator["locale"]) {
  return series.map((d) => ({
    label: formatDay(`${d.day}T12:00:00`, locale),
    rawDate: d.day,
    values: { opens: d.opens, applied: d.applied },
  }));
}

/** Answered as a whole percentage, for the "How it's going" numbers. */
export const percentOf = (share: number) => Math.round(share * 100);
