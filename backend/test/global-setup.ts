import { execSync } from "node:child_process";

/** Applies migrations to the test database once before all tests. */
export default function setup() {
  execSync("npx tsx src/db/migrate.ts", {
    stdio: "inherit",
    env: { ...process.env, NODE_ENV: "test", DATABASE_URL: "postgres://jobassistant:jobassistant@localhost:5433/jobassistant_test" },
  });
}
