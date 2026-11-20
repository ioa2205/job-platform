/**
 * Automatic sending (M3): approve → undo window → send → evidence.
 *
 * - Approving moves a prepared application to "approved" with sendAt = now + the candidate's undo window.
 * - A worker sends it at sendAt, unless the candidate undid it, paused the assistant, or the channel stopped
 *   being available; then it goes back to "prepared" and the candidate is told.
 * - "sending" is written before the channel is called. If the process dies mid-send, the retry finds
 *   "sending" and records "submission unconfirmed" instead of sending twice.
 * - Test mode records exactly what would have been sent, without sending.
 */
import { and, eq, ne } from "drizzle-orm";
import { config } from "../../config.js";
import { assessCandidate, withAutomationFloor } from "../matching/assessment.js";
import { buildProfile } from "../matching/service.js";
import { visibleVacancy } from "../vacancies/visibility.js";
import { db } from "../../db/client.js";
import { applications, submissions, users, vacancies, type ApplicationChannel, type ApplicationEvidence } from "../../db/schema.js";
import { enqueue } from "../../jobs/queue.js";
import { alwaysAskReasons } from "../../lib/sensitive.js";
import { logger } from "../../logger.js";
import { CHANNEL_LIMITS } from "../assistant/channels.js";
import { recordChannelFailure, recordChannelSuccess } from "../assistant/health.js";
import { automaticToday, channelState, getSettings, type Settings } from "../assistant/service.js";
import { recordEvent } from "../events/service.js";
import { notify } from "../notifications/service.js";
import { renderCvPdf } from "./pdf.js";
import { materialsAreCurrent } from "./materials.js";
import { restoreSourceProjectLinks } from "../profile/cv-source-links.js";
import { platformEvidence } from "./platform-sender.js";
import { currentQuestions, refuseMissingAnswers } from "./questions.js";
import { unanswered } from "../employers/questions.js";
import { senderFor } from "./senders.js";
import { ApplicationError, getApplication, transition, type ApplicationRow } from "./service.js";

type VacancyRow = typeof vacancies.$inferSelect;

export class SendingError extends Error {
  constructor(
    readonly code: "paused" | "channel_not_automatic" | "daily_limit" | "too_late",
    message: string,
    readonly status = 409,
  ) {
    super(message);
  }
}

/** PDF file name for the candidate's CV: "CV_Dilnoza_Karimova.pdf". */
export function cvFileName(fullName: string | null): string {
  const name =
    (fullName ?? "CV")
      .replace(/[^\p{L}\p{N} _-]/gu, "")
      .trim()
      .replace(/\s+/g, "_") || "CV";
  return `CV_${name}.pdf`;
}

/** Why an application needs the candidate before anything is sent automatically (PLAN.md → Always ask). */
export function needsCandidate(vacancy: Pick<VacancyRow, "title" | "description" | "requirements" | "flags" | "scamScore">): string[] {
  const reasons: string[] = alwaysAskReasons([vacancy.title, vacancy.description, ...vacancy.requirements].join("\n"));
  if (vacancy.scamScore > 0 || vacancy.flags.some((f) => f.severity !== "info")) reasons.push("risk_flags");
  return reasons;
}

async function vacancyOf(app: ApplicationRow): Promise<VacancyRow> {
  return (await db.query.vacancies.findFirst({ where: eq(vacancies.id, app.vacancyId) }))!;
}

async function stillVisible(app: ApplicationRow): Promise<boolean> {
  return (
    (
      await db
        .select({ id: vacancies.id })
        .from(vacancies)
        .where(and(eq(vacancies.id, app.vacancyId), ne(vacancies.status, "removed"), visibleVacancy(app.userId)))
        .limit(1)
    ).length > 0
  );
}

async function checkDailyLimits(userId: string, channel: ApplicationChannel, settings: Settings): Promise<void> {
  const [all, onChannel] = await Promise.all([automaticToday(userId), automaticToday(userId, channel)]);
  if (all >= settings.dailyLimit || onChannel >= CHANNEL_LIMITS[channel].dailyCap) {
    throw new SendingError("daily_limit", `The daily limit of ${settings.dailyLimit} automatic applications is reached`, 429);
  }
}

