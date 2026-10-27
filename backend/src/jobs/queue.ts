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
};

let boss: PgBoss | null = null;
let starting: Promise<PgBoss> | null = null;

export async function getQueue(): Promise<PgBoss> {
  if (boss) return boss;
  starting ??= (async () => {
    // Only worker processes run queue maintenance and cron; API and bot processes just send jobs.
    const isWorker = roles.has("worker");
    const instance = new PgBoss({ connectionString: config.DATABASE_URL, schema: "pgboss", supervise: isWorker, schedule: isWorker });
    instance.on("error", (err) => logger.error({ err }, "Job queue error"));
    try {
      await instance.start();
      for (const [name, policy] of Object.entries(QUEUES)) {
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

export async function enqueue<N extends JobName>(name: N, data: JobPayloads[N], options: SendOptions = {}): Promise<string | null> {
  const q = await getQueue();
  return q.send(name, data, options);
}

export async function stopQueue(): Promise<void> {
  if (boss) await boss.stop({ graceful: true, timeout: 20_000 });
  boss = null;
  starting = null;
}
