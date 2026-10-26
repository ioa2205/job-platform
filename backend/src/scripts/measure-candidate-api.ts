/** Actual API/PostgreSQL with a separately timed refresh; no external provider or production data. */
import { performance } from "node:perf_hooks";
import { writeFile, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { eq } from "drizzle-orm";
import { config } from "../config.js";
import { db, sqlClient } from "../db/client.js";
import { aiUsage, preferences, users } from "../db/schema.js";
import { buildServer } from "../http/server.js";
import { stopQueue } from "../jobs/queue.js";
import { refreshCatalogue } from "../modules/matching/catalogue.js";
import { prepareCandidateTestDatabase } from "./candidate-test-data.js";

config.CANDIDATE_ASSESSMENT_MODE = "enabled";
await prepareCandidateTestDatabase("benchmark", 1000);
let networkAttempts = 0;
globalThis.fetch = async () => {
  networkAttempts++;
  throw new Error("External HTTP is disabled in this benchmark");
};
const app = await buildServer();
try {
  await app.ready();
  const registered = await app.inject({
    method: "POST",
    url: "/api/v1/auth/register",
    headers: { origin: "http://localhost:5173", "x-requested-with": "fetch" },
    payload: {
      email: "benchmark@example.com",
      password: "Morning-stack-measurement-2026!",
      displayName: "Generated candidate",
      locale: "en",
    },
  });
  if (registered.statusCode !== 201) throw new Error(`Registration failed (${registered.statusCode})`);
  const userId = registered.json().user.id as string;
  await db.insert(preferences).values({ userId, targetRoles: ["Frontend developer"], hardRules: {}, instantAlerts: false });
  await db.update(users).set({ discoveryReady: true }).where(eq(users.id, userId));
  const cookie = String(registered.headers["set-cookie"]).split(";")[0]!;
  let queries = 0;
  sqlClient.options.debug = () => {
    queries++;
  };
  const measure = async (url: string) => {
    queries = 0;
    const start = performance.now();
    const response = await app.inject({ method: "GET", url, headers: { cookie } });
    const ms = Number((performance.now() - start).toFixed(1));
    if (response.statusCode !== 200) throw new Error(`Measurement failed: ${url} (${response.statusCode}) ${response.body}`);
    const body = response.json();
    return { ms, databaseStatements: queries, total: body.total ?? null, returned: body.items?.length ?? body.primary?.length ?? null };
  };
  const coldFeed = await measure("/api/v1/feed?tab=explore&limit=20");
  const refreshStarted = performance.now();
  await refreshCatalogue(userId);
  const backgroundRefreshMs = Number((performance.now() - refreshStarted).toFixed(1));
  const warmFeed = await measure("/api/v1/feed?tab=explore&limit=20");
  const filteredFeed = await measure("/api/v1/feed?tab=explore&q=frontend&salaryMin=5000000&limit=20");
  const coldPlan = await measure("/api/v1/daily-plan");
  const warmPlan = await measure("/api/v1/daily-plan");
  sqlClient.options.debug = false;
  const aiCalls = (await db.select().from(aiUsage)).length;
  if (
    aiCalls ||
    networkAttempts ||
    coldFeed.returned !== 20 ||
    warmFeed.total !== 1000 ||
    coldFeed.databaseStatements < 1 ||
    warmFeed.databaseStatements < 1
  )
    throw new Error("Cost or retrieval invariant failed");
  const report = {
    generatedVacancies: 1000,
    dataset: "candidate-generated-v1",
    realDatabase: true,
    transport: "Fastify inject: actual API handlers/authentication/PostgreSQL; excludes browser/network transport latency",
    coldDefinition:
      "First bounded 20-job page for this new account; full catalogue refresh is timed separately. App modules are loaded and PostgreSQL/OS are not restarted.",
    statementDefinition:
      "postgres driver callbacks, including authentication/session and durable refresh statements; asynchronous pg-boss dispatch uses a separate driver and is not counted",
    coldFeed,
    backgroundRefresh: { ms: backgroundRefreshMs },
    warmFeed,
    filteredFeed,
    coldPlan,
    warmPlan,
    aiCalls,
    externalHttpAttempts: networkAttempts,
    productionPerformance: false,
  };
  const destination = resolve(process.argv[2] ?? "../output/candidate-first-next-api-performance-2026-10-25.json");
  await mkdir(dirname(destination), { recursive: true });
  await writeFile(destination, JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify(report, null, 2));
} finally {
  await app.close();
  await stopQueue();
  await sqlClient.end();
}
