import { runMigrations } from "./migrate.js";
import { seed } from "./seed.js";
import { sqlClient } from "./client.js";
import { logger } from "../logger.js";

// One release entrypoint ensures both steps run when the Docker entrypoint receives a command.
try {
  await runMigrations();
  await seed();
  logger.info("Database migrations and source seed complete");
} catch (err) {
  logger.error(err, "Database release failed");
  process.exitCode = 1;
} finally {
  await sqlClient.end();
}
