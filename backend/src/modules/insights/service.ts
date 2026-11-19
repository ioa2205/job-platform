/**
 * Summaries for the candidate: today at a glance, the weekly report with suggestions, skill gaps across target
 * jobs, and offers compared with preferences and with salaries in collected vacancies. Suggestions are codes
 * with parameters (like match notes) so each screen can word them in the candidate's language.
 */
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lte, sql } from "drizzle-orm";
import { config } from "../../config.js";
import { db } from "../../db/client.js";
import {
  applications,
  events,
  facts,
  interviews,
  matches,
  notifications,
  preferences,
  users,
  vacancies,
  type MatchNote,
  type OfferDetails,
} from "../../db/schema.js";
import { toMonthlyUzs } from "../../lib/salary.js";
import { canonicalSkill } from "../../lib/skills.js";
import { normalize } from "../../lib/text.js";
import { buildProfile } from "../matching/service.js";
import { ensureCatalogue } from "../matching/catalogue.js";
import { visibleVacancy } from "../vacancies/visibility.js";
import { notify } from "../notifications/service.js";
import { FOLLOW_UP_DAYS } from "../tracking/follow-ups.js";

const DAY = 86_400_000;
const SENT = ["submitted", "viewed", "responded", "interview", "offer", "rejected", "no_response"] as const;
const RESPONSE = ["responded", "interview", "offer", "rejected"];

// ── Weekly report ───────────────────────────────────────────────────────────

export type Funnel = { matched: number; applied: number; responses: number; interviews: number };

export async function funnel(userId: string, from: Date, to: Date): Promise<Funnel> {
  const [[m], [a], [r], [i]] = await Promise.all([
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(matches)
      .where(
        and(
          eq(matches.userId, userId),
          isNull(matches.excludedBy),
          gte(matches.score, 45),
          gte(matches.createdAt, from),
          lte(matches.createdAt, to),
        ),
      ),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(applications)
      .where(
        and(
          eq(applications.userId, userId),
          inArray(applications.status, [...SENT]),
          gte(applications.submittedAt, from),
          lte(applications.submittedAt, to),
        ),
      ),
    db
      .select({ n: sql<number>`count(distinct ${events.entityId})::int` })
      .from(events)
      .where(
        and(
          eq(events.userId, userId),
          eq(events.type, "application.status_changed"),
          sql`${events.data}->>'to' in ('responded', 'interview', 'offer', 'rejected')`,
          gte(events.createdAt, from),
          lte(events.createdAt, to),
        ),
      ),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(interviews)
      .where(and(eq(interviews.userId, userId), gte(interviews.createdAt, from), lte(interviews.createdAt, to))),
  ]);
  return { matched: m?.n ?? 0, applied: a?.n ?? 0, responses: r?.n ?? 0, interviews: i?.n ?? 0 };
}

export async function weeklyReport(userId: string, now = new Date()) {
  const from = new Date(now.getTime() - 7 * DAY);
  const [current, previous, gaps, lowResponse, followUps, profileFacts] = await Promise.all([
    funnel(userId, from, now),
    funnel(userId, new Date(now.getTime() - 14 * DAY), from),
    skillGaps(userId, now),
    lowResponseRoles(userId, now),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(applications)
      .where(
        and(
          eq(applications.userId, userId),
          inArray(applications.status, ["submitted", "viewed"]),
          lte(applications.submittedAt, new Date(now.getTime() - FOLLOW_UP_DAYS * DAY)),
          isNull(applications.followUpSentAt),
        ),
      ),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(facts)
      .where(and(eq(facts.userId, userId), eq(facts.status, "confirmed"), inArray(facts.kind, ["summary", "headline"]))),
  ]);
  const suggestions: MatchNote[] = [];
  if (current.matched >= 5 && current.applied === 0) suggestions.push({ code: "review_matches", params: { count: current.matched } });
  for (const role of lowResponse.slice(0, 2)) suggestions.push({ code: "low_response_role", params: role });
  if (gaps.items[0] && gaps.items[0].share >= 0.3) {
    suggestions.push({ code: "learn_skill", params: { skill: gaps.items[0].skill, share: Math.round(gaps.items[0].share * 100) } });
  }
  const due = followUps[0]?.n ?? 0;
  if (due > 0) suggestions.push({ code: "follow_up", params: { count: due } });
  if ((profileFacts[0]?.n ?? 0) === 0) suggestions.push({ code: "add_summary" });
  return { from: from.toISOString(), to: now.toISOString(), current, previous, suggestions };
}

