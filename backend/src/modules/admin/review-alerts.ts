/**
 * Tells every admin that a review queue has new work (EMPLOYER_ADMIN_PLAN.md M2 step 6): companies waiting for
 * verification now, postings (M3) and reports (M4) later. At most one message per queue per hour, so a burst of
 * requests sends one message; the admin sees the whole queue when they open it.
 */
import { and, eq, gt, sql } from "drizzle-orm";
import { db } from "../../db/client.js";
import { events, users } from "../../db/schema.js";
import { logger } from "../../logger.js";
import { notify } from "../notifications/service.js";
import type { ReviewQueue } from "../notifications/types.js";

export const REVIEW_ALERT_INTERVAL_MS = 60 * 60 * 1000;
const ALERT_EVENT = "admin.review_alert";

/**
 * Records the alert as a `system` event under a per-queue advisory lock, so concurrent requests agree on who sends
 * it, then notifies the admins. Never throws: the request that caused it has already succeeded.
 */
export async function notifyAdminsOfReview(queue: ReviewQueue, now = new Date()): Promise<boolean> {
  try {
    const due = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`${ALERT_EVENT}:${queue}`}))`);
      const [recent] = await tx
        .select({ id: events.id })
        .from(events)
        .where(
          and(
            eq(events.type, ALERT_EVENT),
            sql`${events.data}->>'queue' = ${queue}`,
            gt(events.createdAt, new Date(now.getTime() - REVIEW_ALERT_INTERVAL_MS)),
          ),
        )
        .limit(1);
      if (recent) return false;
      await tx.insert(events).values({ userId: null, actor: "system", type: ALERT_EVENT, data: { queue } });
      return true;
    });
    if (!due) return false;
    const admins = await db.select({ id: users.id }).from(users).where(eq(users.role, "admin"));
    for (const admin of admins) await notify(admin.id, { kind: "admin_review_needed", queue });
    return true;
  } catch (err) {
    logger.warn({ err: err instanceof Error ? err.message : err, queue }, "Admin review alert failed");
    return false;
  }
}
