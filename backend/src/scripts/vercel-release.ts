/**
 * Runs once per production build on Vercel (see vercel.json): migrations, sources, job queues and the bot's webhook.
 * Preview builds skip it: they must never touch the production database or take over the bot.
 */
import { startBot } from "../bot/bot.js";
import { sqlClient } from "../db/client.js";
import { runMigrations } from "../db/migrate.js";
import { seed } from "../db/seed.js";
import { getQueue, stopQueue } from "../jobs/queue.js";
import { logger } from "../logger.js";

if (process.env.VERCEL_ENV !== "production") logger.info("Not a production build; release skipped");
else {
  try {
    await runMigrations();
    await seed();
    await getQueue();
    await startBot();
    logger.info("Release complete");
  } catch (err) {
    logger.error(err, "Release failed");
    process.exitCode = 1;
  }
}
await stopQueue();
await sqlClient.end();
