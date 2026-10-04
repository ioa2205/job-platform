/**
 * Collects new posts from each enabled source into `listings` and queues them for extraction.
 */
import { and, eq, sql } from "drizzle-orm";
import { config } from "../../config.js";
import { db } from "../../db/client.js";
import { listings, sources } from "../../db/schema.js";
import { enqueue } from "../../jobs/queue.js";
import { logger } from "../../logger.js";
import { fetchHhVacancies, UZBEKISTAN } from "./hh.js";
import { hhConfigured } from "./hh-auth.js";
import { fetchChannelPosts } from "./telegram.js";

type NewListing = { externalId: string; url: string | null; rawText: string; imageUrls: string[]; postedAt: Date | null };

async function saveListings(sourceId: string, items: NewListing[]): Promise<number> {
  let added = 0;
  for (const item of items) {
    const [row] = await db
      .insert(listings)
      .values({ sourceId, ...item, rawText: item.rawText.slice(0, 20000) })
      .onConflictDoNothing()
      .returning({ id: listings.id });
    if (row) {
      added++;
      await enqueue("process-listing", { listingId: row.id }, { singletonKey: row.id });
    }
  }
  return added;
}

export async function collectSource(sourceId: string): Promise<number> {
  const source = await db.query.sources.findFirst({ where: eq(sources.id, sourceId) });
  if (!source || !source.enabled || source.kind === "manual") return 0;
  const now = new Date();
  try {
    let added = 0;
    let cursor = source.cursor;
    let title = source.title;
    if (source.kind === "telegram_channel") {
      const page = await fetchChannelPosts(source.handle, source.cursor ? Number(source.cursor) : null);
      title ??= page.title;
      added = await saveListings(
        source.id,
        page.posts.map((p) => ({ externalId: String(p.id), url: p.url, rawText: p.text, imageUrls: p.imageUrls, postedAt: p.postedAt })),
      );
      const maxId = Math.max(Number(source.cursor ?? 0), ...page.posts.map((p) => p.id));
      if (maxId > 0) cursor = String(maxId);
    } else if (source.kind === "hh") {
      // Overlap by 30 minutes: HH can index a vacancy a little after its publication time. Duplicates are ignored.
      const since = source.cursor ? new Date(new Date(source.cursor).getTime() - 30 * 60_000) : new Date(now.getTime() - 86_400_000);
      const items = await fetchHhVacancies(since, 10, {
        host: source.settings.hhHost ?? UZBEKISTAN.host,
        area: source.settings.hhArea ?? UZBEKISTAN.area,
      });
      added = await saveListings(
        source.id,
        items.map((i) => ({ externalId: i.id, url: i.url, rawText: i.text, imageUrls: [], postedAt: i.postedAt })),
      );
      cursor = now.toISOString();
    }
    await db
      .update(sources)
      .set({
        cursor,
        title,
        lastCheckedAt: now,
        lastSuccessAt: now,
        lastError: null,
        consecutiveFailures: 0,
        itemsCollected: sql`${sources.itemsCollected} + ${added}`,
      })
      .where(eq(sources.id, source.id));
    if (added) logger.info({ source: source.handle, added }, "Collected new listings");
    return added;
  } catch (err) {
    await db
      .update(sources)
      .set({
        lastCheckedAt: now,
        lastError: (err instanceof Error ? err.message : String(err)).slice(0, 500),
        consecutiveFailures: sql`${sources.consecutiveFailures} + 1`,
      })
      .where(eq(sources.id, source.id));
    throw err;
  }
}

/**
 * Queues collection for sources that are due. Failing sources back off: after each consecutive failure
 * the wait doubles, up to 6 hours, so a broken channel does not hammer anyone.
 */
export async function collectDueSources(now = new Date()): Promise<number> {
  const nowIso = now.toISOString();
  // Recover delayed budgets, contested cache claims and jobs interrupted between collection and enqueue.
  const pending = await db
    .select({ id: listings.id })
    .from(listings)
    .where(
      sql`
    (${listings.status}='deferred' and ${listings.retryAfter} <= ${nowIso}::timestamptz) or
    (${listings.status}='new' and ${listings.collectedAt}<${nowIso}::timestamptz-interval '2 minutes' and
      (${listings.processingStartedAt} is null or ${listings.processingStartedAt}<${nowIso}::timestamptz-interval '10 minutes'))`,
    )
    .limit(100);
  for (const row of pending) await enqueue("process-listing", { listingId: row.id }, { singletonKey: row.id, singletonSeconds: 60 });
  const all = await db
    .select()
    .from(sources)
    .where(and(eq(sources.enabled, true)));
  let queued = 0;
  for (const s of all) {
    if (s.kind === "manual" || (s.kind === "hh" && !hhConfigured())) continue;
    // HH is one API for the whole country; every 15 minutes keeps it fresh without pressing on its limits.
    const baseMinutes = s.kind === "hh" ? Math.max(15, config.COLLECT_INTERVAL_MINUTES) : config.COLLECT_INTERVAL_MINUTES;
    const intervalMs = baseMinutes * 60_000 * Math.min(72, 2 ** Math.min(s.consecutiveFailures, 7));
    if (s.lastCheckedAt && now.getTime() - s.lastCheckedAt.getTime() < intervalMs) continue;
    await enqueue("collect-source", { sourceId: s.id }, { singletonKey: s.id, singletonSeconds: 60 });
    queued++;
  }
  return queued;
}
