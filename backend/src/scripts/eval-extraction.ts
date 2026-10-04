/**
 * Scores vacancy extraction against the evaluation set (eval/vacancies.jsonl).
 *
 *   pnpm eval:extraction                       current configuration (AI_MODEL_FAST)
 *   pnpm eval:extraction --model <name>        another model of the configured provider
 *   pnpm eval:extraction --rules               rule-based extraction only (no AI)
 *   options: --reviewed-only, --limit N, --show-misses, --min-field 0.8 (exit 1 below it)
 *
 * Every AI change must pass this before release (PLAN.md → Quality bar).
 */
import path from "node:path";
import { randomUUID } from "node:crypto";
import { parseArgs } from "node:util";
import { and, eq, gte, sql } from "drizzle-orm";
import { aiStatus, createProvider, setAiProvider } from "../ai/index.js";
import { estimateCostUsd } from "../ai/pricing.js";
import { config } from "../config.js";
import { db, sqlClient } from "../db/client.js";
import { aiUsage } from "../db/schema.js";
import { SEED_CHANNELS } from "../db/seed.js";
import { FIELDS, readCases, scoreCase, summarize, toEvalVacancy, type CaseScore, type EvalCase } from "../eval/extraction.js";
import { extractVacancies } from "../modules/vacancies/extract.js";
import { loadImages } from "../modules/vacancies/pipeline.js";

const { values: args } = parseArgs({
  options: {
    model: { type: "string" },
    rules: { type: "boolean", default: false },
    "reviewed-only": { type: "boolean", default: false },
    limit: { type: "string" },
    "show-misses": { type: "boolean", default: false },
    "min-field": { type: "string" },
    file: { type: "string", default: "eval/vacancies.jsonl" },
  },
});

if (args.rules) setAiProvider(null);
else if (args.model) setAiProvider(createProvider({ ...config, AI_MODEL_FAST: args.model }));
const setup = args.rules ? "rules" : `${aiStatus().provider}:${aiStatus().fastModel}`;

let cases = readCases(path.resolve(args.file));
if (args["reviewed-only"]) cases = cases.filter((c) => c.reviewed);
if (args.limit) cases = cases.slice(0, Number(args.limit));
if (!cases.length) throw new Error(`No cases in ${args.file}; run pnpm eval:build first`);

const channels = new Set(SEED_CHANNELS.map((c) => c.handle.toLowerCase()));
const started = new Date();
const scores: CaseScore[] = [];
const latencies: number[] = [];
const operationId = randomUUID();
let errors = 0;

async function run(c: EvalCase) {
  const t0 = Date.now();
  const images = c.images.length ? await loadImages(c.images) : [];
  const result = await extractVacancies({ text: c.text, images, url: c.url }, null, { scope: "evaluation", operationId });
  if (!args.rules && result.extractedBy === "heuristic") throw new Error("AI evaluation fell back to rules; check provider configuration");
  latencies.push(Date.now() - t0);
  const own = new Set([...channels, c.channel.toLowerCase()]);
  scores.push(scoreCase(c, { kind: result.kind, vacancies: result.vacancies.map((v) => toEvalVacancy(v, own)) }));
}

// A few at a time: fast enough, and gentle on provider rate limits.
const queue = [...cases];
await Promise.all(
  Array.from({ length: 4 }, async () => {
    for (let c = queue.shift(); c; c = queue.shift()) {
      await run(c).catch((err) => {
        errors++;
        const failed = scoreCase(c!, { kind: "other", vacancies: [] });
        failed.kindOk = false;
        scores.push(failed);
        console.log(`${c!.id}: ${(err as Error).message}`);
      });
    }
  }),
);

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const report = (label: string, group: CaseScore[]) => {
  const s = summarize(group);
  console.log(
    `${label.padEnd(10)} cases ${String(s.cases).padStart(4)}  kind ${pct(s.kindAccuracy).padStart(6)}  recall ${pct(s.vacancyRecall).padStart(6)}  precision ${pct(s.vacancyPrecision).padStart(6)}  ` +
      FIELDS.map((f) => `${f} ${pct(s.fieldAccuracy[f])}`).join("  "),
  );
  return s;
};

console.log(`\nExtraction: ${setup} · ${cases.length} cases (${cases.filter((c) => c.reviewed).length} reviewed)\n`);
const overall = report("all", scores);
for (const lang of [...new Set(scores.map((s) => s.language))].sort()) {
  report(
    lang,
    scores.filter((s) => s.language === lang),
  );
}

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
console.log(`\nLatency p50 ${at(0.5)} ms · p95 ${at(0.95)} ms`);
for (const u of usage) {
  const cost = estimateCostUsd(u.model, u.input, u.output);
  console.log(
    `${u.model}: ${u.calls} calls · ${u.input} in / ${u.output} out tokens` +
      (cost !== null ? ` · $${cost.toFixed(4)} ($${(cost / cases.length).toFixed(5)} per post)` : " · price unknown"),
  );
}

if (args["show-misses"]) {
  console.log("\nDifferences from the expected result:");
  for (const s of scores.filter((x) => x.misses.length)) console.log(`\n${s.id}\n  ${s.misses.join("\n  ")}`);
}

const minField = args["min-field"] ? Number(args["min-field"]) : null;
const failing = minField === null ? [] : FIELDS.filter((f) => overall.fieldAccuracy[f] < minField);
if (failing.length) {
  console.log(`\nBelow ${pct(minField!)}: ${failing.join(", ")}`);
  process.exitCode = 1;
}
await sqlClient.end();
if (errors) {
  console.log(`${errors} failed cases counted in the evaluation.`);
  process.exitCode = 1;
}
