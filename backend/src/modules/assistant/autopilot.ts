/**
 * Autopilot (level 3): for a new match that passes the candidate's rules, create the application, prepare it,
 * and schedule it with the undo window. Anything on the always-ask list stops at "prepared" and asks the
 * candidate. Every skip is silent: the job still appears in the feed and alerts.
 */
import { and, eq } from "drizzle-orm";
import { config } from "../../config.js";
import { visibleVacancy } from "../vacancies/visibility.js";
import { db } from "../../db/client.js";
import { applications, matches, preferences, users, vacancies, type ApplicationChannel } from "../../db/schema.js";
import { toMonthlyUzs } from "../../lib/salary.js";
import { logger } from "../../logger.js";
import { needsCandidate, scheduleSend, SendingError } from "../applications/sending.js";
import { askForAnswers } from "../applications/questions.js";
import { ApplicationError, chooseChannel, createApplication } from "../applications/service.js";
import { enqueue } from "../../jobs/queue.js";
import { recordEvent } from "../events/service.js";
import { notify } from "../notifications/service.js";
import { automaticToday, channelStates, getSettings, type Settings } from "./service.js";
import { CHANNEL_LIMITS } from "./channels.js";
import { assessCandidate, withAutomationFloor } from "../matching/assessment.js";
import { buildProfile } from "../matching/service.js";

type VacancyRow = typeof vacancies.$inferSelect;
type Prefs = typeof preferences.$inferSelect;

export type AutopilotDecision =
  | "started"
  | "paused"
  | "off"
  | "decided"
  | "below_score"
  | "risk"
  | "no_channel"
  | "daily_limit"
  | "salary_below_floor"
  | "salary_unknown"
  | "repeat_employer"
  | "not_active";

/** Salary check against the Autopilot floor (or the preferences' floor), in monthly so'm. */
export function salaryVerdict(
  vacancy: Pick<VacancyRow, "salaryMin" | "salaryMax" | "salaryCurrency" | "salaryPeriod">,
  floor: { amount: number | null; currency: Prefs["salaryCurrency"]; period: Prefs["salaryPeriod"] },
): "ok" | "below" | "unknown" {
  if (floor.amount === null) return vacancy.salaryMin === null && vacancy.salaryMax === null ? "unknown" : "ok";
  const offered = toMonthlyUzs(vacancy.salaryMax ?? vacancy.salaryMin, vacancy.salaryCurrency, vacancy.salaryPeriod, config.USD_UZS_RATE);
  if (offered === null) return "unknown";
  const wanted = toMonthlyUzs(floor.amount, floor.currency, floor.period, config.USD_UZS_RATE);
  return wanted !== null && offered < wanted ? "below" : "ok";
}

export async function considerAutopilot(matchId: string): Promise<AutopilotDecision> {
  const [row] = await db
    .select({ match: matches, vacancy: vacancies, user: users, prefs: preferences })
    .from(matches)
    .innerJoin(vacancies, eq(vacancies.id, matches.vacancyId))
    .innerJoin(users, eq(users.id, matches.userId))
    .leftJoin(preferences, eq(preferences.userId, matches.userId))
    .where(and(eq(matches.id, matchId), visibleVacancy(matches.userId)))
    .limit(1);
  if (!row) return "decided";
  const { match, vacancy, user, prefs } = row;
  if (user.paused || user.status !== "active" || user.onboardingStep !== "done") return "paused";
  const settings = await getSettings(user.id);
  const autopilotChannels = (await channelStates(user.id, settings)).filter((s) => s.effective === 3).map((s) => s.channel);
  if (!autopilotChannels.length) return "off";
  if (match.decision !== "none" || match.excludedBy) return "decided";
  if (vacancy.status !== "active") return "not_active";
  if (match.score < settings.autopilot.minScore) return "below_score";
  if (config.CANDIDATE_ASSESSMENT_MODE === "enabled") {
    const assessment = assessCandidate(withAutomationFloor(await buildProfile(user.id), settings.autopilot.salaryMin), vacancy);
    if (assessment.eligibility !== "eligible" || assessment.readiness !== "ready" || assessment.confidence === "limited") return "risk";
  }
  if (vacancy.scamScore > 0 || vacancy.flags.some((f) => f.severity !== "info")) return "risk";

  const target = chooseChannel(vacancy.applyMethods.filter((m) => (autopilotChannels as string[]).includes(m.type)));
  if (!target) return "no_channel";
  if (!(await withinLimits(user.id, target.channel, settings))) return "daily_limit";

  const salary = salaryVerdict(vacancy, {
    amount: settings.autopilot.salaryMin ?? prefs?.salaryMin ?? null,
    currency: prefs?.salaryCurrency ?? "UZS",
    period: prefs?.salaryPeriod ?? "month",
  });
  if (salary === "below") return "salary_below_floor";
  if (salary === "unknown" && !settings.autopilot.allowUnknownSalary) return "salary_unknown";

  try {
    const { application, created } = await createApplication(user.id, matchId, { channel: target.channel, origin: "autopilot" });
    if (!created) return "decided";
    await enqueue("prepare-application", { applicationId: application.id });
  } catch (err) {
    if (err instanceof ApplicationError) return err.code === "recent_application_to_employer" ? "repeat_employer" : "decided";
    throw err;
  }
  return "started";
}