/** Approved → waits out the undo window → sent by the worker. Used by the candidate (Send) and by Autopilot. */
export async function scheduleSend(app: ApplicationRow, settings: Settings, actor: "candidate" | "assistant"): Promise<ApplicationRow> {
  // HIRING_PLAN.md H9: nothing is sent while one of the employer's questions has no answer.
  app = await refuseMissingAnswers(app);
  if (!(await materialsAreCurrent(app.userId, app.materials)))
    throw new ApplicationError("profile_changed", "Your profile changed. Refresh the CV and review it before sending.");
  if (!(await stillVisible(app))) throw new ApplicationError("not_found", "Vacancy is no longer available to this account", 404);
  if (config.CANDIDATE_ASSESSMENT_MODE === "enabled") {
    const profile = await buildProfile(app.userId);
    const assessment = assessCandidate(
      app.origin === "autopilot" ? withAutomationFloor(profile, settings.autopilot.salaryMin) : profile,
      await vacancyOf(app),
    );
    if (assessment.eligibility === "excluded" || (app.origin === "autopilot" && assessment.readiness !== "ready"))
      throw new ApplicationError("candidate_clarification_required", "Review the vacancy conditions before sending");
  }
  const sendAt = new Date(Date.now() + settings.undoMinutes * 60_000);
  const updated = await transition(app, "approved", { sendAt, error: null });
  await enqueue("send-application", { applicationId: app.id }, { startAfter: sendAt });
  await recordEvent({
    userId: app.userId,
    actor,
    type: "application.approved",
    entityType: "application",
    entityId: app.id,
    data: { sendAt: sendAt.toISOString(), origin: app.origin },
  });
  return updated;
}

export async function approveApplication(userId: string, id: string): Promise<ApplicationRow> {
  const app = await getApplication(userId, id);
  if (app.status !== "prepared") throw new ApplicationError("invalid_transition", `An application that is "${app.status}" cannot be sent`);
  const user = (await db.query.users.findFirst({ where: eq(users.id, userId) }))!;
  if (user.paused) throw new SendingError("paused", "The assistant is paused. Resume it to send applications.");
  const settings = await getSettings(userId);
  const state = await channelState(userId, app.channel, settings);
  if (state.effective < 2) {
    throw new SendingError("channel_not_automatic", "This application has to be sent by you on this channel");
  }
  await checkDailyLimits(userId, app.channel, settings);
  return scheduleSend(app, settings, "candidate");
}

export async function undoApplication(userId: string, id: string): Promise<ApplicationRow> {
  const app = await getApplication(userId, id);
  if (app.status !== "approved") {
    if (["sending", "submitted", "submission_unconfirmed", "test_recorded"].includes(app.status)) {
      throw new SendingError("too_late", "The application is already being sent");
    }
    throw new ApplicationError("invalid_transition", `An application that is "${app.status}" cannot be undone`);
  }
  const updated = await transition(app, "prepared", { sendAt: null });
  await recordEvent({ userId, actor: "candidate", type: "application.undone", entityType: "application", entityId: id });
  return updated;
}

/** A failed application goes back to "prepared" (or is prepared again when it has no materials yet). */
export async function retryApplication(userId: string, id: string): Promise<ApplicationRow> {
  const app = await getApplication(userId, id);
  if (app.status !== "failed") throw new ApplicationError("invalid_transition", `An application that is "${app.status}" cannot be retried`);
  const next = (await materialsAreCurrent(userId, app.materials)) ? "prepared" : "preparing";
  const updated = await transition(app, next, { error: null, sendAt: null });
  if (next === "preparing") await enqueue("prepare-application", { applicationId: id });
  await recordEvent({ userId, actor: "candidate", type: "application.retry", entityType: "application", entityId: id });
  return updated;
}

async function backToPrepared(app: ApplicationRow, reason: string): Promise<void> {
  await transition(app, "prepared", { sendAt: null }).catch(() => undefined);
  await recordEvent({
    userId: app.userId,
    actor: "system",
    type: "application.send_cancelled",
    entityType: "application",
    entityId: app.id,
    data: { reason },
  });
}

/** Tells every candidate with Autopilot or pending sends on this channel that it dropped back to Prepare. */
async function announceDegraded(channel: ApplicationChannel): Promise<void> {
  const pending = await db
    .selectDistinct({ userId: applications.userId })
    .from(applications)
    .where(and(eq(applications.channel, channel), eq(applications.status, "approved")));
  const autopilot = await db.query.assistantSettings.findMany({ columns: { userId: true, levels: true } });
  const affected = new Set([
    ...pending.map((p) => p.userId),
    ...autopilot.filter((s) => (s.levels[channel] ?? 0) >= 3).map((s) => s.userId),
  ]);
  for (const userId of affected) await notify(userId, { kind: "channel_degraded", channel });
}

