import { sql } from "drizzle-orm";
import { db } from "../../db/client.js";
import { config } from "../../config.js";
import { matchUser } from "./service.js";
const state = new Map<string, string>();
const runs = new Map<string, Promise<void>>();
/** Reuse assessments across read requests; edits and new collection invalidate the input signature. */
export async function ensureCatalogue(userId: string) {
  const running = runs.get(userId);
  if (running) return running;
  const task = (async () => {
    const result = await db.execute<{ signature: string }>(sql`select concat(
      (select concat(count(*), max(updated_at)) from facts where user_id = ${userId}::uuid),
      (select updated_at from preferences where user_id = ${userId}::uuid),
      (select concat(count(*), max(last_seen_at)) from vacancies where status = 'active'),
      (select concat(count(*), max(decided_at)) from matches where user_id = ${userId}::uuid and decision <> 'none')
    ) as signature`);
    const signature = `${config.CANDIDATE_ASSESSMENT_MODE}:${result[0]?.signature}`;
    if (state.get(userId) !== signature) {
      await matchUser(userId);
      state.set(userId, signature);
      if (state.size > 10000) state.delete(state.keys().next().value!);
    }
  })();
  runs.set(userId, task);
  try {
    await task;
  } finally {
    runs.delete(userId);
  }
}
