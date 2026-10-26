import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { config } from "../../config.js";
import { db } from "../../db/client.js";
import { catalogueRefreshes, matches } from "../../db/schema.js";
import { enqueue } from "../../jobs/queue.js";
import { logger } from "../../logger.js";
import { ASSESSMENT_VERSION } from "./assessment.js";
import { DICTIONARY_VERSION } from "./signals.js";
import { matchUser } from "./service.js";

export const CatalogueRefreshOut = z.object({
  state: z.enum(["queued", "running", "ready", "failed"]),
  revision: z.string().nullable(),
  updatedAt: z.string().nullable(),
});
export type CatalogueRefresh = z.infer<typeof CatalogueRefreshOut>;
const dispatches = new Set<Promise<void>>();
const leaseUntil = () => new Date(Date.now() + 120_000);

/** Candidate inputs only: adding/rechecking one vacancy must not invalidate the whole catalogue. */
export async function matchingInputVersion(userId: string): Promise<string | null> {
  const policy = `${ASSESSMENT_VERSION}:${DICTIONARY_VERSION}:${config.CANDIDATE_ASSESSMENT_MODE}:${config.USD_UZS_RATE}:${new Date().toISOString().slice(0, 7)}`;
  const rows = await db.execute<{ version: string }>(sql`select md5(concat_ws('|', ${policy}::text,
    coalesce((select jsonb_agg(jsonb_build_array(f.id,f.kind,f.text,f.data,f.status) order by f.id)::text from facts f where f.user_id = u.id and f.status <> 'rejected' and f.kind not in ('contact','location')), '[]'),
    coalesce((select jsonb_build_array(p.target_roles,p.salary_min,p.salary_currency,p.salary_period,p.salary_gross,p.hard_rules,p.locations,p.work_formats,p.schedules,p.deal_breakers,p.blocked_companies)::text from preferences p where p.user_id = u.id), '[]'),
    coalesce((select jsonb_agg(jsonb_build_array(d.title,d.decision,d.skip_reason) order by d.decided_at desc,d.id)::text from
      (select v.title,m.decision,m.skip_reason,m.decided_at,m.id from matches m join vacancies v on v.id = m.vacancy_id
       where m.user_id = u.id and m.decision in ('apply','skip') order by m.decided_at desc,m.id limit 200) d), '[]')
  )) as version from users u where u.id = ${userId}::uuid`);
  return rows[0]?.version ?? null;
}

async function status(userId: string): Promise<CatalogueRefresh> {
  const [row, latest] = await Promise.all([
    db.query.catalogueRefreshes.findFirst({ where: eq(catalogueRefreshes.userId, userId) }),
    db
      .select({ at: sql<string>`updated_at::text` })
      .from(matches)
      .where(eq(matches.userId, userId))
      .orderBy(sql`updated_at desc`)
      .limit(1),
  ]);
  return {
    state: row?.errorCode === "dispatch_failed" ? "failed" : (row?.state ?? "ready"),
    revision: latest[0]?.at ?? null,
    updatedAt: row?.completedAt?.toISOString() ?? null,
  };
}

/** Claim dispatch cheaply, then persist the queue job outside the HTTP critical path. */
async function dispatch(userId: string) {
  const claimed = await db
    .update(catalogueRefreshes)
    .set({ enqueuedAt: new Date(), errorCode: null })
    .where(
      and(
        eq(catalogueRefreshes.userId, userId),
        sql`(${catalogueRefreshes.state} = 'queued' or (${catalogueRefreshes.state} = 'running' and ${catalogueRefreshes.leaseUntil} < now()))`,
        sql`(${catalogueRefreshes.enqueuedAt} is null or ${catalogueRefreshes.enqueuedAt} < now() - interval '30 seconds')`,
      ),
    )
    .returning({ version: catalogueRefreshes.requestedVersion });
  if (!claimed[0]) return;
  const version = claimed[0].version;
  const task = enqueue("match-user", { userId }, { singletonKey: userId, singletonSeconds: 20 })
    .then(() => undefined)
    .catch(async () => {
      await db
        .update(catalogueRefreshes)
        .set({ errorCode: "dispatch_failed" })
        .where(
          and(
            eq(catalogueRefreshes.userId, userId),
            eq(catalogueRefreshes.requestedVersion, version),
            eq(catalogueRefreshes.state, "queued"),
          ),
        );
      logger.warn({ code: "catalogue_dispatch_failed" }, "Catalogue dispatch will retry from durable state");
    })
    .catch(() => undefined);
  dispatches.add(task);
  void task.finally(() => dispatches.delete(task));
}

