/**
 * Background job queue on PostgreSQL (pg-boss). No extra infrastructure: jobs live in the "pgboss" schema.
 * Producers call `enqueue`; handlers are registered in workers.ts (only in processes with the "worker" role).
 */
import { PgBoss, type SendOptions } from "pg-boss";
import { config, roles } from "../config.js";
import { logger } from "../logger.js";

export type JobPayloads = {
  "collect-due-sources": Record<string, never>;
  "collect-source": { sourceId: string };
  "process-listing": { listingId: string; force?: boolean };
  "match-vacancy": { vacancyId: string };
  "match-user": { userId: string };
  "refresh-catalogues": Record<string, never>;
  "notify-match": { matchId: string };
  "send-digests": Record<string, never>;
  "expire-vacancies": Record<string, never>;
  "process-document": { documentId: string };
  "prepare-application": { applicationId: string };
  "prepare-current-cv": { applicationId: string; requestId: string };
  "send-application": { applicationId: string };
  "autopilot-match": { matchId: string };
  "interview-reminders": Record<string, never>;
  "follow-ups": Record<string, never>;
  "weekly-reports": Record<string, never>;
  "employer-maintenance": Record<string, never>;
  "check-posting": { postingId: string };
  "review-applicant": { submissionId: string };
  "retry-reviews": Record<string, never>;
  "employer-applicant-notice": { submissionId: string };
  "employer-briefs": Record<string, never>;
  "employer-weekly-reports": Record<string, never>;
  "read-added-cv": { submissionId: string };
  "translate-posting": { postingId: string };
  "company-signals": Record<string, never>;
};

export type JobName = keyof JobPayloads;

/** Retry policy per queue. Temporary failures (network, AI rate limits) back off exponentially. */
export const QUEUES: Record<JobName, { retryLimit: number; retryDelay: number; expireInSeconds: number }> = {
  "collect-due-sources": { retryLimit: 0, retryDelay: 0, expireInSeconds: 120 },
  "collect-source": { retryLimit: 2, retryDelay: 30, expireInSeconds: 180 },
  "process-listing": { retryLimit: 4, retryDelay: 30, expireInSeconds: 300 },
  "match-vacancy": { retryLimit: 3, retryDelay: 10, expireInSeconds: 300 },
  "match-user": { retryLimit: 3, retryDelay: 10, expireInSeconds: 600 },
  "refresh-catalogues": { retryLimit: 0, retryDelay: 0, expireInSeconds: 120 },
  "notify-match": { retryLimit: 3, retryDelay: 20, expireInSeconds: 60 },
  "send-digests": { retryLimit: 1, retryDelay: 60, expireInSeconds: 600 },
  "expire-vacancies": { retryLimit: 1, retryDelay: 60, expireInSeconds: 300 },
  "process-document": { retryLimit: 3, retryDelay: 20, expireInSeconds: 600 },
  "prepare-application": { retryLimit: 3, retryDelay: 20, expireInSeconds: 600 },
  "prepare-current-cv": { retryLimit: 3, retryDelay: 20, expireInSeconds: 600 },
  // Never retried blindly: a second run of a half-finished send records "submission unconfirmed" instead.
  "send-application": { retryLimit: 2, retryDelay: 30, expireInSeconds: 300 },
  "autopilot-match": { retryLimit: 2, retryDelay: 30, expireInSeconds: 300 },
  "interview-reminders": { retryLimit: 1, retryDelay: 60, expireInSeconds: 300 },
  "follow-ups": { retryLimit: 1, retryDelay: 300, expireInSeconds: 900 },
  "weekly-reports": { retryLimit: 1, retryDelay: 300, expireInSeconds: 1800 },
  "employer-maintenance": { retryLimit: 1, retryDelay: 300, expireInSeconds: 600 },
  // The moderation pre-check (HIRING_PLAN.md H2): one AI call at most; a failure leaves the queue without it.
  "check-posting": { retryLimit: 2, retryDelay: 60, expireInSeconds: 300 },
  // An applicant's summary and checklist (HIRING_PLAN.md H3): retried 3 times, then "failed".
  "review-applicant": { retryLimit: 3, retryDelay: 30, expireInSeconds: 300 },
  // 00:10 UTC: reviews that waited for the day's AI allowance are queued again (H3).
  "retry-reviews": { retryLimit: 1, retryDelay: 300, expireInSeconds: 600 },
  // The Telegram card when the review is late (HIRING_PLAN.md H5): sent once, 180 s after delivery.
  "employer-applicant-notice": { retryLimit: 2, retryDelay: 30, expireInSeconds: 120 },
  // Hourly: the morning briefs that are due (H5).
  "employer-briefs": { retryLimit: 1, retryDelay: 120, expireInSeconds: 1800 },
  "employer-weekly-reports": { retryLimit: 1, retryDelay: 300, expireInSeconds: 1800 },
  // An added CV (HIRING_PLAN.md H6): read, then reviewed. Temporary AI failures retry; the last attempt uses the rules.
  "read-added-cv": { retryLimit: 3, retryDelay: 30, expireInSeconds: 300 },
  // The vacancy's second language (HIRING_PLAN.md H10): one call per language; without AI candidates see the original.
  "translate-posting": { retryLimit: 3, retryDelay: 60, expireInSeconds: 300 },
  // HIRING_PLAN.md H13: daily signals about companies for the admin (no AI).
  "company-signals": { retryLimit: 1, retryDelay: 300, expireInSeconds: 600 },
};

