/** Upgrade generated pre-plan records through the actual migrations in a disposable local database. */
import { readFile, writeFile, mkdir, copyFile } from "node:fs/promises";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";

const base = new URL(process.env.DATABASE_URL ?? "postgres://jobassistant:jobassistant@localhost:5433/jobassistant_candidate_migrations");
if (
  process.env.NODE_ENV !== "test" ||
  process.env.AI_PROVIDER !== "none" ||
  !["localhost", "127.0.0.1"].includes(base.hostname) ||
  base.pathname !== "/jobassistant_candidate_migrations"
)
  throw new Error("Migration audit requires the reserved local candidate migrations URL, NODE_ENV=test and AI_PROVIDER=none");
const auditName = `jobassistant_candidate_migrations_${Date.now()}`;
assert.match(auditName, /^jobassistant_candidate_migrations_\d+$/);
const adminUrl = new URL(base);
adminUrl.pathname = "/jobassistant";
const admin = postgres(adminUrl.toString(), { max: 1, onnotice: () => {} });
const auditUrl = new URL(base);
auditUrl.pathname = `/${auditName}`;
const client = postgres(auditUrl.toString(), { max: 1, onnotice: () => {} });
let created = false;
let report: Record<string, unknown> | undefined;
try {
  await admin.unsafe(`create database "${auditName}"`);
  created = true;
  const source = fileURLToPath(new URL("../db/migrations", import.meta.url));
  const baseline = resolve("../tmp/candidate-first-next/migration-baseline");
  await mkdir(join(baseline, "meta"), { recursive: true });
  const journal = JSON.parse(await readFile(join(source, "meta/_journal.json"), "utf8"));
  journal.entries = journal.entries.filter((entry: { idx: number }) => entry.idx <= 15);
  await writeFile(join(baseline, "meta/_journal.json"), JSON.stringify(journal));
  for (const entry of journal.entries) await copyFile(join(source, `${entry.tag}.sql`), join(baseline, `${entry.tag}.sql`));
  const orm = drizzle(client);
  await migrate(orm, { migrationsFolder: baseline });
  const before = await client`select count(*)::int as n from drizzle.__drizzle_migrations`;
  assert.equal(before[0]!.n, 16);
  const owners = await client`insert into users(email) values ('generated-a@example.com'), ('generated-b@example.com') returning id`;
  const a = owners[0]!.id as string,
    b = owners[1]!.id as string;
  await client`insert into preferences(user_id, target_roles, instant_alerts) values (${a}, array['Accountant'], false)`;
  const sourceRows =
    await client`insert into sources(kind, handle) values ('manual', 'generated-manual'), ('telegram_channel', 'generated-public') returning id, kind`;
  const manual = sourceRows.find((row) => row.kind === "manual")!.id as string;
  const publicSource = sourceRows.find((row) => row.kind !== "manual")!.id as string;
  const fixture = async (label: string, privateOwners: Array<string | null>, publicLink = false) => {
    const [job] = await client`insert into vacancies(title, fingerprint, search_text) values (${label}, ${label}, ${label}) returning id`;
    for (const [index, owner] of privateOwners.entries()) {
      const [listing] =
        await client`insert into listings(source_id, external_id, added_by_user_id, raw_text, collected_at) values (${manual}, ${`${label}-${index}`}, ${owner}, 'generated private text', ${new Date(1700000000000 + index * 1000).toISOString()}) returning id`;
      await client`insert into vacancy_listings(vacancy_id, listing_id) values (${job!.id}, ${listing!.id})`;
    }
    if (publicLink) {
      const [listing] =
        await client`insert into listings(source_id, external_id, raw_text) values (${publicSource}, ${label}, 'generated public text') returning id`;
      await client`insert into vacancy_listings(vacancy_id, listing_id) values (${job!.id}, ${listing!.id})`;
    }
    return job!.id as string;
  };
  const single = await fixture("manual-only", [a]);
  const mixed = await fixture("public-plus-manual", [a], true);
  const several = await fixture("ambiguous-owners", [a, b]);
  const unknown = await fixture("unattributed-manual", [null]);
  await client`insert into matches(user_id, vacancy_id, score, level, decision) values (${a}, ${single}, 5, 'low', 'save')`;
  await migrate(orm, { migrationsFolder: source });
  const after = await client`select count(*)::int as n from drizzle.__drizzle_migrations`;
  assert.equal(after[0]!.n, 20);
  const rows = await client`select id, owner_user_id from vacancies`;
  assert.equal(rows.find((row) => row.id === single)!.owner_user_id, a);
  assert.equal(rows.find((row) => row.id === mixed)!.owner_user_id, null);
  assert.equal(rows.find((row) => row.id === several)!.owner_user_id, a);
  assert.equal(rows.find((row) => row.id === unknown)!.owner_user_id, null);
  assert.equal((await client`select decision from matches where vacancy_id = ${single}`)[0]!.decision, "save");
  assert.equal((await client`select instant_alerts from preferences where user_id = ${a}`)[0]!.instant_alerts, false);
  assert.equal((await client`select discovery_ready from users where id = ${a}`)[0]!.discovery_ready, false);
  assert.equal((await client`select count(*)::int as n from pg_indexes where indexname = 'vacancies_discovery_trgm_idx'`)[0]!.n, 1);
  assert.equal((await client`select count(*)::int as n from pg_indexes where indexname = 'matches_user_updated_idx'`)[0]!.n, 1);
  const [refresh] =
    await client`insert into catalogue_refreshes(user_id, requested_version) values (${a}, 'generated-version') returning *`;
  assert.equal(refresh!.state, "queued");
  assert.equal(refresh!.completed_version, null);
  assert.equal(refresh!.lease_token, null);
  await migrate(orm, { migrationsFolder: source });
  assert.equal((await client`select count(*)::int as n from drizzle.__drizzle_migrations`)[0]!.n, 20);
  assert.equal(
    (await client`select requested_version from catalogue_refreshes where user_id = ${a}`)[0]!.requested_version,
    "generated-version",
  );
  report = {
    fixture: "generated pre-0016 records",
    baselineMigrations: 16,
    finalMigrations: 20,
    appliedPlanMigrations: ["0016", "0017", "0018", "0019"],
    manualOnlyOwnerBackfilled: true,
    savedDecisionPreserved: true,
    preferencesPreserved: true,
    existingUserDiscoveryDefaultPreserved: true,
    discoveryIndexCreated: true,
    matchRevisionIndexCreated: true,
    durableRefreshDefaultsVerified: true,
    repeatMigrationPreservesRefresh: true,
    ambiguousAndMixedSources:
      "Migration preserves source links; separate real DB visibility regressions verify mixed records remain private and ambiguous ownership is hidden",
    productionDataAudited: false,
  };
} finally {
  await client.end();
  if (created) await admin.unsafe(`drop database "${auditName}"`);
  await admin.end();
}
const destination = resolve(process.argv[2] ?? "../output/candidate-first-next-migrations-2026-10-25.json");
await mkdir(dirname(destination), { recursive: true });
await writeFile(destination, JSON.stringify({ ...report, temporaryDatabaseRemoved: true }, null, 2) + "\n");
console.log(JSON.stringify({ ...report, temporaryDatabaseRemoved: true }, null, 2));
