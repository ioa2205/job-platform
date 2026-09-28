/**
 * Channel health. After repeated failures a channel drops back to Prepare for everyone for an hour; the
 * candidates it affects are told. A success, the cool-down ending, or an admin reset brings it back.
 */
import { and, eq, gt, sql } from "drizzle-orm";
import { db } from "../../db/client.js";
import { channelHealth, type ApplicationChannel } from "../../db/schema.js";
import { logger } from "../../logger.js";

export const FAILURE_THRESHOLD = 5;
export const DEGRADED_MINUTES = 60;

export async function isDegraded(channel: ApplicationChannel, now = new Date()): Promise<boolean> {
  const row = await db.query.channelHealth.findFirst({
    where: and(eq(channelHealth.channel, channel), gt(channelHealth.degradedUntil, now)),
  });
  return !!row;
}

/** Returns true when this failure switched the channel to degraded. */
export async function recordChannelFailure(channel: ApplicationChannel, error: string, now = new Date()): Promise<boolean> {
  const [row] = await db
    .insert(channelHealth)
    .values({ channel, consecutiveFailures: 1, lastError: error.slice(0, 500), lastFailureAt: now })
    .onConflictDoUpdate({
      target: channelHealth.channel,
      set: {
        consecutiveFailures: sql`${channelHealth.consecutiveFailures} + 1`,
        lastError: error.slice(0, 500),
        lastFailureAt: now,
        updatedAt: now,
      },
    })
    .returning();
  const alreadyDegraded = !!row!.degradedUntil && row!.degradedUntil > now;
  if (row!.consecutiveFailures < FAILURE_THRESHOLD || alreadyDegraded) return false;
  await db
    .update(channelHealth)
    .set({ degradedUntil: new Date(now.getTime() + DEGRADED_MINUTES * 60_000), updatedAt: now })
    .where(eq(channelHealth.channel, channel));
  logger.warn({ channel, error }, "Channel dropped back to Prepare after repeated failures");
  return true;
}

export async function recordChannelSuccess(channel: ApplicationChannel, now = new Date()): Promise<void> {
  await db
    .insert(channelHealth)
    .values({ channel, consecutiveFailures: 0, lastSuccessAt: now })
    .onConflictDoUpdate({
      target: channelHealth.channel,
      set: { consecutiveFailures: 0, degradedUntil: null, lastSuccessAt: now, updatedAt: now },
    });
}

export async function resetChannel(channel: ApplicationChannel): Promise<void> {
  await db
    .update(channelHealth)
    .set({ consecutiveFailures: 0, degradedUntil: null, updatedAt: new Date() })
    .where(eq(channelHealth.channel, channel));
}

export async function listChannelHealth() {
  return db.select().from(channelHealth);
}
