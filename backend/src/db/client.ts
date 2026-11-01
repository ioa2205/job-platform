import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { config } from "../config.js";
import * as schema from "./schema.js";
import { createDatabaseReadiness } from "./readiness.js";

export const sqlClient = postgres(config.DATABASE_URL, {
  max: 10,
  // Reconnect lazily on the next request, without permanent TCP keepalives preventing Railway sleep.
  idle_timeout: config.WORKER_IDLE_MINUTES > 0 ? 5 : undefined,
  // Silence "NOTICE" messages such as "extension already exists".
  onnotice: () => {},
});

export const db = drizzle(sqlClient, { schema });
// A private probe connection only executes SELECT 1; cancelling it cannot affect business writes.
export const ensureDatabaseReady = createDatabaseReadiness(async () => {
  // Migrations use this in both modes, so a rollback can also reconnect before running writes.
  const probe = postgres(config.DATABASE_URL, {
    max: 1,
    connect_timeout: 1,
    fetch_types: false,
    prepare: false,
    onnotice: () => {},
    connection: { application_name: "kasbim_readiness" },
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      probe`select 1`,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Object.assign(new Error("Database readiness timed out"), { code: "CONNECT_TIMEOUT" })), 1000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
    await probe.end({ timeout: 0 });
  }
});
export type Db = typeof db;
export { schema };
