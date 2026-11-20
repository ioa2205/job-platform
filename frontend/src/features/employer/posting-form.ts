import type { StandardKey } from "@/features/screening/questions";
import { commasToList, linesToList, type PostingContent, type PostingInput } from "./postings";

export const CURRENCIES = ["UZS", "USD", "EUR", "RUB"] as const;
export const PERIODS = ["month", "hour", "day", "week", "year", "project"] as const;
export const FORMATS = ["office", "remote", "hybrid"] as const;
export const SCHEDULES = ["full_time", "part_time", "shift", "flexible"] as const;

export type ContactRow = { type: "phone" | "telegram"; value: string };

export type QuestionKey = StandardKey;
export const MAX_QUESTIONS = 3;
export const QUESTION_CHARS = 200;

/** A screening question while it is edited. `id` comes from the server once saved and is kept across edits. */
export type QuestionRow =
  | { id?: string; type: "standard"; key: QuestionKey }
  | { id?: string; type: "yes_no" | "text"; text: string; mustBeYes: boolean };

/** What the form holds while someone types: plain strings, so nothing is reformatted under the cursor. */
export type PostingForm = {
  title: string;
  description: string;
  /** One line per row; empty rows are kept while typing and dropped when sent. */
  responsibilities: string[];
  mustHaves: string[];
  niceToHaves: string[];
  benefits: string;
  skills: string;
  languages: string;
  salaryMin: string;
  salaryMax: string;
  salaryCurrency: (typeof CURRENCIES)[number];
  salaryPeriod: (typeof PERIODS)[number];
  salaryGross: "" | "true" | "false";
  salaryNegotiable: boolean;
  city: string;
  locationText: string;
  workFormat: "" | (typeof FORMATS)[number];
  schedule: "" | (typeof SCHEDULES)[number];
  experience: string;
  deadline: string;
  contacts: ContactRow[];
  questions: QuestionRow[];
};

function questionRowsOf(questions: PostingInput["questions"]): QuestionRow[] {
  return (questions ?? []).flatMap((q): QuestionRow[] => {
    const id = q.id ? { id: q.id } : {};
    if (q.type === "standard") return q.key ? [{ ...id, type: "standard", key: q.key }] : [];
    return [{ ...id, type: q.type, text: q.text ?? "", mustBeYes: q.type === "yes_no" && !!q.mustBeYes }];
  });
}

/** Folded words, so "Can you drive?" and "can you  drive" count as one question (as on the server). */
export const foldQuestion = (text: string) => text.trim().toLowerCase().replace(/\s+/gu, " ");

/**
 * The questions sent to the API: at most 3, standard ones once, custom ones of at least 3 characters and not asked
 * twice. A half-written question stays in the form only, so a draft still saves.
 */
export function questionsOf(rows: readonly QuestionRow[]): NonNullable<PostingInput["questions"]> {
  const keys = new Set<string>();
  const texts = new Set<string>();
  const out: NonNullable<PostingInput["questions"]> = [];
  for (const row of rows) {
    if (out.length >= MAX_QUESTIONS) break;
    const id = row.id ? { id: row.id } : {};
    if (row.type === "standard") {
      if (keys.has(row.key)) continue;
      keys.add(row.key);
      out.push({ ...id, type: "standard", key: row.key });
      continue;
    }
    const text = row.text.trim().slice(0, QUESTION_CHARS);
    const folded = foldQuestion(text);
    if (text.length < 3 || texts.has(folded)) continue;
    texts.add(folded);
    out.push({ ...id, type: row.type, text, ...(row.type === "yes_no" && row.mustBeYes ? { mustBeYes: true } : {}) });
  }
  return out;
}

/** Why a custom question would not be sent: too short, or the same as one above it. */
export function questionProblem(rows: readonly QuestionRow[], index: number): "tooShort" | "duplicate" | null {
  const row = rows[index];
  if (!row || row.type === "standard") return null;
  const text = row.text.trim();
  if (text.length < 3) return text ? "tooShort" : null;
  const folded = foldQuestion(text);
  return rows.slice(0, index).some((r) => r.type !== "standard" && foldQuestion(r.text) === folded) ? "duplicate" : null;
}

export function formOf(c: PostingInput | PostingContent): PostingForm {
  return {
    title: c.title ?? "",
    description: c.description ?? "",
    responsibilities: [...(c.responsibilities ?? [])],
    mustHaves: [...(c.mustHaves ?? [])],
    niceToHaves: [...(c.niceToHaves ?? [])],
    benefits: (c.benefits ?? []).join("\n"),
    skills: (c.skills ?? []).join(", "),
    languages: (c.languagesRequired ?? []).join(", "),
    salaryMin: c.salaryMin == null ? "" : String(c.salaryMin),
    salaryMax: c.salaryMax == null ? "" : String(c.salaryMax),
    salaryCurrency: c.salaryCurrency ?? "UZS",
    salaryPeriod: c.salaryPeriod ?? "month",
    salaryGross: c.salaryGross == null ? "" : c.salaryGross ? "true" : "false",
    salaryNegotiable: c.salaryNegotiable ?? false,
    city: c.city ?? "",
    locationText: c.locationText ?? "",
    workFormat: c.workFormat ?? "",
    schedule: c.schedule ?? "",
    experience: c.experienceYearsMin == null ? "" : String(c.experienceYearsMin),
    deadline: c.deadline ?? "",
    contacts: (c.extraContacts ?? []).map((m) => ({ type: m.type, value: m.value })),
    questions: questionRowsOf(c.questions),
  };
}