export async function flushCatalogueDispatches() {
  await Promise.all([...dispatches]);
}

export async function requestCatalogueRefresh(
  userId: string,
  options: { seedIfEmpty?: boolean; retry?: boolean; dispatch?: boolean } = {},
): Promise<CatalogueRefresh> {
  const version = await matchingInputVersion(userId);
  if (!version) return { state: "ready", revision: null, updatedAt: null };
  let row = await db.query.catalogueRefreshes.findFirst({ where: eq(catalogueRefreshes.userId, userId) });
  const current = row?.state === "ready" && row.completedVersion === version;
  if (!current) {
    await db
      .insert(catalogueRefreshes)
      .values({ userId, requestedVersion: version })
      .onConflictDoUpdate({
        target: catalogueRefreshes.userId,
        set: {
          requestedVersion: version,
          requestedAt: new Date(),
          enqueuedAt: null,
          errorCode: null,
          state: sql`case when ${catalogueRefreshes.leaseUntil} > now() then 'running' else 'queued' end`,
          leaseToken: sql`case when ${catalogueRefreshes.leaseUntil} > now() then ${catalogueRefreshes.leaseToken} else null end`,
          leaseUntil: sql`case when ${catalogueRefreshes.leaseUntil} > now() then ${catalogueRefreshes.leaseUntil} else null end`,
        },
        where: sql`${catalogueRefreshes.requestedVersion} is distinct from ${version} or ${catalogueRefreshes.state} = 'ready' or (${catalogueRefreshes.state} = 'running' and ${catalogueRefreshes.leaseUntil} < now()) or (${options.retry ?? false} and (${catalogueRefreshes.state} = 'failed' or ${catalogueRefreshes.errorCode} = 'dispatch_failed'))`,
      });
    row = await db.query.catalogueRefreshes.findFirst({ where: eq(catalogueRefreshes.userId, userId) });
  }
  if (options.seedIfEmpty && row?.state !== "ready") {
    const existing = await db.select({ id: matches.id }).from(matches).where(eq(matches.userId, userId)).limit(1);
    if (!existing.length) await matchUser(userId, undefined, { limit: 20, onlyMissing: true });
  }
  if (
    options.dispatch !== false &&
    row &&
    (row.state === "queued" || (row.state === "running" && row.leaseUntil && row.leaseUntil.getTime() < Date.now()))
  )
    await dispatch(userId);
  return status(userId);
}

/** Reads may seed one bounded page, but never await full-catalogue matching. */
export const ensureCatalogue = (userId: string) => requestCatalogueRefresh(userId, { seedIfEmpty: true });

