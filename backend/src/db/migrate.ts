import { migrate } from "drizzle-orm/postgres-js/migrator";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { db, sqlClient, ensureDatabaseReady } from "./client.js";
import { logger } from "../logger.js";

const migrationsFolder = path.join(path.dirname(fileURLToPath(import.meta.url)), "migrations");

export async function runMigrations() {
  await ensureDatabaseReady();
  await migrate(db, { migrationsFolder });
}

// Run directly: `pnpm db:migrate`
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  runMigrations()
    .then(() => logger.info("Migrations applied"))
    .catch((err) => {
      logger.error(err, "Migration failed");
      process.exitCode = 1;
    })
    .finally(() => sqlClient.end());
}