export type SendOutcome = "sent" | "test" | "failed" | "unconfirmed" | "skipped" | "rescheduled";

type Ref = { applicationId: string; vacancyId: string; title: string; company: string | null };

/**
 * A send that stopped before anything was delivered goes back to review. Only for "sending" applications whose channel
 * proved nothing went out (the platform channel refuses inside its own transaction).
 */
async function cancelSending(app: ApplicationRow, reason: string): Promise<void> {
  await db
    .update(applications)
    .set({ status: "prepared", sendAt: null, statusChangedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(applications.id, app.id), eq(applications.status, "sending")));
  await recordEvent({
    userId: app.userId,
    actor: "system",
    type: "application.send_cancelled",
    entityType: "application",
    entityId: app.id,
    data: { reason },
  });
}

async function recordSubmitted(
  app: ApplicationRow,
  evidence: Pick<ApplicationEvidence, "kind" | "details">,
  ref: Ref,
  now: Date,
): Promise<SendOutcome> {
  await transition(app, "submitted", { submittedAt: now, evidence: { ...evidence, at: now.toISOString() } });
  await recordChannelSuccess(app.channel, now);
  await recordEvent({
    userId: app.userId,
    actor: "assistant",
    type: "application.submitted",
    entityType: "application",
    entityId: app.id,
    data: { evidence: evidence.kind, origin: app.origin },
  });
  await notify(app.userId, { kind: "application_sent", test: false, ...ref });
  return "sent";
}

/** The worker's side. Safe to run more than once for the same application. */
export async function sendApplication(applicationId: string, now = new Date()): Promise<SendOutcome> {
  let app = await db.query.applications.findFirst({ where: eq(applications.id, applicationId) });
  if (!app) return "skipped";
  const vacancy = await vacancyOf(app);
  const ref = { applicationId: app.id, vacancyId: vacancy.id, title: vacancy.title, company: vacancy.company };

  if (app.status === "sending") {
    if (app.channel === "platform") {
      // The platform delivers in one transaction with a unique row per application, so the database itself says
      // whether the previous attempt delivered. Delivered: record it. Not delivered: deliver now (it cannot double).
      const [delivered] = await db.select({ id: submissions.id }).from(submissions).where(eq(submissions.applicationId, app.id)).limit(1);
      if (delivered) return recordSubmitted(app, platformEvidence(delivered.id), ref, now);
      const user = (await db.query.users.findFirst({ where: eq(users.id, app.userId) }))!;
      if (user.status !== "active") {
        await cancelSending(app, "account_suspended");
        return "skipped";
      }
      return deliver(app, user, await getSettings(app.userId), vacancy, ref, now);
    }
    // A previous attempt stopped after calling the channel, or before it answered. Never send twice.
    await transition(app, "submission_unconfirmed", { error: "interrupted" });
    await recordEvent({
      userId: app.userId,
      actor: "system",
      type: "application.unconfirmed",
      entityType: "application",
      entityId: app.id,
    });
    await notify(app.userId, { kind: "application_failed", code: "unconfirmed", ...ref });
    return "unconfirmed";
  }
  if (app.status !== "approved") return "skipped";
  if (app.sendAt && app.sendAt.getTime() > now.getTime() + 5_000) {
    await enqueue("send-application", { applicationId }, { startAfter: app.sendAt });
    return "rescheduled";
  }

  const user = (await db.query.users.findFirst({ where: eq(users.id, app.userId) }))!;
  const settings = await getSettings(app.userId);
  if (user.paused || user.status !== "active") {
    await backToPrepared(app, user.paused ? "paused" : "account_suspended");
    return "skipped";
  }
  const state = await channelState(app.userId, app.channel, settings, undefined, now);
  if (state.effective < 2) {
    await backToPrepared(app, state.lock ?? "level_changed");
    await notify(app.userId, { kind: "application_needs_you", reasons: ["channel_unavailable"], ...ref });
    return "skipped";
  }

  if (!(await stillVisible(app))) {
    await backToPrepared(app, "vacancy_unavailable");
    return "skipped";
  }
  if (config.CANDIDATE_ASSESSMENT_MODE === "enabled") {
    const profile = await buildProfile(app.userId);
    const assessment = assessCandidate(
      app.origin === "autopilot" ? withAutomationFloor(profile, settings.autopilot.salaryMin) : profile,
      vacancy,
      now,
    );
    if (assessment.eligibility !== "eligible" || (app.origin === "autopilot" && assessment.readiness !== "ready")) {
      await backToPrepared(app, "candidate_clarification_required");
      return "skipped";
    }
  }

  if (!(await materialsAreCurrent(app.userId, app.materials))) {
    await backToPrepared(app, "profile_changed");
    await notify(app.userId, { kind: "application_needs_you", reasons: ["profile_changed"], ...ref });
    return "skipped";
  }
  // H9: the employer added a question during the undo window: it goes back to the candidate to answer.
  if (app.channel === "platform") {
    const missing = unanswered((await currentQuestions(app)).questions).length;
    if (missing) {
      await backToPrepared(app, "answers_missing");
      await notify(app.userId, { kind: "application_answers_needed", count: missing, ...ref });
      return "skipped";
    }
  }
  app = await transition(app, "sending");
  return deliver(app, user, settings, vacancy, ref, now);
}

