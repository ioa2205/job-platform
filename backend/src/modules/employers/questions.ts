/**
 * Screening questions (HIRING_PLAN.md H9): up to three short questions an employer asks every platform applicant.
 * Pure and database-free: the posting's schema, the texts candidates read, matching saved answers and the snapshot.
 *
 * - **Standard** questions have a key (`salary_expectation`, `start_date`, …); their text comes from
 *   `STANDARD_QUESTIONS` in the reader's language, and the candidate's saved answer under that key fills them in.
 * - **Custom** questions (`yes_no`, `text`) carry the employer's own words, at most 200 characters. A saved answer to
 *   one is kept under `custom_<hash of the folded text>`, so the same question elsewhere is filled in again.
 * - `mustBeYes` is for yes/no questions only: it adds a line to the applicant checklist, decided by rule (H3).
 */
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import type { Locale, MaterialsQuestion, PostingQuestion, SnapshotAnswer, StandardQuestionKey } from "../../db/schema.js";
import { STANDARD_QUESTIONS } from "../profile/answers.js";
import { fold } from "./assistant/fold.js";

export const MAX_QUESTIONS = 3;
export const QUESTION_TEXT_MAX = 200;
/** A typed answer to a text or standard question. */
export const ANSWER_MAX = 1000;
export const QUESTION_KEYS = [
  "salary_expectation",
  "start_date",
  "notice_period",
  "relocation",
  "business_travel",
  "work_format",
  "portfolio",
] as const satisfies readonly StandardQuestionKey[];

export const QuestionId = z.string().regex(/^[a-z0-9]{4,16}$/, "Invalid question id");

const QuestionIn = z.object({
  // Kept when the employer edits a question; a new question gets one from the server.
  id: QuestionId.optional(),
  type: z.enum(["standard", "yes_no", "text"]),
  key: z.enum(QUESTION_KEYS).optional(),
  text: z
    .string()
    .trim()
    .max(QUESTION_TEXT_MAX)
    .refine((v) => !v.includes("\0"), "Invalid text")
    .optional(),
  mustBeYes: z.boolean().optional(),
});

const newId = () => `q${randomBytes(5).toString("hex")}`;

/** The posting's questions as saved: each one complete, ids unique, no standard question twice. */
export const PostingQuestionsSchema = z
  .array(QuestionIn)
  .max(MAX_QUESTIONS)
  .transform((list, ctx): PostingQuestion[] => {
    const ids = new Set<string>();
    const keys = new Set<string>();
    const texts = new Set<string>();
    const out: PostingQuestion[] = [];
    list.forEach((q, index) => {
      const issue = (message: string) => ctx.addIssue({ code: "custom", message, path: [index] });
      let id = q.id && !ids.has(q.id) ? q.id : newId();
      while (ids.has(id)) id = newId();
      ids.add(id);
      if (q.type === "standard") {
        if (!q.key) return issue("A standard question needs its key");
        if (keys.has(q.key)) return issue("This question is already asked");
        keys.add(q.key);
        out.push({ id, type: "standard", key: q.key });
        return;
      }
      const text = q.text?.trim();
      if (!text || text.length < 3) return issue("Write the question");
      const folded = fold(text).text.trim();
      if (texts.has(folded)) return issue("This question is already asked");
      texts.add(folded);
      out.push({ id, type: q.type, text, ...(q.type === "yes_no" && q.mustBeYes ? { mustBeYes: true } : {}) });
    });
    return out;
  });

/** The text a reader sees: a standard question in their language, a custom one as the employer wrote it. */
export function questionText(q: PostingQuestion, locale: Locale): string {
  if (q.type === "standard" && q.key) return STANDARD_QUESTIONS[q.key]?.[locale] ?? q.key;
  return q.text ?? "";
}

/** A question as candidates (job page, public page) read it. */
export const PublicQuestion = z.object({
  id: z.string(),
  type: z.enum(["standard", "yes_no", "text"]),
  // For standard questions, so clients can show their own wording; the text is already in the reader's language.
  key: z.enum(QUESTION_KEYS).nullable(),
  text: z.string(),
  mustBeYes: z.boolean(),
});
export type PublicQuestion = z.infer<typeof PublicQuestion>;

export function publicQuestions(questions: PostingQuestion[] | undefined, locale: Locale): PublicQuestion[] {
  return (questions ?? []).slice(0, MAX_QUESTIONS).map((q) => ({
    id: q.id,
    type: q.type,
    key: q.type === "standard" ? (q.key ?? null) : null,
    text: questionText(q, locale),
    mustBeYes: q.type === "yes_no" && !!q.mustBeYes,
  }));
}

/** The saved-answer key (profile → answers) a question is filled from and saved under. */
export function savedKeyOf(q: Pick<PostingQuestion, "type" | "key" | "text">): string {
  if (q.type === "standard" && q.key) return q.key;
  const folded = fold(q.text ?? "")
    .text.replace(/\s+/g, " ")
    .trim();
  return `custom_${createHash("sha256").update(folded).digest("hex").slice(0, 16)}`;
}

