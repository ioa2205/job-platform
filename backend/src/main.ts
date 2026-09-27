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

async function main() {
  if (config.AUTO_MIGRATE) {
    await runMigrations();
    await seed();
  }
  logger.info({ roles: [...roles], ai: aiStatus() }, "Starting");
  const stops: Array<() => Promise<unknown>> = [];

  if (roles.has("api")) {
    const { buildServer } = await import("./http/server.js");
    const app = await buildServer();
    await app.listen({ port: config.PORT, host: config.HOST });
    stops.push(() => app.close());
  }
  if (roles.has("worker")) {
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