/** Serialize background work with renewable per-account leases, including across replicas. */
export async function refreshCatalogue(userId: string): Promise<number> {
  let processed = 0;
  for (let attempt = 0; attempt < 2; attempt++) {
    await requestCatalogueRefresh(userId, { dispatch: false });
    const token = randomUUID();
    const [claimed] = await db
      .update(catalogueRefreshes)
      .set({ state: "running", leaseToken: token, leaseUntil: leaseUntil(), startedAt: new Date(), processed: 0, errorCode: null })
      .where(
        and(
          eq(catalogueRefreshes.userId, userId),
          sql`(${catalogueRefreshes.leaseUntil} is null or ${catalogueRefreshes.leaseUntil} < now())`,
          sql`(${catalogueRefreshes.state} <> 'ready' or ${catalogueRefreshes.completedVersion} is distinct from ${catalogueRefreshes.requestedVersion})`,
        ),
      )
      .returning();
    if (!claimed) return processed;
    const started = performance.now();
    try {
      const input = await matchingInputVersion(userId);
      processed += await matchUser(userId, undefined, {
        writeBatch: async (persist, count) => {
          // Fence each short write transaction with the lease row lock. A superseded worker
          // cannot overwrite a newer worker's results before noticing that it lost its lease.
          await db.transaction(async (tx) => {
            const touched = await tx
              .update(catalogueRefreshes)
              .set({ leaseUntil: leaseUntil(), processed: count })
              .where(and(eq(catalogueRefreshes.userId, userId), eq(catalogueRefreshes.leaseToken, token)))
              .returning({ id: catalogueRefreshes.userId });
            if (!touched.length) throw new Error("Catalogue refresh lease lost");
            await persist(tx);
          });
        },
      });
      const latest = await matchingInputVersion(userId);
      const complete = sql`${latest === input} and ${catalogueRefreshes.requestedVersion} = ${input}`;
      const [finished] = await db
        .update(catalogueRefreshes)
        .set({
          requestedVersion: sql`case when ${catalogueRefreshes.requestedVersion} = ${claimed.requestedVersion} then ${latest ?? claimed.requestedVersion} else ${catalogueRefreshes.requestedVersion} end`,
          completedVersion: sql`case when ${complete} then ${input} else ${catalogueRefreshes.completedVersion} end`,
          state: sql`case when ${complete} then 'ready' else 'queued' end`,
          completedAt: sql`case when ${complete} then now() else ${catalogueRefreshes.completedAt} end`,
          enqueuedAt: sql`case when ${complete} then ${catalogueRefreshes.enqueuedAt} else null end`,
          leaseToken: null,
          leaseUntil: null,
          errorCode: null,
        })
        .where(and(eq(catalogueRefreshes.userId, userId), eq(catalogueRefreshes.leaseToken, token)))
        .returning({ state: catalogueRefreshes.state });
      if (!finished) return processed;
      logger.info(
        { refreshId: token, processed, durationMs: Math.round(performance.now() - started), changedDuringRun: finished.state !== "ready" },
        "Catalogue refresh finished",
      );
      if (finished.state === "ready") return processed;
    } catch (error) {
      await db
        .update(catalogueRefreshes)
        .set({ state: "failed", leaseToken: null, leaseUntil: null, errorCode: "refresh_failed" })
        .where(and(eq(catalogueRefreshes.userId, userId), eq(catalogueRefreshes.leaseToken, token)));
      logger.warn(
        { refreshId: token, code: "catalogue_refresh_failed", durationMs: Math.round(performance.now() - started) },
        "Catalogue refresh failed; stored matches remain available",
      );
      throw error;
    }
  }
  await dispatch(userId);
  return processed;
}

/** Recover producer crashes, expired worker leases and temporary queue outages. */
export async function dispatchPendingCatalogues() {
  const pending = await db
    .select({ userId: catalogueRefreshes.userId })
    .from(catalogueRefreshes)
    .where(
      and(
        sql`${catalogueRefreshes.state} = 'queued' or (${catalogueRefreshes.state} = 'running' and ${catalogueRefreshes.leaseUntil} < now())`,
        sql`${catalogueRefreshes.enqueuedAt} is null or ${catalogueRefreshes.enqueuedAt} < now() - interval '30 seconds'`,
      ),
    )
    .orderBy(sql`${catalogueRefreshes.enqueuedAt} asc nulls first`, catalogueRefreshes.requestedAt)
    .limit(100);
  for (const row of pending) await dispatch(row.userId);
  return pending.length;
}