const YES_WORDS = new Set(["yes", "y", "ha", "xa", "ҳа", "ха", "да", "bor", "бор", "есть", "true"]);
const NO_WORDS = new Set(["no", "n", "yo'q", "yoq", "йўқ", "йук", "нет", "yo‘q", "yo’q", "false"]);

/** "yes", "no" or null for a saved or typed yes/no answer in any of our languages ("Ha", "Да", "Yes."). */
export function yesNoOf(answer: string | null | undefined): "yes" | "no" | null {
  const word = (answer ?? "")
    .trim()
    .toLowerCase()
    .replace(/[.!,]+$/u, "");
  if (YES_WORDS.has(word)) return "yes";
  if (NO_WORDS.has(word)) return "no";
  return null;
}

/** How a yes/no answer is kept in the candidate's saved answers: a word in their language, read back by `yesNoOf`. */
export const YES_NO_WORDS: Record<Locale, { yes: string; no: string }> = {
  uz: { yes: "Ha", no: "Yo‘q" },
  ru: { yes: "Да", no: "Нет" },
  en: { yes: "Yes", no: "No" },
};

type Saved = { questionKey: string; answer: string };

/** A posting question with the candidate's saved answer when one fits (a yes/no question needs a clear yes or no). */
export function fillQuestion(q: PostingQuestion, saved: readonly Saved[], locale: Locale): MaterialsQuestion {
  const hit = saved.find((a) => a.questionKey === savedKeyOf(q));
  const value = !hit ? null : q.type === "yes_no" ? yesNoOf(hit.answer) : hit.answer.trim().slice(0, ANSWER_MAX) || null;
  return {
    id: q.id,
    type: q.type,
    key: q.type === "standard" ? (q.key ?? null) : null,
    text: questionText(q, locale),
    mustBeYes: q.type === "yes_no" && !!q.mustBeYes,
    answer: value,
    fromSaved: value !== null,
  };
}

/** Same question: same id, type, key and words. An answer is kept only for the same question. */
function sameQuestion(a: MaterialsQuestion, q: PostingQuestion): boolean {
  if (a.id !== q.id || a.type !== q.type) return false;
  if (q.type === "standard") return a.key === (q.key ?? null);
  return a.text === (q.text ?? "");
}

/**
 * The application's questions for the posting's current ones: answers kept for unchanged questions, new or changed
 * ones filled from saved answers. `changed` says whether the list differs from what the application held.
 */
export function syncQuestions(
  current: readonly PostingQuestion[],
  held: readonly MaterialsQuestion[] | undefined,
  saved: readonly Saved[],
  locale: Locale,
): { questions: MaterialsQuestion[]; changed: boolean } {
  const before = held ?? [];
  const questions = current.slice(0, MAX_QUESTIONS).map((q) => {
    const kept = before.find((a) => sameQuestion(a, q));
    if (!kept) return fillQuestion(q, saved, locale);
    // A must-be-yes switch changes nothing for the candidate; the text in their language is refreshed.
    const mustBeYes = q.type === "yes_no" && !!q.mustBeYes;
    return kept.answer === null
      ? fillQuestion(q, saved, locale)
      : { ...kept, mustBeYes, text: q.type === "standard" ? questionText(q, locale) : kept.text };
  });
  const changed = JSON.stringify(questions) !== JSON.stringify(before);
  return { questions, changed };
}

/** Questions still waiting for an answer. */
export function unanswered(questions: readonly MaterialsQuestion[] | undefined): MaterialsQuestion[] {
  return (questions ?? []).filter((q) => q.answer === null || !q.answer.trim());
}

/**
 * The snapshot's answers (H9 step 3): one per question the posting asks now, with the words the candidate read.
 * Null when one is missing, so nothing is delivered without them.
 */
export function snapshotAnswers(
  current: readonly PostingQuestion[],
  held: readonly MaterialsQuestion[] | undefined,
): SnapshotAnswer[] | null {
  const out: SnapshotAnswer[] = [];
  for (const q of current.slice(0, MAX_QUESTIONS)) {
    const a = (held ?? []).find((h) => sameQuestion(h, q));
    if (!a || a.answer === null || !a.answer.trim()) return null;
    const answer = q.type === "yes_no" ? yesNoOf(a.answer) : a.answer.trim().slice(0, ANSWER_MAX);
    if (!answer) return null;
    out.push({ id: q.id, type: q.type, key: a.key, text: a.text, mustBeYes: q.type === "yes_no" && !!q.mustBeYes, answer });
  }
  return out;
}

/** Every custom question's words, for the scam rules and the exclusionary-wording check. */
export function questionTexts(questions: readonly PostingQuestion[] | undefined): string[] {
  return (questions ?? []).flatMap((q) => (q.type !== "standard" && q.text ? [q.text] : []));
}