/** Monday morning: each active candidate with any activity gets the week's numbers. */
export async function sendWeeklyReports(now = new Date()): Promise<number> {
  const active = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.onboardingStep, "done"), eq(users.paused, false)));
  let sent = 0;
  for (const { id } of active) {
    const week = await funnel(id, new Date(now.getTime() - 7 * DAY), now);
    if (week.matched + week.applied + week.responses + week.interviews === 0) continue;
    if (await notify(id, { kind: "weekly_report", ...week })) sent++;
  }
  return sent;
}

/** Roles (by normalized title) with three or more applications in 30 days and no response. */
async function lowResponseRoles(userId: string, now: Date): Promise<Array<{ role: string; applied: number }>> {
  const rows = await db
    .select({ title: vacancies.title, status: applications.status })
    .from(applications)
    .innerJoin(vacancies, eq(vacancies.id, applications.vacancyId))
    .where(
      and(
        eq(applications.userId, userId),
        inArray(applications.status, [...SENT]),
        gte(applications.submittedAt, new Date(now.getTime() - 30 * DAY)),
      ),
    );
  const byRole = new Map<string, { role: string; applied: number; responded: number }>();
  for (const r of rows) {
    const key = normalize(r.title);
    const entry = byRole.get(key) ?? { role: r.title, applied: 0, responded: 0 };
    entry.applied++;
    if (RESPONSE.includes(r.status)) entry.responded++;
    byRole.set(key, entry);
  }
  return [...byRole.values()].filter((r) => r.applied >= 3 && r.responded === 0).map(({ role, applied }) => ({ role, applied }));
}

// ── Skill gaps ──────────────────────────────────────────────────────────────

export async function skillGaps(userId: string, now = new Date()) {
  const profile = await buildProfile(userId);
  const have = new Set([...profile.skills, ...profile.languages].map((s) => normalize(canonicalSkill(s))));
  const rows = await db
    .select({ skills: vacancies.skills })
    .from(matches)
    .innerJoin(vacancies, eq(vacancies.id, matches.vacancyId))
    .where(
      and(
        eq(matches.userId, userId),
        isNull(matches.excludedBy),
        gte(matches.score, 45),
        gte(matches.createdAt, new Date(now.getTime() - 30 * DAY)),
      ),
    );
  const counts = new Map<string, { skill: string; count: number }>();
  for (const r of rows) {
    const seen = new Set<string>();
    for (const raw of r.skills) {
      const skill = canonicalSkill(raw);
      const key = normalize(skill);
      if (!key || have.has(key) || seen.has(key)) continue;
      seen.add(key);
      const entry = counts.get(key) ?? { skill, count: 0 };
      entry.count++;
      counts.set(key, entry);
    }
  }
  const items = [...counts.values()]
    .filter((c) => c.count >= 2)
    .sort((a, b) => b.count - a.count)
    .slice(0, 10)
    .map((c) => ({ skill: c.skill, count: c.count, share: rows.length ? Math.round((c.count / rows.length) * 100) / 100 : 0 }));
  return { jobsConsidered: rows.length, items };
}

// ── Offers ──────────────────────────────────────────────────────────────────

export type MarketRange = { sample: number; p25: number; median: number; p75: number };

export type MarketOptions = {
  /** Only vacancies in this city (canonical name). */
  city?: string | null;
  /** Leave out one company's own vacancies (an employer's pay hint never compares a company with itself). */
  excludeCompanyId?: string;
  /** Fewest salaries needed for an answer (default 5). */
  minSample?: number;
  /** Leave out ranges whose maximum is more than 1,000 times the minimum (a typo, or two currencies mixed up). */
  dropBrokenRanges?: boolean;
};

/** Monthly so'm salaries of similar vacancies from the last 90 days (at least 5 by default, else null). */
export async function marketFor(title: string, now = new Date(), opts: MarketOptions = {}): Promise<MarketRange | null> {
  const rows = await db
    .select({ min: vacancies.salaryMin, max: vacancies.salaryMax, currency: vacancies.salaryCurrency, period: vacancies.salaryPeriod })
    .from(vacancies)
    .where(
      and(
        gte(vacancies.firstSeenAt, new Date(now.getTime() - 90 * DAY)),
        isNotNull(vacancies.salaryCurrency),
        sql`similarity(lower(${vacancies.title}), lower(${title})) >= 0.45`,
        opts.city ? eq(vacancies.city, opts.city) : undefined,
        opts.excludeCompanyId ? sql`${vacancies.companyId} is distinct from ${opts.excludeCompanyId}` : undefined,
        opts.dropBrokenRanges
          ? sql`not coalesce(${vacancies.salaryMax} > 1000 * ${vacancies.salaryMin}, false)`
          : undefined,
      ),
    )
    .limit(500);
  const values = rows
    .map((r) => {
      const mid = r.min !== null && r.max !== null ? (r.min + r.max) / 2 : (r.max ?? r.min);
      return toMonthlyUzs(mid, r.currency, r.period, config.USD_UZS_RATE);
    })
    .filter((v): v is number => v !== null && v > 0)
    .sort((a, b) => a - b);
  if (values.length < (opts.minSample ?? 5)) return null;
  const at = (p: number) => values[Math.min(values.length - 1, Math.floor(p * (values.length - 1)))]!;
  return { sample: values.length, p25: at(0.25), median: at(0.5), p75: at(0.75) };
}

