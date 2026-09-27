import { db } from "../../db/client.js";
import { events } from "../../db/schema.js";
import { logger } from "../../logger.js";

type EventInput = {
  userId: string | null;
  actor: "candidate" | "assistant" | "system" | "admin";
  type: string;
  entityType?: string;
  entityId?: string;
  data?: Record<string, unknown>;
};

/** Appends to the history. Never throws: history must not break the action it records. */
export async function recordEvent(e: EventInput): Promise<void> {
  try {
    await db.insert(events).values({
      userId: e.userId,
      actor: e.actor,
      type: e.type,
      entityType: e.entityType ?? null,
      entityId: e.entityId ?? null,
      data: e.data ?? {},
    });
  } catch (err) {
    logger.error({ err, type: e.type }, "Failed to record event");
  }
}
