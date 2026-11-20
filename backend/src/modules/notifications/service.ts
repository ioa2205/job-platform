/**
 * Notification delivery. `notify` stores the notification in the candidate's in-app inbox, then offers it to
 * every registered delivery channel. Adding push or email later means registering another channel; the code
 * that decides *what* to tell the candidate does not change.
 */
import { and, desc, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import { db } from "../../db/client.js";
import { notifications, users } from "../../db/schema.js";
import { logger } from "../../logger.js";
import { telegramChannel } from "./telegram-channel.js";
import { ESSENTIAL_KINDS, WORKSPACE_KINDS, type Notification } from "./types.js";

type UserRow = typeof users.$inferSelect;
export type NotificationRow = typeof notifications.$inferSelect;

export interface DeliveryChannel {
  /** Stored in notifications.delivered_via. */
  readonly name: string;
  /** Returns true when the notification reached the candidate through this channel. */
  deliver(user: UserRow, notification: Notification): Promise<boolean>;
}

const channels: DeliveryChannel[] = [telegramChannel];

export function registerDeliveryChannel(channel: DeliveryChannel): void {
  const i = channels.findIndex((c) => c.name === channel.name);
  if (i >= 0) channels[i] = channel;
  else channels.push(channel);
}

/** For tests. */
export function removeDeliveryChannel(name: string): void {
  const i = channels.findIndex((c) => c.name === name);
  if (i >= 0) channels.splice(i, 1);
}

/** Essential candidate kinds and every hiring-workspace or admin kind are delivered while the candidate side is paused. */
export function bypassesPause(notification: Pick<Notification, "kind">): boolean {
  return ESSENTIAL_KINDS.has(notification.kind) || WORKSPACE_KINDS.has(notification.kind);
}

export async function notify(userId: string, notification: Notification): Promise<{ id: string; deliveredVia: string[] } | null> {
  const user = await db.query.users.findFirst({ where: eq(users.id, userId) });
  // A suspended account hears nothing until an admin restores it.
  if (!user || user.status !== "active") return null;
  if (user.paused && !bypassesPause(notification)) return null;
  const { kind, ...data } = notification;
  const [row] = await db.insert(notifications).values({ userId, kind, data }).returning({ id: notifications.id });
  const deliveredVia: string[] = [];
  for (const channel of channels) {
    try {
      if (await channel.deliver(user, notification)) deliveredVia.push(channel.name);
    } catch (err) {
      // A blocked bot or a push service outage must not fail the action that caused the notification.
      logger.warn({ err: err instanceof Error ? err.message : err, channel: channel.name, kind, userId }, "Notification delivery failed");
    }
  }
  if (deliveredVia.length) await db.update(notifications).set({ deliveredVia }).where(eq(notifications.id, row!.id));
  return { id: row!.id, deliveredVia };
}

export type Audience = "candidate" | "employer";

/** The hiring workspace's kinds (`isEmployerKind`) or everything else. */
export function audienceFilter(audience: Audience) {
  const employer = sql`(starts_with(${notifications.kind}, 'employer_') and ${notifications.kind} not in ('employer_update', 'employer_offer', 'employer_invitation'))`;
  return audience === "employer" ? employer : sql`not ${employer}`;
}

export async function listNotifications(
  userId: string,
  opts: { limit: number; before?: Date; audience?: Audience },
): Promise<{ items: NotificationRow[]; unread: number }> {
  // No audience: every kind, as before M5 (clients that predate the two inboxes keep working).
  const audience = opts.audience ? audienceFilter(opts.audience) : undefined;
  const where = opts.before
    ? and(eq(notifications.userId, userId), audience, lt(notifications.createdAt, opts.before))
    : and(eq(notifications.userId, userId), audience);
  const [items, [unread]] = await Promise.all([
    db.select().from(notifications).where(where).orderBy(desc(notifications.createdAt)).limit(opts.limit),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(notifications)
      .where(and(eq(notifications.userId, userId), audience, isNull(notifications.readAt))),
  ]);
  return { items, unread: unread?.n ?? 0 };
}

export async function markRead(userId: string, ids: string[] | "all", audience?: Audience): Promise<number> {
  const where =
    ids === "all"
      ? and(eq(notifications.userId, userId), isNull(notifications.readAt), audience ? audienceFilter(audience) : undefined)
      : and(eq(notifications.userId, userId), isNull(notifications.readAt), inArray(notifications.id, ids));
  const rows = await db.update(notifications).set({ readAt: new Date() }).where(where).returning({ id: notifications.id });
  return rows.length;
}

/** Keeps the inbox small: read notifications older than 90 days are removed. */
export async function purgeOldNotifications(now = new Date()): Promise<void> {
  await db
    .delete(notifications)
    .where(and(lt(notifications.createdAt, new Date(now.getTime() - 90 * 86_400_000)), sql`${notifications.readAt} is not null`));
}
