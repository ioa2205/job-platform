/** Generated local-only fixtures shared by the real API benchmark and browser harness. */
import postgres from "postgres";
import { sql } from "drizzle-orm";
import { config } from "../config.js";
import { db } from "../db/client.js";
import { runMigrations } from "../db/migrate.js";
import { vacancies } from "../db/schema.js";

export function assertCandidateTestDatabase(expected: "benchmark" | "e2e") {
  const url = new URL(config.DATABASE_URL);
  const name = `jobassistant_candidate_${expected}`;
  if (
    config.NODE_ENV !== "test" ||
    config.AI_PROVIDER !== "none" ||
    !["localhost", "127.0.0.1"].includes(url.hostname) ||
    url.pathname !== `/${name}`
  )
    throw new Error(`Requires NODE_ENV=test, AI_PROVIDER=none and the local ${name} database`);
  return { url, name };
}

export async function prepareCandidateTestDatabase(expected: "benchmark" | "e2e", count: number) {
  const { url, name } = assertCandidateTestDatabase(expected);
  const adminUrl = new URL(url);
  adminUrl.pathname = "/jobassistant";
  const admin = postgres(adminUrl.toString(), { max: 1, onnotice: () => {} });
  try {
    if (!(await admin`select 1 from pg_database where datname = ${name}`).length) await admin.unsafe(`create database "${name}"`);
  } finally {
    await admin.end();
  }
  await runMigrations();
  // These two names are dedicated generated-data databases, never the dev or production database.
  await db.execute(sql`truncate users, sources, vacancies, auth_failures, channel_health restart identity cascade`);
  const firstSeenAt = new Date("2026-10-01T00:00:00Z");
  for (let offset = 0; offset < count; offset += 100) {
    await db.insert(vacancies).values(
      Array.from({ length: Math.min(100, count - offset) }, (_, index) => {
        const n = offset + index;
        return {
          id: `10000000-0000-4000-8000-${(n + 1).toString(16).padStart(12, "0")}`,
          title: "Frontend developer",
          company: `Generated Company ${n + 1}`,
          description: "Build accessible web interfaces with JavaScript and React.",
          responsibilities: ["Build user interfaces"],
          skills: ["JavaScript", "React"],
          city: "Tashkent",
          workFormat: "office" as const,
          salaryMin: n % 3 === 0 ? null : 5000000,
          salaryMax: n % 3 === 0 ? null : 9000000,
          salaryCurrency: n % 3 === 0 ? null : ("UZS" as const),
          salaryPeriod: n % 3 === 0 ? null : ("month" as const),
          salaryGross: n % 3 === 0 ? null : false,
          applyMethods: [{ type: "telegram" as const, value: "candidate_fixture" }],
          fingerprint: `candidate-generated-${n}`,
          searchText: `frontend developer generated company ${n + 1}`,
          firstSeenAt,
          lastSeenAt: firstSeenAt,
        };
      }),
    );
  }
}
