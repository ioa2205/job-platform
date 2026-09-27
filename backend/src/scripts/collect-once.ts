/**
 * Collects every enabled source once and processes the new listings inline (no worker needed).
 * Useful for local testing: `pnpm collect:once`.
 */
import { eq } from "drizzle-orm";
import { db, sqlClient } from "../db/client.js";
import { listings, sources } from "../db/schema.js";
import { seed } from "../db/seed.js";
import { stopQueue } from "../jobs/queue.js";
import { matchVacancy } from "../modules/matching/service.js";
import { collectSource } from "../modules/sources/collector.js";
import { processListing } from "../modules/vacancies/pipeline.js";

await seed();
const all = await db.select().from(sources).where(eq(sources.enabled, true));
for (const s of all) {
  if (s.kind === "manual") continue;
  try {
    console.log(`${s.handle}: +${await collectSource(s.id)} listings`);
  } catch (err) {
    console.log(`${s.handle}: failed — ${(err as Error).message}`);
  }
}
const pending = await db.select({ id: listings.id }).from(listings).where(eq(listings.status, "new"));
let created = 0;
for (const l of pending) {
  const r = await processListing(l.id).catch((err) => (console.log(`listing ${l.id}: ${(err as Error).message}`), null));
  for (const v of r?.newVacancyIds ?? []) {
    created++;
    await matchVacancy(v);
  }
}
console.log(`Processed ${pending.length} listings, ${created} new vacancies`);
await stopQueue();
await sqlClient.end();
