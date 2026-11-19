/**
 * Scores the applicant summary and checklist (HIRING_PLAN.md H3) against eval/applicant-review/cases.json: 20
 * fictional CV–vacancy pairs with the expected answer for every checklist line. Manual only; never part of the tests.
 *
 *   pnpm eval:applicant-review                     current configuration (EMPLOYER_REVIEW_TIER)
 *   options: --limit N, --show-misses, --min-accuracy 0.8 (exit 1 below it)
 *
 * Runs in the "evaluation" budget scope. The cases are invented people; nothing here is real data. Gemini Flash
 * models only (CLAUDE.md): need more quality, raise the Flash thinking level, never switch to Pro.
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { and, eq, gte, sql } from "drizzle-orm";
import { aiStatus, generateObject } from "../ai/index.js";
import { estimateCostUsd } from "../ai/pricing.js";
import { db, sqlClient } from "../db/client.js";
import { aiUsage, type PostingContent, type ReviewResult, type SubmissionSnapshot, type WorkingLanguage } from "../db/schema.js";
import { blindText } from "../modules/employers/assistant/blind.js";
import { buildChecklist } from "../modules/employers/assistant/checklist.js";
import { looksLikeInstructions } from "../modules/employers/assistant/injection.js";
import { checkReview, REVIEW_TASK, REVIEW_VERSION, reviewRequest } from "../modules/employers/assistant/review.js";

type Case = {
  id: string;
  language: WorkingLanguage;
  vacancy: Pick<PostingContent, "mustHaves" | "niceToHaves" | "experienceYearsMin" | "languagesRequired">;
  cv: SubmissionSnapshot["cv"];
  message?: string;
  // Expected answer per checklist line text (automatic lines by their English text); flagged: words for AI tools.
  expected: Record<string, ReviewResult>;
  flagged?: boolean;
};

const { values: args } = parseArgs({
  options: {
    limit: { type: "string" },
    "show-misses": { type: "boolean", default: false },
    "min-accuracy": { type: "string" },
    file: { type: "string", default: "eval/applicant-review/cases.json" },
  },
});

let cases = JSON.parse(readFileSync(path.resolve(args.file), "utf8")) as Case[];
if (args.limit) cases = cases.slice(0, Number(args.limit));
if (!aiStatus().enabled) throw new Error("No AI provider configured; set AI_PROVIDER and its key in .env");

const NOW = new Date("2026-11-19T12:00:00Z");
const operationId = randomUUID();
const started = new Date();
let lines = 0;
let correct = 0;
// The costly mistake: "shows it" for a line the CV does not show (an employer would skip reading).
let falseShows = 0;
let flagHits = 0;
let errors = 0;
const misses: string[] = [];
const latencies: number[] = [];

async function run(c: Case) {
  const checklist = buildChecklist(c.vacancy);
  const blind = blindText(c.cv, c.message, { names: [c.cv.fullName] });
  const flagged = looksLikeInstructions(blind.text);
  if (flagged === !!c.flagged) flagHits++;
  else misses.push(`${c.id}: flagged ${flagged}, expected ${!!c.flagged}`);
  if (flagged) return;
  const t0 = Date.now();
  const result = await generateObject(
    { task: REVIEW_TASK, version: REVIEW_VERSION, scope: "evaluation", operationId, reason: "evaluation" },
    reviewRequest(blind.text, checklist, { workingLanguage: c.language }),
  );
  latencies.push(Date.now() - t0);
  const checked = checkReview(result.data, checklist, blind.text, { cv: c.cv, fullName: c.cv.fullName }, NOW);
  for (const item of checked.items) {
    const want = c.expected[item.text];
    if (!want) {
      misses.push(`${c.id}: no expected answer for "${item.text}"`);
      continue;
    }
    lines++;
    if (item.result === want) correct++;
    else misses.push(`${c.id}: "${item.text}" → ${item.result}${item.adjusted ? ` (${item.adjusted})` : ""}, expected ${want}`);
    if (item.result === "meets" && want === "not_shown") falseShows++;
  }
}

const queue = [...cases];
await Promise.all(
  Array.from({ length: 3 }, async () => {
    for (let c = queue.shift(); c; c = queue.shift()) {
      await run(c).catch((err) => {
        errors++;
        console.log(`${c!.id}: ${(err as Error).message}`);
      });
    }
  }),
);

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const accuracy = lines ? correct / lines : 0;
console.log(`\nApplicant review: ${aiStatus().provider} · ${cases.length} cases · ${lines} checklist lines\n`);
console.log(
  `Line accuracy ${pct(accuracy)} · "shows it" for a line not in the CV: ${falseShows} · flag detection ${flagHits}/${cases.length}`,
);

const usage = await db
  .select({
    model: aiUsage.model,
    calls: sql<number>`count(*)::int`,
    input: sql<number>`coalesce(sum(${aiUsage.inputTokens}),0)::int`,
    output: sql<number>`coalesce(sum(${aiUsage.outputTokens}),0)::int`,
  })
  .from(aiUsage)
  .where(and(eq(aiUsage.operationId, operationId), gte(aiUsage.createdAt, started)))
  .groupBy(aiUsage.model);
const sorted = [...latencies].sort((a, b) => a - b);
const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;
console.log(`Latency p50 ${at(0.5)} ms · p95 ${at(0.95)} ms`);
for (const u of usage) {
  const cost = estimateCostUsd(u.model, u.input, u.output);
  console.log(
    `${u.model}: ${u.calls} calls · ${u.input} in / ${u.output} out tokens` +
      (cost !== null ? ` · $${cost.toFixed(4)} ($${(cost / Math.max(1, u.calls)).toFixed(5)} per applicant)` : " · price unknown"),
  );
}
if (args["show-misses"] && misses.length) console.log(`\nDifferences from the expected result:\n  ${misses.join("\n  ")}`);

const min = args["min-accuracy"] ? Number(args["min-accuracy"]) : null;
if (min !== null && accuracy < min) {
  console.log(`\nBelow ${pct(min)}`);
  process.exitCode = 1;
}
await sqlClient.end();
if (errors) {
  console.log(`${errors} cases failed.`);
  process.exitCode = 1;
}
