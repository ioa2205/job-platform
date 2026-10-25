import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { config } from "../../config.js";
import { db } from "../../db/client.js";
import { applications, dailyPlanChoices, dailyPlanSettings, interviews, matches, users, vacancies } from "../../db/schema.js";
import { visibleVacancy } from "../vacancies/visibility.js";
import { planDay } from "./core.js";
import { ensureCatalogue } from "../matching/catalogue.js";

export async function dailyPlan(userId: string, now = new Date()) {
  if (config.CANDIDATE_ASSESSMENT_MODE === "enabled") await ensureCatalogue(userId);
  const [settings, user, choices, scheduled, apps, jobs] = await Promise.all([
    db.query.dailyPlanSettings.findFirst({ where: eq(dailyPlanSettings.userId, userId) }),
    db.query.users.findFirst({ where: eq(users.id, userId) }),
    db.select().from(dailyPlanChoices).where(eq(dailyPlanChoices.userId, userId)),
    db
      .select()
      .from(interviews)
      .where(
        and(
          eq(interviews.userId, userId),
          eq(interviews.status, "scheduled"),
          sql`${interviews.startsAt} between ${now.toISOString()}::timestamptz - interval '1 hour' and ${now.toISOString()}::timestamptz + interval '48 hours'`,
        ),
      )
      .orderBy(asc(interviews.startsAt)),
    db
      .select({ app: applications, vacancy: vacancies })
      .from(applications)
      .innerJoin(vacancies, eq(vacancies.id, applications.vacancyId))
      .where(
        and(
          eq(applications.userId, userId),
          inArray(applications.status, ["failed", "submission_unconfirmed", "prepared", "submitted", "viewed"]),
        ),
      ),
    db
      .select({ match: matches, vacancy: vacancies })
      .from(matches)
      .innerJoin(vacancies, eq(vacancies.id, matches.vacancyId))
      .where(
        and(
          eq(matches.userId, userId),
          visibleVacancy(userId),
          inArray(matches.decision, ["none", "save"]),
          eq(vacancies.status, "active"),
          sql`(${vacancies.expiresAt} is null or ${vacancies.expiresAt} > ${now.toISOString()}::timestamptz) and (${vacancies.deadline} is null or ${vacancies.deadline} > ${now.toISOString()}::timestamptz)`,
          config.CANDIDATE_ASSESSMENT_MODE === "enabled"
            ? sql`${matches.assessment}->>'eligibility' = 'eligible'`
            : sql`${matches.excludedBy} is null`,
        ),
      )
      .orderBy(desc(matches.score), asc(matches.id)),
  ]);
  return planDay({
    accountId: userId,
    now,
    timezone: settings?.timezone ?? config.TIMEZONE,
    budget: settings?.budget === 5 || settings?.budget === 30 ? settings.budget : 15,
    paused: user?.paused ?? false,
    choices,
    interviews: scheduled,
    applications: apps.map(({ app, vacancy }) => ({
      ...app,
      title: vacancy.title,
      vacancyActive:
        vacancy.status === "active" && (!vacancy.expiresAt || vacancy.expiresAt > now) && (!vacancy.deadline || vacancy.deadline > now),
    })),
    jobs: jobs.map(({ match, vacancy }) => ({
      id: vacancy.id,
      matchId: match.id,
      title: vacancy.title,
      revision: `${match.assessment?.candidateVersion ?? "legacy"}:${match.assessment?.vacancyVersion ?? vacancy.lastSeenAt.toISOString()}`,
      deadline: vacancy.deadline,
      readiness: match.assessment?.readiness ?? "clarify",
      hasUncertainty: (match.assessment?.uncertainties.length ?? match.unknowns.length) > 0,
      active: (!vacancy.expiresAt || vacancy.expiresAt > now) && (!vacancy.deadline || vacancy.deadline > now),
      relevant:
        match.decision === "save" ||
        (config.CANDIDATE_ASSESSMENT_MODE === "enabled" ? (match.assessment?.rank ?? 0) >= 20 : match.score >= 45),
      saved: match.decision === "save",
    })),
  });
}
