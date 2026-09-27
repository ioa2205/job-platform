/**
 * Background job handlers and schedules. Runs in processes with the "worker" role.
 */
import { config } from "../config.js";
import { logger } from "../logger.js";
import { markPreparationFailed, prepareApplication } from "../modules/applications/service.js";
import { purgeExpired } from "../modules/auth/service.js";
import { matchUser, matchVacancy } from "../modules/matching/service.js";
import { sendDigests, sendMatchAlert } from "../modules/notifications/telegram.js";
import { processDocument } from "../modules/profile/cv.js";
import { collectDueSources, collectSource } from "../modules/sources/collector.js";
import { markListingFailed, processListing } from "../modules/vacancies/pipeline.js";
import { expireVacancies } from "../modules/vacancies/maintenance.js";
import { enqueue, getQueue, QUEUES, type JobName, type JobPayloads } from "./queue.js";

type Handler<N extends JobName> = (data: JobPayloads[N], meta: { retryCount: number; lastAttempt: boolean }) => Promise<void>;

const handlers: { [N in JobName]: Handler<N> } = {
  "collect-due-sources": async () => {
    await collectDueSources();
  },
  "collect-source": async ({ sourceId }) => {
    await collectSource(sourceId);
  },
  "process-listing": async ({ listingId }, meta) => {
    try {
      const result = await processListing(listingId);
      for (const vacancyId of result.newVacancyIds) await enqueue("match-vacancy", { vacancyId });
    } catch (err) {
      if (meta.lastAttempt) await markListingFailed(listingId, err instanceof Error ? err.message : String(err));
      throw err;
    }
  },
  "match-vacancy": async ({ vacancyId }) => {
    const alerts = await matchVacancy(vacancyId);
    for (const matchId of alerts) await enqueue("notify-match", { matchId });
  },
  "match-user": async ({ userId }) => {
    await matchUser(userId);
  },
  "notify-match": async ({ matchId }) => {
    await sendMatchAlert(matchId);
  },
  "send-digests": async () => {
    await sendDigests();
  },
  "expire-vacancies": async () => {
    await expireVacancies();
    await purgeExpired();
  },
  "process-document": async ({ documentId }) => {
    await processDocument(documentId);
  },
  "prepare-application": async ({ applicationId }, meta) => {
    try {
      await prepareApplication(applicationId);
    } catch (err) {
      if (meta.lastAttempt) await markPreparationFailed(applicationId, err instanceof Error ? err.message : String(err));
      throw err;
    }
  },
};

const CONCURRENCY: Partial<Record<JobName, number>> = {
  "collect-source": 3,
  "process-listing": 4,
  "match-vacancy": 2,
  "notify-match": 4,
  "process-document": 2,
  "prepare-application": 2,
};

export async function startWorkers(): Promise<void> {
  const boss = await getQueue();
  for (const name of Object.keys(handlers) as JobName[]) {
    const handler = handlers[name] as Handler<JobName>;
    await boss.work<JobPayloads[JobName]>(name, { localConcurrency: CONCURRENCY[name] ?? 1, batchSize: 1 }, async (jobs) => {
      for (const job of jobs) {
        const lastAttempt = job.retryCount >= QUEUES[name].retryLimit;
        try {
          await handler(job.data, { retryCount: job.retryCount, lastAttempt });
        } catch (err) {
          logger.warn({ job: name, jobId: job.id, retry: job.retryCount, err: err instanceof Error ? err.message : err }, "Job failed");
          throw err;
        }
      }
    });
  }
  await boss.schedule("collect-due-sources", "* * * * *", {}, { tz: config.TIMEZONE });
  await boss.schedule("send-digests", "0 * * * *", {}, { tz: config.TIMEZONE });
  await boss.schedule("expire-vacancies", "30 3 * * *", {}, { tz: config.TIMEZONE });
  logger.info("Workers started");
}
