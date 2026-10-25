/** No provider imports. Replays extracted fields for consistency, never for human relevance accuracy. */
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import {
  assessCandidate,
  assessmentCacheStats,
  ASSESSMENT_VERSION,
  type AssessmentCandidate,
  type AssessmentVacancy,
} from "../modules/matching/assessment.js";
import { DICTIONARY_VERSION } from "../modules/matching/signals.js";
let networkCalls = 0;
globalThis.fetch = async () => {
  networkCalls++;
  throw new Error("Network/AI is prohibited in matching evaluation");
};
const c: AssessmentCandidate = {
  accountId: "offline-evaluation",
  targetRoles: ["Frontend developer"],
  pastTitles: [],
  skills: ["JS", "React"],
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
const base: AssessmentVacancy = {
  title: "Frontend developer",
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
const now = new Date("2026-10-25T00:00:00Z");
const titles = ["Frontend developer", "Фронтенд разработчик", "Frontend dasturchi", "frontend дастурчи"];
const duties = ["Build user interfaces", "Разработка интерфейсов", "Veb interfeys", "Веб интерфейс"];
let seed = 2205;
for (let i = 0; i < 240; i++) {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  const v = {
    ...base,
    title: `${titles[seed % titles.length]}${i % 2 ? "!" : ""}`,
    skills: [i % 2 ? "JavaScript" : "JS", "React"],
    responsibilities: [duties[(seed >>> 2) % duties.length]!],
  };
  const supported = assessCandidate(c, v, now);
  const sparse = assessCandidate({ ...c, skills: [] }, v, now);
  assert.equal(supported.eligibility, "eligible");
  assert.equal(supported.fit, "strong");
  assert.equal(sparse.eligibility, "eligible");
  assert.ok(supported.rank >= sparse.rank);
}
const records = (await readFile(new URL("../../eval/vacancies.jsonl", import.meta.url), "utf8"))
  .trim()
  .split(/\r?\n/)
  .map((s) => JSON.parse(s));
const fits: Record<string, number> = {};
let replayed = 0;
for (const record of records)
  for (const fields of record.expected.vacancies) {
    const v = { ...base, ...fields, description: record.text, deadline: null, expiresAt: null };
    const first = assessCandidate(c, v, now);
    assert.deepEqual(first, assessCandidate(c, v, now));
    fits[first.fit] = (fits[first.fit] ?? 0) + 1;
    replayed++;
  }
const generated = Array.from({ length: 1000 }, (_, i) => ({
  ...base,
  title: `Frontend developer ${i}`,
  company: `Generated ${i}`,
  skills: i % 3 ? [] : ["React", "JavaScript"],
  description: i % 2 ? "Build user interfaces" : "",
}));
const start = performance.now();
const cold = generated.map((v) => assessCandidate(c, v, now));
const middle = performance.now();
const warm = generated.map((v) => assessCandidate(c, v, now));
const end = performance.now();
assert.deepEqual(cold, warm);
assert.equal(networkCalls, 0);
const report = {
  policy: ASSESSMENT_VERSION,
  dictionary: DICTIONARY_VERSION,
  specificationVariations: 240,
  sourceRecords: records.length,
  sourceHumanReviewed: records.filter((r) => r.reviewed === true).length,
  replayedExtractedVacancies: replayed,
  replayFitDistribution: fits,
  replayPurpose: "errors and consistency; no human relevance accuracy claim",
  aiCalls: 0,
  networkCalls,
  pureBenchmark: {
    generatedVacancies: generated.length,
    coldMs: Math.round((middle - start) * 10) / 10,
    warmMs: Math.round((end - middle) * 10) / 10,
    databaseQueries: 0,
    productionPerformance: false,
  },
  signalCache: assessmentCacheStats,
  apiDatabaseQueryCounts: "not measured by this offline script; see the separate real API performance artifact",
  apiJourney: "not exercised by this offline script; see the verification record for real API browser checks",
  realDeviceTelegram: "unverified",
};
if (process.argv[2]) await writeFile(process.argv[2], JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify(report, null, 2));
