/**
 * Process entry point. PROCESS_ROLES chooses what this process runs:
 *   api    — HTTP API for the web app and Mini App
 *   worker — background jobs (collection, extraction, matching, notifications)
 *   bot    — Telegram bot (long polling)
 * Development runs all three in one process; production can run them separately.
 */
import { config, roles } from "./config.js";
import { runMigrations } from "./db/migrate.js";
import { seed } from "./db/seed.js";
import { sqlClient } from "./db/client.js";
import { logger } from "./logger.js";
import { aiStatus } from "./ai/index.js";
import { stopQueue } from "./jobs/queue.js";
import { createIdleWorkers } from "./jobs/idle.js";

async function main() {
  if (config.AUTO_MIGRATE) {
    await runMigrations();
    await seed();
  }
  logger.info({ roles: [...roles], ai: aiStatus() }, "Starting");
  const stops: Array<() => Promise<unknown>> = [];

  const idleWorkers =
    config.WORKER_IDLE_MINUTES > 0
      ? createIdleWorkers({
          idleMs: config.WORKER_IDLE_MINUTES * 60_000,
          start: async () => {
            const { startWorkers } = await import("./jobs/workers.js");
            return startWorkers({ catchUp: true });
          },
          onError: (err) => logger.error({ err }, "Activity-driven worker transition failed"),
          onIdle: stopQueue,
        })
      : null;

  if (roles.has("api")) {
    const { buildServer } = await import("./http/server.js");
    const app = await buildServer({
      onActivity: idleWorkers ? () => idleWorkers.touch() : undefined,
      onRequestComplete: idleWorkers ? () => idleWorkers.observe() : undefined,
    });
    await app.listen({ port: config.PORT, host: config.HOST });
    stops.push(() => app.close());
    // Codes asked for just before a deploy still go out (their emails are sent after the answer).
    const { emailsSettled } = await import("./modules/auth/email.js");
    stops.push(emailsSettled);
  }
  if (idleWorkers) {
    stops.push(() => idleWorkers.close());
    logger.info({ idleMinutes: config.WORKER_IDLE_MINUTES }, "Workers wait for signed-in activity; Serverless idle mode enabled");
  } else if (roles.has("worker")) {
    const { startWorkers } = await import("./jobs/workers.js");
    await startWorkers();
  }
  if (roles.has("bot")) {
    const { startBot } = await import("./bot/bot.js");
    const bot = await startBot();
    if (bot) stops.push(() => bot.stop());
  }
  stops.push(stopQueue, () => sqlClient.end({ timeout: 5 }));

  let stopping = false;
  const shutdown = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    logger.info({ signal }, "Shutting down");
    for (const stop of stops) await stop().catch((err) => logger.error({ err }, "Error during shutdown"));
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((err) => {
  logger.fatal({ err }, "Failed to start");
  process.exit(1);
});
