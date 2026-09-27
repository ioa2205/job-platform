/**
 * Seeds job sources. Idempotent: safe to run many times (`pnpm db:seed`).
 * Telegram channels below were checked on 27 Sep 2026: public, active in the last month, posting vacancies.
 * Add more from the admin screen; PLAN.md M0 targets 50+.
 */
import { fileURLToPath } from "node:url";
import path from "node:path";
import { db, sqlClient } from "./client.js";
import { sources } from "./schema.js";
import { logger } from "../logger.js";

export const SEED_CHANNELS: Array<{ handle: string; tags: string[] }> = [
  { handle: "UstozShogird", tags: ["it", "uz"] },
  { handle: "ishbor", tags: ["general", "uz", "regions"] },
  { handle: "toshkent_ish", tags: ["general", "tashkent", "uz"] },
  { handle: "click_jobs", tags: ["it", "tashkent"] },
  { handle: "it_jobs_uz", tags: ["it", "ru"] },
  { handle: "headhunter_uz", tags: ["general", "ru"] },
  { handle: "vakansiya_uz", tags: ["general", "uz"] },
];

export async function seed() {
  for (const c of SEED_CHANNELS) {
    await db.insert(sources).values({ kind: "telegram_channel", handle: c.handle, tags: c.tags }).onConflictDoNothing();
  }
  // HeadHunter is collected only when HH credentials are configured (see hh-auth.ts).
  await db
    .insert(sources)
    .values({ kind: "hh", handle: "hh.uz", title: "HeadHunter Uzbekistan", tags: ["general"] })
    .onConflictDoNothing();
  await db.insert(sources).values({ kind: "manual", handle: "manual", title: "Added by candidates" }).onConflictDoNothing();
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  seed()
    .then(() => logger.info("Seed complete"))
    .catch((err) => {
      logger.error(err, "Seed failed");
      process.exitCode = 1;
    })
    .finally(() => sqlClient.end());
}