/** "7 000 000" and "7,000,000" are typed for readability; only whole non-negative amounts are kept. */
export function amountOf(text: string): number | null {
  const digits = text.replace(/[\s,.'’_]/g, "");
  if (!/^\d{1,13}$/.test(digits)) return null;
  return Number(digits);
}

/** A contact the API will accept: an Uzbek phone number or a Telegram username. Others stay in the form only. */
export function contactLooksValid(c: ContactRow): boolean {
  const value = c.value.trim();
  if (c.type === "telegram") return /^(?:https:\/\/)?(?:t\.me\/|@)?[A-Za-z][A-Za-z0-9_]{4,31}$/.test(value);
  const digits = value.replace(/\D/g, "");
  return digits.length === 9 || (digits.length === 12 && digits.startsWith("998"));
}

const listOf = (items: string[], max: number, length: number) => items.slice(0, max).map((s) => s.slice(0, length));
const rowsOf = (rows: string[]) => rows.map((s) => s.trim()).filter(Boolean);

/** Up to 8 must-haves and 8 nice-to-haves of 200 characters; the API derives `requirements` from both. */
export const MAX_CRITERIA = 8;
export const CRITERION_CHARS = 200;
export const MAX_DUTIES = 20;
export const DUTY_CHARS = 300;

/**
 * The content sent to the API. Empty fields are null or absent, lists are split, amounts parsed. A maximum below
 * the minimum is dropped rather than refused, so a half-typed range never stops a draft from saving.
 */
export function contentOf(f: PostingForm): PostingInput {
  const min = amountOf(f.salaryMin);
  const max = amountOf(f.salaryMax);
  const amount = min !== null || max !== null;
  const experience = f.experience.trim() === "" ? null : Number(f.experience.replace(",", "."));
  return {
    title: f.title.trim(),
    description: f.description.trim(),
    responsibilities: listOf(rowsOf(f.responsibilities), MAX_DUTIES, DUTY_CHARS),
    mustHaves: listOf(rowsOf(f.mustHaves), MAX_CRITERIA, CRITERION_CHARS),
    niceToHaves: listOf(rowsOf(f.niceToHaves), MAX_CRITERIA, CRITERION_CHARS),
    benefits: listOf(linesToList(f.benefits), 20, 300),
    skills: listOf(commasToList(f.skills), 30, 60),
    languagesRequired: listOf(commasToList(f.languages), 6, 40),
    salaryMin: min,
    salaryMax: max !== null && min !== null && max < min ? null : max,
    salaryCurrency: amount ? f.salaryCurrency : null,
    salaryPeriod: amount ? f.salaryPeriod : null,
    salaryGross: f.salaryGross === "" ? null : f.salaryGross === "true",
    salaryNegotiable: f.salaryNegotiable,
    city: f.city.trim() || null,
    locationText: f.locationText.trim() || null,
    workFormat: f.workFormat || null,
    schedule: f.schedule || null,
    experienceYearsMin: experience !== null && Number.isFinite(experience) && experience >= 0 && experience <= 50 ? experience : null,
    deadline: /^\d{4}-\d{2}-\d{2}$/.test(f.deadline) ? f.deadline : null,
    extraContacts: f.contacts.filter(contactLooksValid).map((c) => ({ type: c.type, value: c.value.trim() })),
    questions: questionsOf(f.questions),
  };
}

/** Whether two forms would send the same content (used for "Unsaved changes" on a live posting). */
export function sameContent(a: PostingForm, b: PostingForm): boolean {
  return JSON.stringify(contentOf(a)) === JSON.stringify(contentOf(b));
}

/**
 * Whether the lines the assistant checks applicants against would change (HIRING_PLAN.md H3): must-haves,
 * nice-to-haves, minimum years, languages or a yes/no question where only a yes fits (H9). Order and letter case do
 * not count, like the backend's checklist hash.
 */
export function sameChecklist(a: PostingForm, b: PostingForm): boolean {
  const key = (f: PostingForm) => {
    const c = contentOf(f);
    const set = (list: readonly string[] | null | undefined) =>
      [...new Set((list ?? []).map((s) => s.trim().toLowerCase().replace(/\s+/gu, " ")))].sort();
    const mustBeYes = (c.questions ?? []).flatMap((q) => (q.type === "yes_no" && q.mustBeYes && q.text ? [q.text] : []));
    return JSON.stringify([
      set(c.mustHaves),
      set(c.niceToHaves),
      set(c.languagesRequired),
      c.experienceYearsMin ?? null,
      set(mustBeYes),
    ]);
  };
  return key(a) === key(b);
}