export async function compareOffers(userId: string, now = new Date()) {
  const [rows, prefs] = await Promise.all([
    db
      .select({ app: applications, title: vacancies.title, company: vacancies.company })
      .from(applications)
      .innerJoin(vacancies, eq(vacancies.id, applications.vacancyId))
      .where(and(eq(applications.userId, userId), eq(applications.status, "offer")))
      .orderBy(desc(applications.statusChangedAt)),
    db.query.preferences.findFirst({ where: eq(preferences.userId, userId) }),
  ]);
  const floor = prefs?.salaryMin ? toMonthlyUzs(prefs.salaryMin, prefs.salaryCurrency, prefs.salaryPeriod, config.USD_UZS_RATE) : null;
  const items = [];
  for (const { app, title, company } of rows) {
    const offer: OfferDetails | null = app.offer;
    const monthly = offer?.salary ? toMonthlyUzs(offer.salary, offer.currency, offer.period, config.USD_UZS_RATE) : null;
    const market = await marketFor(title, now);
    const points: MatchNote[] = [];
    if (monthly === null) points.push({ code: "ask_salary" });
    if (monthly !== null && floor !== null && monthly < floor) points.push({ code: "below_your_minimum", params: { minimum: floor } });
    if (monthly !== null && market) {
      if (monthly < market.p25) points.push({ code: "below_market", params: { target: market.median } });
      else if (monthly > market.p75) points.push({ code: "above_market" });
      else points.push({ code: "at_market" });
    }
    if (offer && offer.gross === null) points.push({ code: "ask_gross_or_net" });
    if (!offer?.startDate) points.push({ code: "ask_start_date" });
    points.push({ code: "get_in_writing" });
    items.push({ applicationId: app.id, title, company, offer, monthlyUzs: monthly, market, points });
  }
  // Best first, by monthly pay.
  items.sort((a, b) => (b.monthlyUzs ?? -1) - (a.monthlyUzs ?? -1));
  return { minimumMonthlyUzs: floor, items };
}

// ── Today ───────────────────────────────────────────────────────────────────

