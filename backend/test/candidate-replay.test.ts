import { readFileSync, readdirSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { describe, expect, it, vi } from "vitest";
vi.mock("../src/ai/index.js", () => {
  throw new Error("Offline matching/planning attempted AI");
});
import { assessCandidate, assessmentCacheStats } from "../src/modules/matching/assessment.js";
import type { AssessmentCandidate, AssessmentVacancy } from "../src/modules/matching/assessment.js";

const c: AssessmentCandidate = {
  accountId: "offline",
  targetRoles: ["Buxgalter"],
  pastTitles: [],
  skills: ["Excel", "1C"],
  languages: [],
  experienceYears: null,
  preferences: {
    salaryMin: null,
    salaryCurrency: "UZS",
    salaryPeriod: "month",
    locations: [],
    workFormats: [],
    schedules: [],
    dealBreakers: [],
    blockedCompanies: [],
  },
  feedback: { appliedTitles: [], skippedRoleTitles: [] },
};
const empty: AssessmentVacancy = {
  title: "",
  company: null,
  salaryMin: null,
  salaryMax: null,
  salaryCurrency: null,
  salaryPeriod: null,
  salaryNegotiable: false,
  city: null,
  workFormat: null,
  schedule: null,
  experienceYearsMin: null,
  requirements: [],
  responsibilities: [],
  skills: [],
  languagesRequired: [],
  description: "",
  flags: [],
  scamScore: 0,
};
describe("unreviewed replay and zero-cost guard", () => {
  it("replays all 140 source records for errors/consistency without treating labels as truth", () => {
    const records = readFileSync(new URL("../eval/vacancies.jsonl", import.meta.url), "utf8")
      .trim()
      .split(/\r?\n/)
      .map((s) => JSON.parse(s));
    expect(records).toHaveLength(140);
    expect(records.filter((r) => r.reviewed)).toHaveLength(0);
    let assessed = 0;
    for (const r of records)
      for (const v of r.expected.vacancies) {
        const input = { ...empty, ...v, description: r.text, deadline: null, expiresAt: null };
        const a = assessCandidate(c, input);
        const b = assessCandidate(c, input);
        expect(a).toEqual(b);
        expect(Number.isFinite(a.rank)).toBe(true);
        assessed++;
      }
    console.log(
      JSON.stringify({
        sourceRecords: records.length,
        assessedVacancies: assessed,
        humanReviewed: 0,
        aiCalls: 0,
        scope: "consistency only",
      }),
    );
  });
  it("guards direct AI imports and reports a fixed generated cold/warm run", () => {
    for (const folder of ["matching", "planning"])
      for (const file of readdirSync(new URL(`../src/modules/${folder}/`, import.meta.url)).filter((f) => f.endsWith(".ts"))) {
        const source = readFileSync(new URL(`../src/modules/${folder}/${file}`, import.meta.url), "utf8");
        expect(source).not.toMatch(/from\s+["'][^"']*(?:\/ai\/|@google\/genai|@anthropic-ai\/sdk|\bopenai["'])/);
      }
    const jobs = Array.from({ length: 1000 }, (_, i) => ({
      ...empty,
      title: `Buxgalter ${i}`,
      company: `Generated ${i}`,
      skills: i % 3 === 0 ? ["Excel", "1C"] : [],
      description: i % 2 ? "Hisob yuritish" : "",
    }));
    const begin = performance.now();
    const cold = jobs.map((v) => assessCandidate(c, v));
    const mid = performance.now();
    const warm = jobs.map((v) => assessCandidate(c, v));
    const end = performance.now();
    expect(warm).toEqual(cold);
    console.log(
      JSON.stringify({
        generatedJobs: jobs.length,
        coldMs: Math.round(mid - begin),
        warmMs: Math.round(end - mid),
        cache: assessmentCacheStats,
        aiCalls: 0,
        databaseQueries: 0,
        productionPerformance: false,
      }),
    );
  });
});