async function withinLimits(userId: string, channel: ApplicationChannel, settings: Settings): Promise<boolean> {
  const [all, onChannel] = await Promise.all([automaticToday(userId), automaticToday(userId, channel)]);
  return all < settings.dailyLimit && onChannel < CHANNEL_LIMITS[channel].dailyCap;
}

/** Called after an Autopilot application is prepared: schedule it, or ask the candidate. */
export async function afterAutopilotPrepared(applicationId: string): Promise<"scheduled" | "needs_you" | "skipped"> {
  const app = await db.query.applications.findFirst({ where: eq(applications.id, applicationId) });
  if (!app || app.origin !== "autopilot" || app.status !== "prepared") return "skipped";
  const vacancy = (await db.query.vacancies.findFirst({ where: eq(vacancies.id, app.vacancyId) }))!;
  const ref = { applicationId: app.id, vacancyId: vacancy.id, title: vacancy.title, company: vacancy.company };
  const reasons = needsCandidate(vacancy);
  const user = await db.query.users.findFirst({ where: and(eq(users.id, app.userId)) });
  const settings = await getSettings(app.userId);
  const still = (await channelStates(app.userId, settings)).find((s) => s.channel === app.channel);
  if (reasons.length || !user || user.paused || user.status !== "active" || still?.effective !== 3) {
    await notify(app.userId, { kind: "application_needs_you", reasons: reasons.length ? reasons : ["channel_unavailable"], ...ref });
    await recordEvent({
      userId: app.userId,
      actor: "assistant",
      type: "autopilot.needs_candidate",
      entityType: "application",
      entityId: app.id,
      data: { reasons },
    });
    return "needs_you";
  }
  // HIRING_PLAN.md H9: the employer's questions need the candidate's own answers; told once, it waits prepared.
  if (app.channel === "platform" && (await askForAnswers(app))) {
    await recordEvent({
      userId: app.userId,
      actor: "assistant",
      type: "autopilot.needs_candidate",
      entityType: "application",
      entityId: app.id,
      data: { reasons: ["answers_missing"] },
    });
    return "needs_you";
  }
  if (!(await withinLimits(app.userId, app.channel, settings))) {
    await notify(app.userId, { kind: "application_needs_you", reasons: ["daily_limit"], ...ref });
    return "needs_you";
  }
  try {
    const scheduled = await scheduleSend(app, settings, "assistant");
    await notify(app.userId, {
      kind: "application_scheduled",
      sendAt: scheduled.sendAt!.toISOString(),
      origin: "autopilot",
      ...ref,
    });
    return "scheduled";
  } catch (err) {
    if (err instanceof SendingError || err instanceof ApplicationError) {
      logger.info({ applicationId, code: err.code }, "Autopilot could not schedule an application");
      return "skipped";
    }
    throw err;
  }
}