export async function today(userId: string, now = new Date()) {
  if (config.CANDIDATE_ASSESSMENT_MODE === "enabled") await ensureCatalogue(userId);
  const enabled = config.CANDIDATE_ASSESSMENT_MODE === "enabled";
  const excludedCode = enabled ? sql<string>`${matches.assessment}->'conflicts'->0->>'code'` : sql<string>`${matches.excludedBy}->>'code'`;
  const dayAgo = new Date(now.getTime() - DAY);
  const [user, [newVacancies], [newMatches], prepared, topMatches, attention, upcoming, last7, [unread], leftOut] = await Promise.all([
    db.query.users.findFirst({ where: eq(users.id, userId) }),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(vacancies)
      .where(and(gte(vacancies.firstSeenAt, dayAgo), visibleVacancy(userId))),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(matches)
      .innerJoin(vacancies, eq(vacancies.id, matches.vacancyId))
      .where(
        and(
          eq(matches.userId, userId),
          visibleVacancy(userId),
          enabled
            ? sql`${matches.assessment}->>'eligibility' = 'eligible' and (${matches.assessment}->>'rank')::int >= 20`
            : and(isNull(matches.excludedBy), gte(matches.score, 45)),
          gte(matches.createdAt, dayAgo),
        ),
      ),
    db
      .select({ app: applications, vacancy: vacancies, score: matches.score, reasons: matches.reasons, assessment: matches.assessment })
      .from(applications)
      .innerJoin(vacancies, eq(vacancies.id, applications.vacancyId))
      .leftJoin(matches, eq(matches.id, applications.matchId))
      .where(and(eq(applications.userId, userId), eq(applications.status, "prepared")))
      .orderBy(desc(matches.score), desc(applications.updatedAt))
      .limit(3),
    db
      .select({ match: matches, vacancy: vacancies })
      .from(matches)
      .innerJoin(vacancies, eq(vacancies.id, matches.vacancyId))
      .where(
        and(
          eq(matches.userId, userId),
          eq(matches.decision, "none"),
          config.CANDIDATE_ASSESSMENT_MODE === "enabled"
            ? sql`${matches.assessment}->>'eligibility' = 'eligible'`
            : isNull(matches.excludedBy),
          visibleVacancy(userId),
          eq(vacancies.status, "active"),
          sql`(${vacancies.expiresAt} is null or ${vacancies.expiresAt} > ${now.toISOString()}::timestamptz) and (${vacancies.deadline} is null or ${vacancies.deadline} > ${now.toISOString()}::timestamptz)`,
          config.CANDIDATE_ASSESSMENT_MODE === "enabled" ? sql`(${matches.assessment}->>'rank')::int >= 20` : gte(matches.score, 45),
        ),
      )
      .orderBy(enabled ? sql`(${matches.assessment}->>'rank')::int desc` : desc(matches.score), desc(matches.createdAt), desc(matches.id))
      .limit(3),
    db
      .select({ status: applications.status, n: sql<number>`count(*)::int` })
      .from(applications)
      .where(
        and(eq(applications.userId, userId), inArray(applications.status, ["prepared", "failed", "submission_unconfirmed", "approved"])),
      )
      .groupBy(applications.status),
    db
      .select()
      .from(interviews)
      .where(
        and(
          eq(interviews.userId, userId),
          eq(interviews.status, "scheduled"),
          gte(interviews.startsAt, new Date(now.getTime() - 3600_000)),
        ),
      )
      .orderBy(asc(interviews.startsAt))
      .limit(1),
    funnel(userId, new Date(now.getTime() - 7 * DAY), now),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(notifications)
      .where(and(eq(notifications.userId, userId), isNull(notifications.readAt))),
    db
      .select({ code: excludedCode, count: sql<number>`count(*)::int` })
      .from(matches)
      .innerJoin(vacancies, eq(vacancies.id, matches.vacancyId))
      .where(
        and(
          eq(matches.userId, userId),
          visibleVacancy(userId),
          gte(matches.createdAt, dayAgo),
          enabled ? sql`${matches.assessment}->>'eligibility' = 'excluded'` : isNotNull(matches.excludedBy),
        ),
      )
      .groupBy(excludedCode)
      .orderBy(desc(sql`count(*)`), asc(excludedCode)),
  ]);
  const counts = Object.fromEntries(attention.map((a) => [a.status, a.n]));
  const next = upcoming[0];
  const vacancyCard = (v: typeof vacancies.$inferSelect) => ({
    id: v.id,
    title: v.title,
    company: v.company,
    city: v.city,
    workFormat: v.workFormat,
    salaryMin: v.salaryMin,
    salaryMax: v.salaryMax,
    salaryCurrency: v.salaryCurrency,
    salaryPeriod: v.salaryPeriod,
  });
  return {
    name: user?.displayName ?? null,
    paused: user?.paused ?? false,
    overnight: { newVacancies: newVacancies?.n ?? 0, newMatches: newMatches?.n ?? 0, leftOut },
    prepared: prepared.map((p) => ({
      applicationId: p.app.id,
      channel: p.app.channel,
      language: p.app.language,
      answers: p.app.materials?.answers.length ?? 0,
      score: p.score,
      assessment: config.CANDIDATE_ASSESSMENT_MODE === "enabled" ? p.assessment : null,
      reasons: p.reasons ?? [],
      vacancy: vacancyCard(p.vacancy),
    })),
    topMatches: topMatches.map((m) => ({
      matchId: m.match.id,
      score: m.match.score,
      assessment: config.CANDIDATE_ASSESSMENT_MODE === "enabled" ? m.match.assessment : null,
      level: m.match.level,
      reasons: m.match.reasons,
      vacancy: vacancyCard(m.vacancy),
    })),
    needsYou: {
      toReview: counts.prepared ?? 0,
      scheduled: counts.approved ?? 0,
      failed: counts.failed ?? 0,
      unconfirmed: counts.submission_unconfirmed ?? 0,
    },
    nextInterview: next
      ? {
          id: next.id,
          title: next.title,
          company: next.company,
          startsAt: next.startsAt.toISOString(),
          format: next.format,
          durationMinutes: next.durationMinutes,
          practiced: next.prep?.questions.filter((q) => q.practice.length > 0).length ?? 0,
          questions: next.prep?.questions.length ?? 0,
        }
      : null,
    last7Days: last7,
    unreadNotifications: unread?.n ?? 0,
  };
}
