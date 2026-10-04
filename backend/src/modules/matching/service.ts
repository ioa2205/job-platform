/**
 * Builds candidate profiles from the database and stores match results.
 * Matching uses confirmed and suggested facts (not rejected ones); application materials (M2)
 * will use confirmed facts only.
 */
import { and, desc, eq, gt, inArray, ne, lte, sql, getTableColumns } from "drizzle-orm";
import { config } from "../../config.js";
import { db } from "../../db/client.js";
import { assistantSettings, facts, matches, preferences, users, vacancies } from "../../db/schema.js";
import { canonicalSkill, findSkills, SPOKEN_LANGUAGES } from "../../lib/skills.js";
import { scoreMatch, type CandidateProfile, type MatchResult } from "./score.js";

type Prefs = typeof preferences.$inferSelect;
type VacancyRow = typeof vacancies.$inferSelect;

const DEFAULT_PREFS: CandidateProfile["preferences"] = {
  salaryMin: null,
  salaryCurrency: "UZS",
  salaryPeriod: "month",
  locations: [],
  workFormats: [],
  schedules: [],
  dealBreakers: [],
  blockedCompanies: [],
};

/** Parses "2021-03" / "2021" / "present" into a month index. */
function monthIndex(value: unknown, fallbackNow: boolean): number | null {
  if (typeof value !== "string" || !value) return fallbackNow ? monthIndexOf(new Date()) : null;
  if (/present|hozir|nastoyash|current/i.test(value)) return monthIndexOf(new Date());
  const m = value.match(/^(\d{4})(?:-(\d{1,2}))?/);
  if (!m) return null;
  return Number(m[1]) * 12 + (m[2] ? Number(m[2]) - 1 : 0);
}

function monthIndexOf(d: Date): number {
  return d.getFullYear() * 12 + d.getMonth();
}

/** Total years of experience, counting overlapping jobs once. */
export function experienceYears(experience: Array<Record<string, unknown>>): number | null {
  const ranges: Array<[number, number]> = [];
  for (const e of experience) {
    const start = monthIndex(e.start, false);
    const end = monthIndex(e.end, e.current === true || e.end == null);
    if (start !== null && end !== null && end >= start) ranges.push([start, end + 1]);
  }
  if (!ranges.length) return null;
  ranges.sort((a, b) => a[0] - b[0]);
  let total = 0;
  let [curStart, curEnd] = ranges[0]!;
  for (const [s, e] of ranges.slice(1)) {
    if (s <= curEnd) curEnd = Math.max(curEnd, e);
    else {
      total += curEnd - curStart;
      [curStart, curEnd] = [s, e];
    }
  }
  total += curEnd - curStart;
  return Math.round((total / 12) * 10) / 10;
}

/**
 * Short-lived profile cache for scoring one new vacancy against every candidate. Entries are dropped when
 * the candidate's profile changes (match-user runs after every profile edit), so staleness is bounded by
 * PROFILE_CACHE_MS only for Apply/Skip feedback.
 */
const PROFILE_CACHE_MS = 5 * 60_000;
const profileCache = new Map<string, { profile: CandidateProfile; at: number }>();

export function invalidateProfile(userId: string) {
  profileCache.delete(userId);
}

async function cachedProfile(userId: string): Promise<CandidateProfile> {
  const hit = profileCache.get(userId);
  if (hit && Date.now() - hit.at < PROFILE_CACHE_MS) return hit.profile;
  const profile = await buildProfile(userId);
  profileCache.set(userId, { profile, at: Date.now() });
  if (profileCache.size > 50_000) profileCache.delete(profileCache.keys().next().value!);
  return profile;
}

export async function buildProfile(userId: string): Promise<CandidateProfile> {
  const [factRows, prefs, decided] = await Promise.all([
    db
      .select()
      .from(facts)
      .where(and(eq(facts.userId, userId), ne(facts.status, "rejected"))),
    db.query.preferences.findFirst({ where: eq(preferences.userId, userId) }),
    db
      .select({ title: vacancies.title, decision: matches.decision, skipReason: matches.skipReason })
      .from(matches)
      .innerJoin(vacancies, eq(vacancies.id, matches.vacancyId))
      .where(and(eq(matches.userId, userId), inArray(matches.decision, ["apply", "skip"])))
      .orderBy(desc(matches.decidedAt))
      .limit(200),
  ]);

  const experience = factRows.filter((f) => f.kind === "experience");
  const skills = new Set<string>();
  const languages = new Set<string>();
  for (const f of factRows) {
    if (f.kind === "skill") skills.add(canonicalSkill(String(f.data.name ?? f.text)));
    if (f.kind === "language") languages.add(canonicalSkill(String(f.data.language ?? f.text)));
    if (f.kind === "experience" || f.kind === "certificate" || f.kind === "summary") for (const s of findSkills(f.text)) skills.add(s);
  }
  for (const s of skills) if (SPOKEN_LANGUAGES.has(s)) languages.add(s);

  const summaryYears = factRows.find((f) => f.kind === "summary" && typeof f.data.totalYears === "number")?.data.totalYears as
    number | undefined;
  return {
    targetRoles: prefs?.targetRoles ?? [],
    pastTitles: experience.map((f) => String(f.data.title ?? "")).filter(Boolean),
    skills: [...skills],
    languages: [...languages],
    experienceYears: experienceYears(experience.map((f) => f.data)) ?? summaryYears ?? null,
    preferences: prefs ? toPrefs(prefs) : DEFAULT_PREFS,
    feedback: {
      appliedTitles: decided.filter((d) => d.decision === "apply").map((d) => d.title),
      skippedRoleTitles: decided.filter((d) => d.decision === "skip" && d.skipReason === "role").map((d) => d.title),
    },
  };
}

