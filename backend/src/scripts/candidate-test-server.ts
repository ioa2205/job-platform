/** Local browser harness with the real API, PostgreSQL and preparation/refresh queue consumers. */
import { config } from "../config.js";
import { sqlClient } from "../db/client.js";
import { buildServer } from "../http/server.js";
import { getQueue, stopQueue } from "../jobs/queue.js";
import { prepareApplication } from "../modules/applications/service.js";
import { prepareCurrentCv } from "../modules/applications/current-cv.js";
import { refreshCatalogue } from "../modules/matching/catalogue.js";
import { prepareCandidateTestDatabase } from "./candidate-test-data.js";

config.CANDIDATE_ASSESSMENT_MODE = "enabled";
await prepareCandidateTestDatabase("e2e", 26);
if (config.GOOGLE_CLIENT_ID || config.TELEGRAM_BOT_TOKEN || config.HH_APP_TOKEN || config.PROCESS_ROLES !== "api")
  throw new Error("Browser harness requires API-only roles and no live connector credentials");
globalThis.fetch = async () => {
  throw new Error("External HTTP is disabled in the candidate browser harness");
};
const app = await buildServer();
const queue = await getQueue();
// Consume preparation and refresh jobs, with the existing no-AI template fallback. No sending,
// collection, notification, Autopilot or scheduler consumers are registered in this harness.
await queue.work<{ applicationId: string }>("prepare-application", { localConcurrency: 1, batchSize: 1 }, async (jobs) => {
  for (const job of jobs) await prepareApplication(job.data.applicationId);
});
await queue.work<{ userId: string }>("match-user", { localConcurrency: 1, batchSize: 1 }, async (jobs) => {
  for (const job of jobs) await refreshCatalogue(job.data.userId);
});
await queue.work<{ applicationId: string; requestId: string }>(
  "prepare-current-cv",
  { localConcurrency: 1, batchSize: 1 },
  async (jobs) => {
    for (const job of jobs) await prepareCurrentCv(job.data.applicationId, job.data.requestId);
  },
);
await app.listen({ port: config.PORT, host: "127.0.0.1" });
console.log(`Candidate test API ready at http://127.0.0.1:${config.PORT}; local generated database, AI and sending disabled`);
const stop = async () => {
  await app.close();
  await stopQueue();
  await sqlClient.end();
  process.exit(0);
};
process.on("SIGINT", () => {
  void stop();
});
process.on("SIGTERM", () => {
  void stop();
});
