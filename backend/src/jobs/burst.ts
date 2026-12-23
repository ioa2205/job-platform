/**
 * Job processing for hosts without a long-running worker (Vercel functions). A burst takes whatever is due from the
 * same pg-boss queues, runs it until nothing is left or time is up, and closes the queue. pg-boss's own polling and
 * cron need a process that stays awake, so `queueDueWork` replaces the schedules in workers.ts.
 *
 * A job cut off by the function's time limit stays "active" until its expireInSeconds, then pg-boss retries it.
 */
import { sql } from "drizzle-orm";
import { config } from "../config.js";
import { db } from "../db/client.js";
import { logger } from "../logger.js";
import { localHour } from "../modules/notifications/alerts.js";
import { enqueue, getQueue, stopQueue, QUEUES, type JobName, type JobPayloads } from "./queue.js";
import { CONCURRENCY, handlers } from "./workers.js";

const MAX_ACTIVE = 8;
const HOUR = 3600;
const DAY = 86_400;

/**
 * Queues the scheduled jobs that may be due. Each runs at most once per slot, whichever instance asks first, and the
 * jobs themselves only act on stored times. `collect` starts paid collection, so only signed-in activity asks for it.
 */
export async function queueDueWork(options: { collect: boolean; now?: Date }) {
  const now = options.now ?? new Date();
  const hour = localHour(config.TIMEZONE, now);
  const monday = new Intl.DateTimeFormat("en-US", { timeZone: config.TIMEZONE, weekday: "short" }).format(now) === "Mon";
  const due: Array<[JobName, number, boolean?]> = [
    ["collect-due-sources", 60, options.collect],
    ["refresh-catalogues", 60],
    ["interview-reminders", 600],
    ["employer-briefs", 600],
    ["send-digests", HOUR],
    ["employer-maintenance", HOUR],
    ["retry-reviews", HOUR],
    ["employer-weekly-reports", HOUR],
    ["company-signals", DAY],
    ["expire-vacancies", DAY],
    // Same hours as the schedules in workers.ts. In Asia/Tashkent a local daytime never crosses a UTC-day slot.
    ["follow-ups", DAY, hour >= 11],
    ["weekly-reports", DAY, monday && hour >= 10],
  ];
  for (const [name, seconds, when] of due)
    if (when !== false) await enqueue(name, {}, { singletonKey: "burst", singletonSeconds: seconds });
  // Jobs cut off by an earlier function limit go back to their queue here.
  await (await getQueue()).supervise();
}

type Waiting = { name: string; ready: number; next: string | null };

async function waiting(): Promise<Waiting[]> {
  return db.execute<Waiting>(sql`select name, (count(*) filter (where start_after <= now()))::int as ready,
    min(start_after) filter (where start_after > now())::text as next
    from pgboss.job where state < 'active' group by name`);
}

/**
 * Runs due jobs until none are left; `until` is when to stop taking new ones. `beforeCheck` is called before every look
 * at the queues: a job queued before it is seen by that look. Returns how many ran.
 */
export async function runBurst(until: number, beforeCheck: () => void = () => {}): Promise<number> {
  const boss = await getQueue();
  const active = new Map<Promise<void>, JobName>();
  let ran = 0;
  let misses = 0;

  const run = async (name: JobName, job: { id: string; data: unknown; retryCount: number }) => {
    const handler = handlers[name] as (data: JobPayloads[JobName], meta: { retryCount: number; lastAttempt: boolean }) => Promise<void>;
    try {
      await handler(job.data as JobPayloads[JobName], {
        retryCount: job.retryCount,
        lastAttempt: job.retryCount >= QUEUES[name].retryLimit,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      logger.warn({ job: name, jobId: job.id, retry: job.retryCount, err: message }, "Job failed");
      await boss.fail(name, job.id, { message });
      return;
    }
    await boss.complete(name, job.id);
  };

  while (Date.now() < until) {
    beforeCheck();
    const rows = await waiting();
    for (const row of rows) {
      const name = row.name as JobName;
      if (!(name in handlers)) continue;
      const running = [...active.values()].filter((n) => n === name).length;
      const room = Math.min(row.ready, (CONCURRENCY[name] ?? 1) - running, MAX_ACTIVE - active.size);
      if (room <= 0) continue;
      for (const job of await boss.fetch<object>(name, { batchSize: room, includeMetadata: true })) {
        ran++;
        misses = 0;
        const task: Promise<void> = run(name, job)
          .catch((err) => logger.error({ err, job: name }, "Could not record a job result"))
          .finally(() => active.delete(task));
        active.set(task, name);
      }
    }
    if (active.size) {
      // A finished job frees a place and may have queued more work.
      await Promise.race([...active.keys(), sleep(1000)]);
      continue;
    }
    if (rows.some((r) => r.ready > 0 && r.name in handlers)) {
      // Another instance took them. Do not wait forever for one that cannot be fetched (a blocked queue).
      if (++misses > 8) break;
      await sleep(250);
      continue;
    }
    const next = Math.min(...rows.filter((r) => r.next && r.name in handlers).map((r) => Date.parse(r.next!)));
    if (!(next < until)) break;
    await sleep(Math.min(Math.max(next - Date.now(), 100), 5000));
  }
  await Promise.all(active.keys());
  return ran;
}

export { stopQueue };

const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
