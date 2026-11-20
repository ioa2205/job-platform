/**
 * Screening questions on both sides (HIRING_PLAN.md H9). A standard question is shown in the reader's own words by
 * its key (the API's text is in the account's language, and the public page's in Uzbek); a custom one as the
 * employer wrote it. A yes/no answer travels as "yes" or "no" and is shown as a word.
 */
import type { Translator } from "@/i18n";

export const STANDARD_KEYS = [
  "salary_expectation",
  "start_date",
  "notice_period",
  "relocation",
  "business_travel",
  "work_format",
  "portfolio",
] as const;
export type StandardKey = (typeof STANDARD_KEYS)[number];

const isStandardKey = (key: unknown): key is StandardKey => STANDARD_KEYS.includes(key as StandardKey);

export type ShownQuestion = { type: "standard" | "yes_no" | "text"; key?: string | null; text?: string | null };

export function questionLabel(q: ShownQuestion, i18n: Pick<Translator, "t">): string {
  if (q.type === "standard" && isStandardKey(q.key)) return i18n.t(`screening.standard.${q.key}`);
  return q.text ?? "";
}

/** "Yes", "No" or the written answer. */
export function answerLabel(q: { type: ShownQuestion["type"]; answer: string | null }, i18n: Pick<Translator, "t">): string {
  if (q.answer === null) return "";
  if (q.type === "yes_no") return q.answer === "yes" ? i18n.t("screening.yes") : q.answer === "no" ? i18n.t("screening.no") : q.answer;
  return q.answer;
}

/** Questions without an answer yet. */
export const unanswered = <Q extends { answer: string | null }>(questions: readonly Q[] | undefined): Q[] =>
  (questions ?? []).filter((q) => q.answer === null || !q.answer.trim());

/** A must-be-yes question answered no: the one answer the employer is told to look at (apricot). */
export const answeredNo = (q: { type: ShownQuestion["type"]; mustBeYes: boolean; answer: string | null }) =>
  q.type === "yes_no" && q.mustBeYes && q.answer === "no";
