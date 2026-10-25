/**
 * Which matches and summaries the candidate hears about, and when: instant alerts for strong matches and a
 * daily shortlist with a summary of what was sent automatically. Delivery is up to the channels (service.ts).
 */
import { and, desc, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import { config } from "../../config.js";
import { db } from "../../db/client.js";
import { applications, matches, preferences, users, vacancies } from "../../db/schema.js";
import { logger } from "../../logger.js";
import { recordEvent } from "../events/service.js";
import { notify } from "./service.js";
import { visibleVacancy } from "../vacancies/visibility.js";

/** Instant alert for a strong new match. Respects pause, alert settings and prior decisions. */
export async function sendMatchAlert(matchId: string): Promise<boolean> {
  const [r] = await db
    .select({ match: matches, vacancy: vacancies, user: users, prefs: preferences })
    .from(matches)
    .innerJoin(vacancies, eq(vacancies.id, matches.vacancyId))
    .innerJoin(users, eq(users.id, matches.userId))
    .leftJoin(preferences, eq(preferences.userId, matches.userId))
    .where(and(eq(matches.id, matchId), visibleVacancy(matches.userId)))
    .limit(1);
  if (!r || r.user.paused || r.match.notifiedAt || r.match.decision !== "none" || r.match.excludedBy) return false;
  if (
    r.vacancy.status !== "active" ||
    (r.vacancy.expiresAt && r.vacancy.expiresAt <= new Date()) ||
    (r.vacancy.deadline && r.vacancy.deadline <= new Date())
  )
    return false;
  const instant = r.prefs?.instantAlerts ?? true;
  const minScore = r.prefs?.alertMinScore ?? 75;
  if (!instant || r.match.score < minScore) return false;
  if (
    config.CANDIDATE_ASSESSMENT_MODE === "enabled" &&
    (r.match.assessment?.eligibility !== "eligible" || r.match.assessment.confidence !== "supported")
  )
    return false;

  const result = await notify(r.user.id, {
    kind: "match",
    matchId,
    score: r.match.score,
    vacancyId: r.vacancy.id,
    title: r.vacancy.title,
    company: r.vacancy.company,
  });
  if (!result) return false;
  await db.update(matches).set({ notifiedAt: new Date() }).where(eq(matches.id, matchId));
  await recordEvent({
    userId: r.user.id,
    actor: "assistant",
    type: "match.alert_sent",
    entityType: "match",
    entityId: matchId,
    data: { via: result.deliveredVia },
  });
  return true;
}

export function localHour(timeZone: string, now = new Date()): number {
  return Number(new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", hourCycle: "h23" }).format(now));
}

/** Daily shortlist, plus what was sent automatically in the last day, for candidates whose chosen hour is now. Runs hourly. */
export async function sendDigests(now = new Date()): Promise<number> {
  const hour = localHour(config.TIMEZONE, now);
  const recipients = await db
    .select({ user: users })
    .from(users)
    .innerJoin(preferences, eq(preferences.userId, users.id))
    .where(and(eq(users.paused, false), eq(users.onboardingStep, "done"), eq(preferences.digestHour, hour)));
  const dayAgo = new Date(now.getTime() - 86_400_000);
  let sent = 0;
  for (const { user } of recipients) {
    const [top, autoSent] = await Promise.all([
      db
        .select({ id: matches.id })
        .from(matches)
        .innerJoin(vacancies, eq(vacancies.id, matches.vacancyId))
        .where(
          and(
            eq(matches.userId, user.id),
            visibleVacancy(user.id),
            config.CANDIDATE_ASSESSMENT_MODE === "enabled" ? sql`${matches.assessment}->>'eligibility' = 'eligible'` : undefined,
            eq(matches.decision, "none"),
            isNull(matches.notifiedAt),
            isNull(matches.excludedBy),
            gte(matches.score, 45),
            eq(vacancies.status, "active"),
            sql`(${vacancies.expiresAt} is null or ${vacancies.expiresAt} > now()) and (${vacancies.deadline} is null or ${vacancies.deadline} > now())`,
            gte(matches.createdAt, new Date(now.getTime() - 7 * 86_400_000)),
          ),
        )
        .orderBy(desc(matches.score), desc(matches.createdAt))
        .limit(5),
      // Sent by the assistant (approved or Autopilot), not by the candidate themselves.
      db
        .select({ id: applications.id, evidence: applications.evidence })
        .from(applications)
        .where(
          and(
            eq(applications.userId, user.id),
            gte(applications.submittedAt, dayAgo),
            inArray(applications.status, ["submitted", "viewed", "responded", "interview", "offer", "rejected", "test_recorded"]),
          ),
        ),
    ]);
    const automatic = autoSent.filter((a) => a.evidence && a.evidence.kind !== "candidate_confirmed").map((a) => a.id);
    if (!top.length && !automatic.length) continue;
    try {
      await notify(user.id, { kind: "digest", matchIds: top.map((m) => m.id), sentApplicationIds: automatic });
      if (top.length) {
        await db
          .update(matches)
          .set({ notifiedAt: now })
          .where(
            inArray(
              matches.id,
              top.map((m) => m.id),
            ),
          );
      }
      await recordEvent({ userId: user.id, actor: "assistant", type: "digest.sent", data: { count: top.length, sent: automatic.length } });
      sent++;
    } catch (err) {
      logger.warn({ err, userId: user.id }, "Digest delivery failed");
    }
  }
  return sent;
}
