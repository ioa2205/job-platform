/** Isolated deterministic CPU measurement: generated profiles, unreviewed posts, no DB or provider. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import { setTimeout as delay } from "node:timers/promises";
import { assessCandidate, type AssessmentCandidate, type AssessmentVacancy } from "../modules/matching/assessment.js";

let networkAttempts = 0;
globalThis.fetch = async () => {
  networkAttempts++;
  throw new Error("Network and AI are prohibited in this CPU measurement");
};
const records = (await readFile(new URL("../../eval/vacancies.jsonl", import.meta.url), "utf8"))
  .trim()
  .split(/\r?\n/)
  .map((line) => JSON.parse(line));
const sourceRows = records.flatMap((record) =>
  record.expected.vacancies.map((fields: AssessmentVacancy) => ({ ...fields, description: record.text })),
);
const candidate: AssessmentCandidate = {
  accountId: "generated-cpu-measurement",
  targetRoles: ["Frontend developer"],
  pastTitles: ["Software developer"],
  skills: ["JavaScript", "TypeScript", "React", "HTML", "CSS", "Git"],
  languages: [],
  experienceYears: 3,
  preferences: {
    salaryMin: null,
    salaryCurrency: "UZS",
    salaryPeriod: "month",
    locations: [],
    workFormats: [],
    schedules: [],
    dealBreakers: [],
    blockedCompanies: [],
    hardRules: {},
  },
  feedback: { appliedTitles: [], skippedRoleTitles: [] },
  evidence: Array.from({ length: 12 }, (_, i) => ({
    id: `generated-${i}`,
    kind: "project",
    text: `Project ${i}: build user interfaces with React and TypeScript. Develop web interfaces and build APIs using JavaScript. Write tests and resolve customer issues.`,
  })),
};
const suggestedCv = Array.from(
  { length: 30 },
  (_, i) =>
    `Generated project ${i}: JavaScript React TypeScript. Build user interfaces, develop web interfaces, analyze datasets and prepare reports. Veb interfeys yaratish. Разработка интерфейсов.`,
);
const now = new Date("2026-10-25T00:00:00Z");
const results = [];
for (const [name, tentativeTexts] of [
  ["confirmed-profile", []],
  ["profile-with-unreviewed-cv", suggestedCv],
] as const) {
  const profile = { ...candidate, tentativeTexts: [...tentativeTexts] };
  const jobs = Array.from({ length: 250 }, (_, i): AssessmentVacancy => ({
    title: "Frontend developer",
    company: `Generated ${name} ${i}`,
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
    ...sourceRows[i % sourceRows.length],
    deadline: null,
    expiresAt: null,
  }));
  // Keep keys distinct even when source records share employers; both runs use the same keys.
  jobs.forEach((job, i) => {
    job.company = `Generated ${name} ${i}`;
  });
  let largestTimerGapMs = 0;
  let previousTick = performance.now();
  const heartbeat = setInterval(() => {
    const tick = performance.now();
    largestTimerGapMs = Math.max(largestTimerGapMs, tick - previousTick);
    previousTick = tick;
  }, 10);
  heartbeat.unref();
  await delay(25);
  const start = performance.now();
  const cold = jobs.map((job) => assessCandidate(profile, job, now));
  const coldMs = performance.now() - start;
  await delay(25);
  const warmStart = performance.now();
  const warm = jobs.map((job) => assessCandidate(profile, job, now));
  const warmMs = performance.now() - warmStart;
  await delay(25);
  clearInterval(heartbeat);
  assert.deepEqual(cold, warm);
  results.push({
    name,
    jobs: jobs.length,
    tentativeFacts: tentativeTexts.length,
    coldMs: +coldMs.toFixed(1),
    warmMs: +warmMs.toFixed(1),
    largestTimerGapMs: +largestTimerGapMs.toFixed(1),
    outputSha256: createHash("sha256").update(JSON.stringify(cold)).digest("hex"),
  });
}
assert.equal(networkAttempts, 0);
const report = {
  generatedProfiles: true,
  sourceRecords: records.length,
  humanRelevanceReview: false,
  productionBenchmark: false,
  databaseQueries: 0,
  networkAttempts,
  results,
};
if (process.argv[2]) await writeFile(process.argv[2], JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify(report, null, 2));