/** From "sending": records it in test mode, or hands it to the channel and records the honest result. */
async function deliver(
  app: ApplicationRow,
  user: typeof users.$inferSelect,
  settings: Settings,
  vacancy: VacancyRow,
  ref: Ref,
  now: Date,
): Promise<SendOutcome> {
  const applicationId = app.id;
  if (settings.testMode) {
    await transition(app, "test_recorded", {
      submittedAt: now,
      evidence: { kind: "test_mode", at: now.toISOString(), details: "Recorded in test mode; not sent" },
    });
    await recordEvent({
      userId: app.userId,
      actor: "assistant",
      type: "application.test_recorded",
      entityType: "application",
      entityId: app.id,
    });
    await notify(app.userId, { kind: "application_sent", test: true, ...ref });
    return "test";
  }

  const sender = senderFor(app.channel);
  const materials = app.materials!;
  let result;
  try {
    if (!sender) throw new Error(`No sender for ${app.channel}`);
    // The platform keeps the CV as data and renders it when the employer downloads it.
    const cvPdf =
      app.channel === "platform"
        ? Buffer.alloc(0)
        : await renderCvPdf(await restoreSourceProjectLinks(app.userId, materials.cv), app.language);
    result = await sender.send(app, { user, vacancy, cvPdf, cvFilename: cvFileName(materials.cv.fullName) });
  } catch (err) {
    // An exception from our side (rendering, a bug): nothing reached the channel.
    const message = err instanceof Error ? err.message : String(err);
    logger.error({ err, applicationId }, "Sending failed before reaching the channel");
    result = { ok: false as const, code: "internal_error", message, channelFault: false };
  }

  if (result.ok) return recordSubmitted(app, result.evidence, ref, now);

  if (app.channel === "platform" && result.code === "vacancy_closed") {
    // The posting closed (or its company was suspended) just before delivery; nothing reached the employer.
    await cancelSending(app, "vacancy_unavailable");
    return "skipped";
  }
  if (app.channel === "platform" && result.code === "answers_missing") {
    // H9: a question was added at the last moment; nothing reached the employer and the candidate answers it first.
    await cancelSending(app, "answers_missing");
    const missing = Math.max(1, unanswered((await currentQuestions(app)).questions).length);
    await notify(app.userId, { kind: "application_answers_needed", count: missing, ...ref });
    return "skipped";
  }

  if (result.unconfirmed) {
    await transition(app, "submission_unconfirmed", { error: `${result.code}: ${result.message}`.slice(0, 500) });
    if (result.channelFault && (await recordChannelFailure(app.channel, result.message, now))) await announceDegraded(app.channel);
    await notify(app.userId, { kind: "application_failed", code: "unconfirmed", ...ref });
    return "unconfirmed";
  }
  await transition(app, "failed", { error: `${result.code}: ${result.message}`.slice(0, 500) });
  await recordEvent({
    userId: app.userId,
    actor: "system",
    type: "application.send_failed",
    entityType: "application",
    entityId: app.id,
    data: { code: result.code },
  });
  if (result.channelFault && (await recordChannelFailure(app.channel, result.message, now))) await announceDegraded(app.channel);
  await notify(app.userId, { kind: "application_failed", code: result.code, ...ref });
  return "failed";
}