function toPrefs(p: Prefs): CandidateProfile["preferences"] {
  return {
    salaryMin: p.salaryMin,
    salaryCurrency: p.salaryCurrency,
    salaryPeriod: p.salaryPeriod,
    locations: p.locations,
    workFormats: p.workFormats,
    schedules: p.schedules,
    dealBreakers: p.dealBreakers,
    blockedCompanies: p.blockedCompanies,
  };
}

async function saveMatch(userId: string, vacancyId: string, r: MatchResult): Promise<{ id: string; isNew: boolean }> {
  const [row] = await db
    .insert(matches)
    .values({
      userId,
      vacancyId,
      score: r.score,
      level: r.level,
      reasons: r.reasons,
      gaps: r.gaps,
      unknowns: r.unknowns,
      excludedBy: r.excludedBy,
    })
    .onConflictDoUpdate({
      target: [matches.userId, matches.vacancyId],
      set: {
        score: r.score,
        level: r.level,
        reasons: r.reasons,
        gaps: r.gaps,
        unknowns: r.unknowns,
        excludedBy: r.excludedBy,
        updatedAt: new Date(),
      },
    })
    .returning({ id: matches.id, createdAt: matches.createdAt, updatedAt: matches.updatedAt });
  return { id: row!.id, isNew: row!.createdAt.getTime() === row!.updatedAt.getTime() };
}

/** Candidates who finished onboarding. */
async function activeCandidates() {
  return db.select({ id: users.id }).from(users).where(eq(users.onboardingStep, "done"));
}

/** Candidates with Autopilot (level 3) chosen on at least one channel. */
async function autopilotUsers(): Promise<Set<string>> {
  const rows = await db
    .select({ userId: assistantSettings.userId })
    .from(assistantSettings)
    .where(sql`exists (select 1 from jsonb_each_text(${assistantSettings.levels}) where value = '3')`);
  return new Set(rows.map((r) => r.userId));
}

/**
 * Scores one new vacancy for every candidate. Returns new matches that deserve an instant alert, and those
 * Autopilot should consider.
 */
export async function matchVacancy(vacancyId: string): Promise<{ alerts: string[]; autopilot: string[] }> {
  const vacancy = await db.query.vacancies.findFirst({ where: eq(vacancies.id, vacancyId) });
  if (!vacancy || vacancy.status !== "active") return { alerts: [], autopilot: [] };
  const alerts: string[] = [];
  const autopilot: string[] = [];
  const withAutopilot = await autopilotUsers();
  for (const { id: userId } of await activeCandidates()) {
    const profile = await cachedProfile(userId);
    const result = scoreMatch(profile, vacancy, config.USD_UZS_RATE);
    if (result.excludedBy === null && result.level === "low") continue; // not worth storing
    const saved = await saveMatch(userId, vacancyId, result);
    if (saved.isNew && result.excludedBy === null) {
      alerts.push(saved.id);
      if (withAutopilot.has(userId)) autopilot.push(saved.id);
    }
  }
  return { alerts, autopilot };
}

/** Re-scores recent vacancies for one candidate (after onboarding or a preference change). */
export async function matchUser(userId: string, days = 30): Promise<number> {
  invalidateProfile(userId);
  const profile = await cachedProfile(userId);
  const until = new Date();
  const since = new Date(until.getTime() - days * 86_400_000);
  let stored = 0;
  // Keyset batches preserve coverage beyond the old newest-2,000 cutoff without loading the catalogue at once.
  let cursor: { id: string; at: string } | undefined;
  while (true) {
    const recent: (VacancyRow & { pageCursor: string })[] = await db
      // Preserve PostgreSQL microseconds in the cursor; JavaScript Date truncates them.
      .select({ ...getTableColumns(vacancies), pageCursor: sql<string>`${vacancies.lastSeenAt}::text` })
      .from(vacancies)
      .where(
        and(
          eq(vacancies.status, "active"),
          gt(vacancies.lastSeenAt, since),
          lte(vacancies.lastSeenAt, until),
          cursor ? sql`(${vacancies.lastSeenAt},${vacancies.id}) < (${cursor.at}::timestamptz,${cursor.id}::uuid)` : undefined,
        ),
      )
      .orderBy(desc(vacancies.lastSeenAt), desc(vacancies.id))
      .limit(250);
    if (!recent.length) break;
    for (const v of recent) {
      const result = scoreMatch(profile, v, config.USD_UZS_RATE);
      if (result.excludedBy === null && result.level === "low") {
        // Remove a stale undecided match that no longer qualifies.
        await db.delete(matches).where(and(eq(matches.userId, userId), eq(matches.vacancyId, v.id), eq(matches.decision, "none")));
        continue;
      }
      await saveMatch(userId, v.id, result);
      stored++;
    }
    const last = recent[recent.length - 1]!;
    cursor = { id: last.id, at: last.pageCursor };
    if (recent.length < 250) break;
  }
  return stored;
}
