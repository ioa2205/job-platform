/**
 * Background job handlers and schedules. Runs in processes with the "worker" role.
 */
import { config } from "../config.js";
import { logger } from "../logger.js";
import { sendApplication } from "../modules/applications/sending.js";
import { markPreparationFailed, prepareApplication } from "../modules/applications/service.js";
import { failCurrentCv, prepareCurrentCv } from "../modules/applications/current-cv.js";
import { afterAutopilotPrepared, considerAutopilot } from "../modules/assistant/autopilot.js";
import { purgeEmailCodes } from "../modules/auth/email.js";
import { purgePhoneCodes } from "../modules/auth/phone.js";
import { runApplicantMaintenance, runEmployerMaintenance } from "../modules/employers/maintenance.js";
import { precheckPosting } from "../modules/employers/assistant/check.js";
import { retryWaitingReviews, reviewSubmission } from "../modules/employers/assistant/review.js";
import { sendApplicantNotice } from "../modules/employers/applicant-cards.js";
import { readAddedSubmission } from "../modules/employers/added.js";
import { translatePosting } from "../modules/employers/translation.js";
import { sendBriefs } from "../modules/employers/brief.js";
import { sendWeeklyReports as sendEmployerWeeklyReports } from "../modules/employers/reports.js";
import { purgeOldTraffic } from "../modules/admin/traffic.js";
import { purgeExpired } from "../modules/auth/service.js";
import { purgeLoginRequests } from "../modules/auth/telegram-confirm.js";
import { sendWeeklyReports } from "../modules/insights/service.js";
import { sendInterviewReminders } from "../modules/interviews/service.js";
import { sendEmployerInterviewReminders } from "../modules/employers/interviews.js";
import { matchVacancy } from "../modules/matching/service.js";
import { dispatchPendingCatalogues, refreshCatalogue } from "../modules/matching/catalogue.js";
import { sendDigests, sendMatchAlert } from "../modules/notifications/alerts.js";
import { purgeOldNotifications } from "../modules/notifications/service.js";
import { runFollowUps } from "../modules/tracking/follow-ups.js";
import { processDocument } from "../modules/profile/cv.js";
import { collectDueSources, collectSource } from "../modules/sources/collector.js";
import { markListingFailed, processListing } from "../modules/vacancies/pipeline.js";
import { expireVacancies } from "../modules/vacancies/maintenance.js";
import { computeSignals } from "../modules/admin/signals.js";
import { enqueue, getQueue, stopQueue, QUEUES, type JobName, type JobPayloads } from "./queue.js";

type Handler<N extends JobName> = (data: JobPayloads[N], meta: { retryCount: number; lastAttempt: boolean }) => Promise<void>;

export const handlers: { [N in JobName]: Handler<N> } = {
  "collect-due-sources": async () => {
    await collectDueSources();
  },
  "collect-source": async ({ sourceId }) => {
    await collectSource(sourceId);
  },
  "process-listing": async ({ listingId, force }, meta) => {
    try {
      const result = await processListing(listingId, { force });
      // Includes recovered listings whose paid extraction committed before a worker restart.
      for (const vacancyId of result.vacancyIds)
        await enqueue("match-vacancy", { vacancyId }, { singletonKey: vacancyId, singletonSeconds: 60 });
    } catch (err) {
      if (meta.lastAttempt) await markListingFailed(listingId, err instanceof Error ? err.message : String(err));
      throw err;
    }
  },
  "match-vacancy": async ({ vacancyId }) => {
    const { alerts, autopilot } = await matchVacancy(vacancyId);
    for (const matchId of alerts) await enqueue("notify-match", { matchId });
    for (const matchId of autopilot) await enqueue("autopilot-match", { matchId });
  },
  "match-user": async ({ userId }) => {
    await refreshCatalogue(userId);
  },
  "refresh-catalogues": async () => {
    await dispatchPendingCatalogues();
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
    await purgePhoneCodes();
    await purgeEmailCodes();
    await purgeOldTraffic();
    await purgeLoginRequests();
    await purgeOldNotifications();
  },
  "interview-reminders": async () => {
    await sendInterviewReminders();
    // H7: the team's reminder two hours before and "How did it go?" after; separate rows, each claimed once.
    await sendEmployerInterviewReminders();
  },
  "follow-ups": async () => {
    await runFollowUps();
  },
  "weekly-reports": async () => {
    await sendWeeklyReports();
  },
  "employer-maintenance": async () => {
    await runEmployerMaintenance();
    await runApplicantMaintenance();
  },
  "check-posting": async ({ postingId }) => {
    await precheckPosting(postingId);
  },
  "review-applicant": async ({ submissionId }, meta) => {
    await reviewSubmission(submissionId, { lastAttempt: meta.lastAttempt });
  },
  "retry-reviews": async () => {
    await retryWaitingReviews();
  },
  "employer-applicant-notice": async ({ submissionId }) => {
    await sendApplicantNotice(submissionId);
  },
  "employer-briefs": async () => {
    await sendBriefs();
  },
  "employer-weekly-reports": async () => {
    await sendEmployerWeeklyReports();
  },
  "read-added-cv": async ({ submissionId }, meta) => {
    await readAddedSubmission(submissionId, { lastAttempt: meta.lastAttempt });
  },
  "company-signals": async () => {
    await computeSignals();
  },
  "translate-posting": async ({ postingId }) => {
    await translatePosting(postingId);
  },
  "process-document": async ({ documentId }) => {
    await processDocument(documentId);
  },
  "prepare-application": async ({ applicationId }, meta) => {
    try {
      const prepared = await prepareApplication(applicationId);
      if (prepared?.origin === "autopilot" && prepared.status === "prepared") await afterAutopilotPrepared(applicationId);
    } catch (err) {
      if (meta.lastAttempt) await markPreparationFailed(applicationId, err instanceof Error ? err.message : String(err));
      throw err;
    }
  },
  "send-application": async ({ applicationId }) => {
    await sendApplication(applicationId);
  },
  "prepare-current-cv": async ({ applicationId, requestId }, meta) => {
    try {
      await prepareCurrentCv(applicationId, requestId);
    } catch (error) {
      if (meta.lastAttempt) await failCurrentCv(applicationId, requestId);
      throw error;
    }
  },
  "autopilot-match": async ({ matchId }) => {
    await considerAutopilot(matchId);
  },
};