let boss: PgBoss | null = null;
let starting: Promise<PgBoss> | null = null;
let stopping: Promise<void> | null = null;
const pendingSends = new Set<Promise<string | null>>();
let onEnqueue: (() => void) | null = null;

/** Tells a process without its own workers that this instance just queued a job (see vercel.ts). */
export function watchEnqueue(listener: () => void) {
  onEnqueue = listener;
}

export async function getQueue(): Promise<PgBoss> {
  if (stopping) await stopping;
  if (boss) return boss;
  starting ??= (async () => {
    // Only worker processes run queue maintenance and cron; API and bot processes just send jobs.
    const isWorker = roles.has("worker");
    const instance = new PgBoss({ connectionString: config.DATABASE_URL, schema: "pgboss", supervise: isWorker, schedule: isWorker });
    instance.on("error", (err) => logger.error({ err }, "Job queue error"));
    try {
      await instance.start();
      const known = new Set((await instance.getQueues()).map((q) => q.name));
      for (const [name, policy] of Object.entries(QUEUES)) {
        if (known.has(name)) continue;
        await instance.createQueue(name, { ...policy, retryBackoff: true });
      }
    } catch (error) {
      await instance.stop({ graceful: false, timeout: 1000 }).catch(() => undefined);
      throw error;
    }
    boss = instance;
    return instance;
  })().catch((error) => {
    starting = null;
    throw error;
  });
  return starting;
}

export function enqueue<N extends JobName>(name: N, data: JobPayloads[N], options: SendOptions = {}): Promise<string | null> {
  onEnqueue?.();
  const send = (async () => {
    const q = await getQueue();
    const id = await q.send(name, data, options);
    onEnqueue?.(); // again, now that the job can be fetched
    return id;
  })();
  pendingSends.add(send);
  void send.then(
    () => pendingSends.delete(send),
    () => pendingSends.delete(send),
  );
  return send;
}

export async function stopQueue(): Promise<void> {
  if (stopping) return stopping;
  // Sends already in progress may finish. Later producers wait for a clean new connection.
  const sends = [...pendingSends];
  stopping = (async () => {
    await starting?.catch(() => {});
    await Promise.allSettled(sends);
    if (boss) await boss.stop({ graceful: true, timeout: 20_000 });
    boss = null;
    starting = null;
  })();
  try {
    await stopping;
  } finally {
    stopping = null;
  }
}
