/**
 * Evaluation set for vacancy extraction (PLAN.md → M0): real posts with their contacts anonymized, and the
 * expected result. Cases start as labels from a strong model ("reviewed": false) and become ground truth once a
 * person has checked them ("reviewed": true). Scores compare any extraction setup against the expected result.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import type { PostLanguage } from "../lib/text.js";
import { trigramSimilarity, normalize } from "../lib/text.js";
import type { ExtractedVacancy, ExtractionResult } from "../modules/vacancies/extract.js";
import { withoutChannels } from "../modules/vacancies/pipeline.js";

export type EvalVacancy = {
  title: string;
  company: string | null;
  salary: { min: number | null; max: number | null; currency: string | null; period: string | null };
  city: string | null;
  workFormat: string | null;
  /** "type:value", lowercased and sorted. */
  apply: string[];
};

export type EvalCase = {
  id: string;
  url: string;
  channel: string;
  language: PostLanguage;
  text: string;
  images: string[];
  expected: { kind: ExtractionResult["kind"]; vacancies: EvalVacancy[] };
  labeledBy: string;
  reviewed: boolean;
  note?: string;
};

export function toEvalVacancy(v: ExtractedVacancy, channels: Set<string>): EvalVacancy {
  return {
    title: v.title,
    company: v.company,
    salary: { min: v.salaryMin, max: v.salaryMax, currency: v.salaryCurrency, period: v.salaryPeriod },
    city: v.city,
    workFormat: v.workFormat,
    apply: withoutChannels(v.applyMethods, channels)
      .map((m) => `${m.type}:${m.value.toLowerCase()}`)
      .sort(),
  };
}

export function readCases(file: string): EvalCase[] {
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as EvalCase);
}

export function writeCases(file: string, cases: EvalCase[]): void {
  writeFileSync(file, cases.map((c) => JSON.stringify(c)).join("\n") + "\n");
}

// ── Scoring ─────────────────────────────────────────────────────────────────

export const FIELDS = ["title", "company", "salary", "city", "workFormat", "apply"] as const;
export type Field = (typeof FIELDS)[number];

const same = {
  title: (a: EvalVacancy, b: EvalVacancy) => trigramSimilarity(a.title, b.title) >= 0.8,
  company: (a: EvalVacancy, b: EvalVacancy) =>
    (!a.company && !b.company) || (!!a.company && !!b.company && trigramSimilarity(a.company, b.company) >= 0.7),
  salary: (a: EvalVacancy, b: EvalVacancy) => JSON.stringify(a.salary) === JSON.stringify(b.salary),
  city: (a: EvalVacancy, b: EvalVacancy) => normalize(a.city ?? "") === normalize(b.city ?? ""),
  workFormat: (a: EvalVacancy, b: EvalVacancy) => a.workFormat === b.workFormat,
  apply: (a: EvalVacancy, b: EvalVacancy) => a.apply.join("|") === b.apply.join("|"),
} satisfies Record<Field, (a: EvalVacancy, b: EvalVacancy) => boolean>;

export type CaseScore = {
  id: string;
  language: PostLanguage;
  kindOk: boolean;
  expected: number;
  actual: number;
  paired: number;
  /** Per field: how many expected vacancies got it right (a missed vacancy gets nothing right). */
  fields: Record<Field, number>;
  misses: string[];
};

/** Pairs expected and actual vacancies by title (a post can list several), then compares field by field. */
export function scoreCase(c: EvalCase, actual: { kind: ExtractionResult["kind"]; vacancies: EvalVacancy[] }): CaseScore {
  const fields = Object.fromEntries(FIELDS.map((f) => [f, 0])) as Record<Field, number>;
  const misses: string[] = [];
  const free = [...actual.vacancies];
  let paired = 0;
  for (const exp of c.expected.vacancies) {
    let best = -1;
    let bestSim = 0.5;
    free.forEach((a, i) => {
      const sim = trigramSimilarity(exp.title, a.title);
      if (sim >= bestSim) [best, bestSim] = [i, sim];
    });
    if (best === -1) {
      misses.push(`missed "${exp.title}"`);
      continue;
    }
    const got = free.splice(best, 1)[0]!;
    paired++;
    for (const f of FIELDS) {
      if (same[f](exp, got)) fields[f]++;
      else misses.push(`${f}: expected ${JSON.stringify(exp[f])}, got ${JSON.stringify(got[f])}`);
    }
  }
  for (const extra of free) misses.push(`extra "${extra.title}"`);
  if (c.expected.kind !== actual.kind) misses.unshift(`kind: expected ${c.expected.kind}, got ${actual.kind}`);
  return {
    id: c.id,
    language: c.language,
    kindOk: c.expected.kind === actual.kind,
    expected: c.expected.vacancies.length,
    actual: actual.vacancies.length,
    paired,
    fields,
    misses,
  };
}

export type Summary = {
  cases: number;
  kindAccuracy: number;
  vacancyRecall: number;
  vacancyPrecision: number;
  fieldAccuracy: Record<Field, number>;
};

export function summarize(scores: CaseScore[]): Summary {
  const sum = (f: (s: CaseScore) => number) => scores.reduce((acc, s) => acc + f(s), 0);
  const expected = sum((s) => s.expected);
  const actual = sum((s) => s.actual);
  const paired = sum((s) => s.paired);
  const ratio = (a: number, b: number) => (b === 0 ? 1 : a / b);
  return {
    cases: scores.length,
    kindAccuracy: ratio(
      sum((s) => (s.kindOk ? 1 : 0)),
      scores.length,
    ),
    vacancyRecall: ratio(paired, expected),
    vacancyPrecision: ratio(paired, actual),
    fieldAccuracy: Object.fromEntries(
      FIELDS.map((f) => [
        f,
        ratio(
          sum((s) => s.fields[f]),
          expected,
        ),
      ]),
    ) as Record<Field, number>,
  };
}
