/**
 * The must-have checklist (HIRING_PLAN.md section 4.1 and H3 steps 2, 5 and 6). Pure and database-free.
 *
 * - **Items.** One per must-have and per nice-to-have line, plus "N+ years of experience" when the vacancy asks for
 *   years and no must-have already mentions years, and one per required language that no must-have already mentions.
 *   The automatic items count as must-haves. H9: one more must-have per yes/no question that must be answered yes,
 *   decided by rule from the applicant's answer, never by the model (`answerResult`).
 * - **Ids** come from the line's text, so editing one line keeps the other lines' ids (and the employer's own checks
 *   of them). `requirementsHash` is the hash of the list.
 * - **Counts and band** are computed by code from the answers, never by the model. "Ask in the interview" answers do
 *   not count. An employer's own check replaces the model's answer.
 */
import { createHash } from "node:crypto";
import type {
  PostingContent,
  ReviewBand,
  ReviewCounts,
  ReviewItem,
  ReviewOverride,
  ReviewResult,
  SnapshotAnswer,
} from "../../../db/schema.js";
import { canonicalSkill, findSkills, SPOKEN_LANGUAGES } from "../../../lib/skills.js";
import { normalize } from "../../../lib/text.js";
import { fold } from "./fold.js";

export type ChecklistLine = Pick<ReviewItem, "id" | "kind" | "source" | "text" | "years" | "language" | "questionId">;
export type Checklist = { items: ChecklistLine[]; hash: string };

const idOf = (key: string) => createHash("sha256").update(key).digest("hex").slice(0, 12);

/** Years asked for in a line: "2 yil tajriba", "kamida 3 yillik", "от 3 лет", "3+ years", "3 йил". Null when none. */
export function yearsIn(text: string): number | null {
  const m = text
    .toLowerCase()
    .match(/(\d{1,2}(?:[.,]5)?)\s*\+?\s*(?:-?\s*)(?:yil|yillik|йил|йиллик|years?|yrs?|лет|года?|г\.)(?![\p{L}])/u);
  if (!m) return null;
  const n = Number(m[1]!.replace(",", "."));
  return n > 0 && n <= 40 ? n : null;
}

/** Whether a line names this language ("Ingliz tili B2" names English; "Английский язык" too). */
function mentionsLanguage(line: string, language: string): boolean {
  const canonical = canonicalSkill(language);
  if (findSkills(line).includes(canonical)) return true;
  const word = normalize(language);
  return word.length >= 3 && ` ${normalize(line)} `.includes(` ${word} `);
}

/** The checklist for a vacancy's content. Duplicates (by folded text) keep their first, must-have place. */
export function buildChecklist(
  content: Pick<PostingContent, "mustHaves" | "niceToHaves" | "experienceYearsMin" | "languagesRequired" | "questions">,
): Checklist {
  const items: ChecklistLine[] = [];
  const seen = new Set<string>();
  const add = (line: ChecklistLine) => {
    if (seen.has(line.id)) return;
    seen.add(line.id);
    items.push(line);
  };
  const lineId = (text: string) => idOf(`line:${fold(text).text.trim()}`);
  const musts = (content.mustHaves ?? []).map((t) => t.trim()).filter(Boolean);
  for (const text of musts) add({ id: lineId(text), kind: "must", source: "must_have", text });

  const years = content.experienceYearsMin ?? 0;
  if (years > 0 && !musts.some((m) => yearsIn(m) !== null)) {
    add({ id: idOf(`years:${years}`), kind: "must", source: "experience", text: `At least ${years} years of work experience`, years });
  }
  for (const raw of content.languagesRequired ?? []) {
    const language = raw.trim();
    if (!language || musts.some((m) => mentionsLanguage(m, language))) continue;
    const key = SPOKEN_LANGUAGES.has(canonicalSkill(language)) ? canonicalSkill(language) : normalize(language);
    add({ id: idOf(`lang:${key}`), kind: "must", source: "language", text: `Knows ${language}`, language });
  }
  for (const q of content.questions ?? []) {
    if (q.type === "yes_no" && q.mustBeYes && q.text?.trim()) {
      add({
        id: idOf(`question:${q.id}:${fold(q.text).text.trim()}`),
        kind: "must",
        source: "question",
        text: q.text.trim(),
        questionId: q.id,
      });
    }
  }
  for (const raw of content.niceToHaves ?? []) {
    const text = raw.trim();
    if (text) add({ id: lineId(text), kind: "nice", source: "nice_to_have", text });
  }
  // Order does not matter to the answers, so reordering lines never re-checks anyone.
  const hash = createHash("sha256")
    .update(
      items
        .map((i) => `${i.kind}:${i.id}`)
        .sort()
        .join("|"),
    )
    .digest("hex")
    .slice(0, 32);
  return { items, hash };
}

