/** Run in a fresh Node process after measure-candidate-api; never reset or rematch its generated data. */
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import { config } from "../config.js";
import { sqlClient } from "../db/client.js";
import { buildServer } from "../http/server.js";
import { stopQueue } from "../jobs/queue.js";
import { assertCandidateTestDatabase } from "./candidate-test-data.js";

assertCandidateTestDatabase("benchmark");
config.CANDIDATE_ASSESSMENT_MODE = "enabled";
let externalHttpAttempts = 0;
globalThis.fetch = async () => {
  externalHttpAttempts++;
  throw new Error("External HTTP is disabled in this restart probe");
};
const app = await buildServer();
try {
  await app.ready();
  const signedIn = await app.inject({
    method: "POST",
    url: "/api/v1/auth/login",
    headers: { origin: "http://localhost:5173", "x-requested-with": "fetch" },
    payload: { email: "benchmark@example.com", password: "Morning-stack-measurement-2026!" },
  });
  assert.equal(signedIn.statusCode, 200, "Run the generated 1,000-job benchmark before this restart probe");
  const cookie = String(signedIn.headers["set-cookie"]).split(";")[0]!;
  let statements = 0;
  sqlClient.options.debug = () => {
    statements++;
  };
  const started = performance.now();
  const response = await app.inject({ method: "GET", url: "/api/v1/feed?tab=explore&limit=20", headers: { cookie } });
  const elapsed = performance.now() - started;
  sqlClient.options.debug = false;
  assert.equal(response.statusCode, 200);
  const feed = response.json();
  assert.equal(feed.refresh.state, "ready", "A completed catalogue must remain fresh in a new Node process");
  assert.equal(feed.total, 1000);
  assert.equal(feed.items.length, 20);
  assert.equal(externalHttpAttempts, 0);
  const report = {
    productionPerformance: false,
    definition: "First feed read in a fresh Node process, after generated benchmark completion; same running PostgreSQL and OS",
    transport: "Fastify inject with actual authentication and PostgreSQL; browser/network/startup/login time excluded",
    feed: {
      ms: +elapsed.toFixed(1),
      databaseStatements: statements,
      total: feed.total,
      returned: feed.items.length,
      refreshState: feed.refresh.state,
    },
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
