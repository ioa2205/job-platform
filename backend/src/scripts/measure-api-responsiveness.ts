/** Generated local-only account/catalogue; measure an API read while matching occupies the same event loop. */
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import { config } from "../config.js";
import { db, sqlClient } from "../db/client.js";
import { aiUsage, facts, preferences } from "../db/schema.js";
import { buildServer } from "../http/server.js";
import { stopQueue } from "../jobs/queue.js";
import { refreshCatalogue } from "../modules/matching/catalogue.js";
import { prepareCandidateTestDatabase } from "./candidate-test-data.js";

config.CANDIDATE_ASSESSMENT_MODE = "enabled";
await prepareCandidateTestDatabase("benchmark", 250);
let externalHttpAttempts = 0;
globalThis.fetch = async () => {
  externalHttpAttempts++;
  throw new Error("External HTTP is prohibited in this benchmark");
};
const app = await buildServer();
try {
  await app.ready();
  const registered = await app.inject({
    method: "POST",
    url: "/api/v1/auth/register",
    headers: { origin: "http://localhost:5173", "x-requested-with": "fetch" },
    payload: {
      email: "responsiveness@example.com",
      password: "Morning-stack-local-check-2026!",
      displayName: "Generated candidate",
      locale: "en",
    },
  });
  assert.equal(registered.statusCode, 201, registered.json().error?.code);
  const userId = registered.json().user.id as string;
  const cookie = String(registered.headers["set-cookie"]).split(";")[0]!;
  await db.insert(preferences).values({ userId, targetRoles: ["Frontend developer"], hardRules: {}, instantAlerts: false });
  const factRows: Array<typeof facts.$inferInsert> = [
    ...["JavaScript", "TypeScript", "React", "HTML", "CSS", "Git"].map((text, i) => ({
      userId,
      kind: "skill" as const,
      text,
      data: { name: text },
      source: "candidate" as const,
      status: "confirmed" as const,
      sortOrder: i,
    })),
    ...Array.from({ length: 12 }, (_, i) => ({
      userId,
      kind: "project" as const,
      text: `Project ${i}: build user interfaces with React and TypeScript. Develop web interfaces and build APIs using JavaScript. Write tests and resolve customer issues.`,
      data: { title: `Generated project ${i}` },
      source: "candidate" as const,
      status: "confirmed" as const,
      sortOrder: 10 + i,
    })),
    ...Array.from({ length: 30 }, (_, i) => ({
      userId,
      kind: "project" as const,
      text: `Generated project ${i}: JavaScript React TypeScript. Build user interfaces, develop web interfaces, analyze datasets and prepare reports. Veb interfeys yaratish. Разработка интерфейсов.`,
      data: {},
      source: "cv" as const,
      status: "suggested" as const,
      sortOrder: 30 + i,
    })),
  ];
  await db.insert(facts).values(factRows);
  console.log("Generated local fixture ready; measuring cold feed and concurrent liveness.");
  let queries = 0;
  sqlClient.options.debug = () => {
    queries++;
  };
  const start = performance.now();
  let previousTick = start;
  let largestTimerGapMs = 0;
  const heartbeat = setInterval(() => {
    const tick = performance.now();
    largestTimerGapMs = Math.max(largestTimerGapMs, tick - previousTick);
    previousTick = tick;
  }, 20);
  heartbeat.unref();
  const liveness = new Promise<{ scheduledDelayMs: number; handlerAndDispatchMs: number; status: number }>((resolve, reject) => {
    setTimeout(() => {
      const dispatched = performance.now();
      void app.inject({ method: "GET", url: "/health/live" }).then(
        (response) =>
          resolve({
            scheduledDelayMs: +(dispatched - start - 50).toFixed(1),
            handlerAndDispatchMs: +(performance.now() - dispatched).toFixed(1),
            status: response.statusCode,
          }),
        reject,
      );
    }, 50);
  });
  const coldFeed = await app.inject({ method: "GET", url: "/api/v1/feed?tab=explore&limit=20", headers: { cookie } });
  const coldMs = performance.now() - start;
  const coldQueries = queries;
  const probe = await liveness;
  await new Promise((resolve) => setTimeout(resolve, 25));
  clearInterval(heartbeat);
  assert.equal(coldFeed.statusCode, 200);
  assert.equal(coldFeed.json().items.length, 20);
  assert.equal(coldFeed.json().refresh.state, "queued");
  assert.equal(probe.status, 200);
  const refreshStarted = performance.now();
  let backgroundPreviousTick = refreshStarted;
  let backgroundLargestTimerGapMs = 0;
  const backgroundHeartbeat = setInterval(() => {
    const tick = performance.now();
    backgroundLargestTimerGapMs = Math.max(backgroundLargestTimerGapMs, tick - backgroundPreviousTick);
    backgroundPreviousTick = tick;
  }, 20);
  backgroundHeartbeat.unref();
  const backgroundLiveness = new Promise<{ scheduledDelayMs: number; handlerAndDispatchMs: number; status: number }>((resolve, reject) => {
    setTimeout(() => {
      const dispatched = performance.now();
      void app.inject({ method: "GET", url: "/health/live" }).then(
        (response) =>
          resolve({
            scheduledDelayMs: +(dispatched - refreshStarted - 50).toFixed(1),
            handlerAndDispatchMs: +(performance.now() - dispatched).toFixed(1),
            status: response.statusCode,
          }),
        reject,
      );
    }, 50);
  });
  await refreshCatalogue(userId);
  const backgroundRefreshMs = performance.now() - refreshStarted;
  const backgroundProbe = await backgroundLiveness;
  await new Promise((resolve) => setTimeout(resolve, 25));
  clearInterval(backgroundHeartbeat);
  assert.equal(backgroundProbe.status, 200);
  queries = 0;
  const warmStart = performance.now();
  const warmFeed = await app.inject({ method: "GET", url: "/api/v1/feed?tab=explore&limit=20", headers: { cookie } });
  const warmMs = performance.now() - warmStart;
  const warmQueries = queries;
  sqlClient.options.debug = false;
  assert.equal(warmFeed.statusCode, 200);
  assert.equal(warmFeed.json().total, 250);
  const aiCalls = (await db.select().from(aiUsage)).length;
  assert.equal(aiCalls, 0);
  assert.equal(externalHttpAttempts, 0);
  const report = {
    productionBenchmark: false,
    transport: "Fastify inject with actual authentication and isolated PostgreSQL",
    generatedVacancies: 250,
    confirmedFacts: 18,
    tentativeFacts: 30,
    coldFeed: { ms: +coldMs.toFixed(1), databaseStatements: coldQueries, total: coldFeed.json().total },
    firstPageDefinition: "Bounded 20-job seed; full catalogue refresh runs separately",
    backgroundRefresh: {
      ms: +backgroundRefreshMs.toFixed(1),
      concurrentLiveness: backgroundProbe,
      eventLoop: { intervalMs: 20, largestTimerGapMs: +backgroundLargestTimerGapMs.toFixed(1) },
    },
    warmFeed: { ms: +warmMs.toFixed(1), databaseStatements: warmQueries, total: warmFeed.json().total },
    concurrentLiveness: probe,
    eventLoop: { intervalMs: 20, largestTimerGapMs: +largestTimerGapMs.toFixed(1) },
    aiCalls,
    externalHttpAttempts,
  };
  if (process.argv[2]) await writeFile(process.argv[2], JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify(report, null, 2));
} finally {
  sqlClient.options.debug = false;
  await app.close();
  await stopQueue();
  await sqlClient.end();
}