/** Lines the model answers: everything except the screening questions, which are decided by rule. */
export const modelLines = (items: readonly ChecklistLine[]) => items.filter((i) => i.source !== "question");

/**
 * A screening-question line (H9 step 4), by rule: "yes" shows it, with the answer as the quote; "no" is not shown,
 * labelled "answered no"; without an answer (applied before the question, or added by the employer) it is for the
 * interview and doesn't count.
 */
export function answerResult(
  line: Pick<ChecklistLine, "questionId">,
  answers: readonly Pick<SnapshotAnswer, "id" | "answer">[] | undefined,
): Pick<ReviewItem, "result" | "quote" | "note" | "adjusted"> {
  const answer = answers?.find((a) => a.id === line.questionId)?.answer;
  if (answer === "yes") return { result: "meets", quote: "yes", note: null };
  if (answer === "no") return { result: "not_shown", quote: null, note: null, adjusted: "answered_no" };
  return { result: "interview", quote: null, note: null, adjusted: "not_asked" };
}

/** The answer that counts: the employer's own check when there is one, else the assistant's. */
export function effectiveResult(item: Pick<ReviewItem, "id" | "result">, overrides: Record<string, ReviewOverride>): ReviewResult {
  const own = overrides[item.id];
  if (own?.verdict === "meets") return "meets";
  if (own?.verdict === "not_met") return "not_shown";
  return item.result;
}

/** Counts from the answers. Lines answered "ask in the interview" (and not checked by the employer) don't count. */
export function countsOf(
  items: Array<Pick<ReviewItem, "id" | "kind" | "result">>,
  overrides: Record<string, ReviewOverride> = {},
): ReviewCounts {
  const counts: ReviewCounts = { mustTotal: 0, mustMet: 0, mustPartly: 0, niceTotal: 0, niceMet: 0 };
  for (const item of items) {
    const result = effectiveResult(item, overrides);
    if (result === "interview") continue;
    if (item.kind === "must") {
      counts.mustTotal++;
      if (result === "meets") counts.mustMet++;
      else if (result === "partly") counts.mustPartly++;
    } else {
      counts.niceTotal++;
      if (result === "meets") counts.niceMet++;
    }
  }
  return counts;
}

/** The band shown as a chip (H3 step 5). Flagged CVs are `check` and handled by the caller. */
export function bandOf(c: ReviewCounts): Exclude<ReviewBand, "check"> {
  if (c.mustTotal === 0) return "no_checklist";
  if (c.mustMet === c.mustTotal) return "all";
  if (c.mustMet >= Math.ceil(c.mustTotal / 2)) return "most";
  if (c.mustMet >= 1) return "some";
  return "none";
}

export type FitRow = { counts: ReviewCounts | null; band: ReviewBand | null; deliveredAt: Date; id: string };

/**
 * The "fit" order inside one vacancy (H3 step 6): must-haves shown, then partly shown, then nice-to-haves, then who
 * applied first. Rows without a checklist answer (not reviewed, flagged) come after every reviewed row, by who applied
 * first. Sorting never hides anyone. The SQL in `submission-routes.ts` follows the same rule.
 */
export function compareFit(a: FitRow, b: FitRow): number {
  const ranked = (r: FitRow) => (r.counts && r.band !== "check" ? 1 : 0);
  return (
    ranked(b) - ranked(a) ||
    (b.counts?.mustMet ?? 0) - (a.counts?.mustMet ?? 0) ||
    (b.counts?.mustPartly ?? 0) - (a.counts?.mustPartly ?? 0) ||
    (b.counts?.niceMet ?? 0) - (a.counts?.niceMet ?? 0) ||
    a.deliveredAt.getTime() - b.deliveredAt.getTime() ||
    a.id.localeCompare(b.id)
  );
}

/** Band order for the Overview stack after the people who waited: best shown first; unreviewed, then flagged, last. */
export const BAND_RANK: Record<ReviewBand, number> = { all: 0, most: 1, some: 2, none: 3, no_checklist: 4, check: 6 };
export const UNREVIEWED_RANK = 5;
