/**
 * The backend as one Vercel function (api/index.mjs at the repository root loads the built file).
 *
 * An instance is frozen when no request or `waitUntil` work is left, so everything that main.ts leaves running happens
 * here after the answer, inside `waitUntil`: emails, bot replies, due jobs (jobs/burst.ts), then closing connections.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import { createHash, timingSafeEqual } from "node:crypto";
import { finished } from "node:stream/promises";
import { waitUntil } from "@vercel/functions";
import { updatesSettled } from "./bot/bot.js";
import { config } from "./config.js";
import { SERVERLESS_IDLE_SECONDS } from "./db/client.js";
import { buildServer } from "./http/server.js";
import { queueDueWork, runBurst, stopQueue } from "./jobs/burst.js";
import { watchEnqueue } from "./jobs/queue.js";
import { logger } from "./logger.js";
import { emailsSettled } from "./modules/auth/email.js";
import { flushCatalogueDispatches } from "./modules/matching/catalogue.js";

/** New jobs are taken for this long after a request started; vercel.json allows the function 300 seconds. */
const TAKE_JOBS_MS = 200_000;
const DUE_WORK_EVERY_MS = 60_000;

let jobsQueued = false;
let dueWork: "visitor" | "cron" | null = null;
let lastDueWork = 0;
let burst: Promise<void> | null = null;

watchEnqueue(() => (jobsQueued = true));

const ready = (async () => {
  const app = await buildServer({
    onActivity: () => {
      if (Date.now() - lastDueWork >= DUE_WORK_EVERY_MS) dueWork = "visitor";
    },
  });
  await app.ready();
  return app;
})();

async function work(until: number) {
  try {
    const trigger = dueWork;
    if (trigger) {
      dueWork = null;
      lastDueWork = Date.now();
      await queueDueWork({ collect: trigger === "visitor" });
    }
    const ran = await runBurst(until, () => (jobsQueued = false));
    logger.info({ ran, trigger }, "Job burst finished");
  } finally {
    await stopQueue();
  }
}

/** Everything that must finish before the instance may freeze. One burst at a time; requests share it. */
async function settle(startedAt: number) {
  const until = startedAt + TAKE_JOBS_MS;
  do {
    await Promise.all([emailsSettled(), updatesSettled(), flushCatalogueDispatches()]);
    while ((burst || jobsQueued || dueWork) && Date.now() < until) {
      burst ??= work(until).finally(() => (burst = null));
      await burst;
    }
    // Idle database connections close themselves within this pause.
    await new Promise((done) => setTimeout(done, SERVERLESS_IDLE_SECONDS * 1000 + 500));
  } while ((burst || jobsQueued || dueWork) && Date.now() < until);
}

function cronAllowed(header: string | undefined): boolean {
  if (!config.CRON_SECRET) return false;
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(header ?? ""), digest(`Bearer ${config.CRON_SECRET}`));
}

/** vercel.json sends link-preview crawlers here with the page's own address; the API answers them with its tags. */
export function apiPath(url: string): string {
  return url.replace(/^\/(v\/[0-9A-Fa-f-]{36}|c\/[a-z0-9-]{1,60})\/?(?=\?|$)/, "/api/v1/public/share/$1");
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const startedAt = Date.now();
  waitUntil(
    finished(res)
      .catch(() => undefined)
      .then(() => settle(startedAt))
      .catch((err) => logger.error({ err }, "Work after the response failed")),
  );
  if (req.url?.startsWith("/api/cron")) {
    const allowed = cronAllowed(req.headers.authorization);
    if (allowed) dueWork ??= "cron";
    res.statusCode = allowed ? 202 : 401;
    res.end();
    return;
  }
  req.url = apiPath(req.url ?? "/");
  const app = await ready;
  app.server.emit("request", req, res);
  await finished(res).catch(() => undefined);
}
