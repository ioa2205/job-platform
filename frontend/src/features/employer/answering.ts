/**
 * Pure helpers for answering everyone (HIRING_PLAN.md H4): the bulk outcome line, review mode's keys and the board's
 * columns. Kept apart from the components so they can be tested on their own.
 */
import type { KeyboardEvent } from "react";
import type { Translator } from "@/i18n/catalog";
import type { PostingCounts } from "./postings";
import { bulkOutcome, type BulkResult, type ListState, type Stage } from "./submissions";

/** "12 applicants updated. 1 skipped: their outcome was already final." */
export function outcomeText(results: readonly BulkResult[], t: Translator["t"]): string {
  const { done, final, failed } = bulkOutcome(results);
  return [
    t("employer.answering.select.done", { count: done }),
    ...(final ? [t("employer.answering.select.skipped", { count: final })] : []),
    ...(failed ? [t("employer.answering.select.failed", { count: failed })] : []),
  ].join(" ");
}

/** The four review-card actions. */
export type ReviewKey = "shortlist" | "notFit" | "later" | "open";

/**
 * Which action a key press on the focused review card means (S, N, L, Enter); anything with a modifier is left alone.
 * The physical key counts too, so the shortcuts work on a Cyrillic keyboard layout.
 */
export function reviewKey(event: Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "metaKey" | "altKey">): ReviewKey | null {
  if (event.ctrlKey || event.metaKey || event.altKey) return null;
  if (event.key === "Enter") return "open";
  const letter =
    event.key.length === 1 && /[a-z]/i.test(event.key) ? event.key.toLowerCase() : event.code.replace(/^Key/, "").toLowerCase();
  return letter === "s" ? "shortlist" : letter === "n" ? "notFit" : letter === "l" ? "later" : null;
}

/** The board's columns; New holds new and viewed, like the pipeline strip. */
export const BOARD_COLUMNS = ["new", "shortlisted", "contacted", "interview", "offer", "hired"] as const;
export type BoardColumn = (typeof BOARD_COLUMNS)[number];

/** The list filter behind a column: New is the "not answered yet" filter, the others one exact stage. */
export const columnState = (column: BoardColumn): ListState =>
  column === "new" ? { stage: "new", page: 1 } : { stage: "all", exact: column, page: 1 };

/** How many people a column holds, from the vacancy's counts. */
export function columnCount(column: BoardColumn, counts: Pick<PostingCounts, "byStage">): number {
  const by = (stage: Stage) => counts.byStage[stage] ?? 0;
  return column === "new" ? by("new") + by("viewed") : by(column);
}

/** The chosen vacancy view, remembered per browser; phones always get the list. */
export const VIEW_KEY = "employer.vacancy.view";
export type VacancyView = "list" | "board";
export const readView = (value: string | null): VacancyView => (value === "board" ? "board" : "list");