export const CONCURRENCY: Partial<Record<JobName, number>> = {
  "collect-source": 3,
  "process-listing": 4,
  "match-vacancy": 2,
  "notify-match": 4,
  "process-document": 2,
  "prepare-application": 2,
  "send-application": 2,
  "autopilot-match": 2,
};

export async function startWorkers(options: { catchUp?: boolean } = {}): Promise<() => Promise<void>> {
  const boss = await getQueue();
  const registered: JobName[] = [];
  const stop = async () => {
    // Stop fetching immediately, but never interrupt a CV, extraction or send already in progress.
    // Child jobs remain durable in PostgreSQL for the next active window.
    await Promise.all(registered.map((name) => boss.offWork(name, { wait: true })));
    await stopQueue();
    logger.info("Workers paused; queue connections closed");
  };
  try {
    for (const name of Object.keys(handlers) as JobName[]) {
      registered.push(name);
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
    await boss.schedule("refresh-catalogues", "* * * * *", {}, { tz: config.TIMEZONE });
    await boss.schedule("send-digests", "0 * * * *", {}, { tz: config.TIMEZONE });
    await boss.schedule("expire-vacancies", "30 3 * * *", {}, { tz: config.TIMEZONE });
    await boss.schedule("interview-reminders", "*/10 * * * *", {}, { tz: config.TIMEZONE });
    await boss.schedule("follow-ups", "0 11 * * *", {}, { tz: config.TIMEZONE });
    await boss.schedule("weekly-reports", "0 10 * * 1", {}, { tz: config.TIMEZONE });
    await boss.schedule("employer-maintenance", "0 9 * * *", {}, { tz: config.TIMEZONE });
    // The AI budget's day is the UTC day, so reviews waiting for allowance are retried just after it starts.
    await boss.schedule("retry-reviews", "10 0 * * *", {}, { tz: "UTC" });
    // Morning briefs at each member's chosen hour (local time); a brief missed while asleep comes within 3 hours.
    await boss.schedule("employer-briefs", "0 * * * *", {}, { tz: config.TIMEZONE });
    // H8: the employers' weekly report, Mondays at 10:00 local; a run missed while asleep is made within 48 hours.
    await boss.schedule("employer-weekly-reports", "0 10 * * 1", {}, { tz: config.TIMEZONE });
    // H13: signals about companies, every morning before admins start; a run missed while asleep is made on waking.
    await boss.schedule("company-signals", "0 6 * * *", {}, { tz: config.TIMEZONE });
    if (options.catchUp) {
      await enqueue("collect-due-sources", {}, { singletonKey: "visitor-resume", singletonSeconds: 60 });
      await enqueue("refresh-catalogues", {}, { singletonKey: "visitor-resume", singletonSeconds: 60 });
      // A missed 09:00 run is caught up when the service wakes; the job only acts on stored times.
      await enqueue("employer-maintenance", {}, { singletonKey: "visitor-resume", singletonSeconds: 3600 });
      await enqueue("retry-reviews", {}, { singletonKey: "visitor-resume", singletonSeconds: 3600 });
      await enqueue("employer-briefs", {}, { singletonKey: "visitor-resume", singletonSeconds: 600 });
      await enqueue("employer-weekly-reports", {}, { singletonKey: "visitor-resume", singletonSeconds: 3600 });
      await enqueue("company-signals", {}, { singletonKey: "visitor-resume", singletonSeconds: 3600 });
    }
    logger.info("Workers started");
    return stop;
  } catch (error) {
    await stop();
    throw error;
  }
}
