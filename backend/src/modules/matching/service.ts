/**
 * Builds candidate profiles from the database and stores match results.
 * Confirmed facts support claims; suggested facts remain tentative discovery signals.
 * The legacy score is retained for existing sending thresholds, separately from the new assessment.
 */
import { and, desc, eq, gt, inArray, ne, sql, getTableColumns } from "drizzle-orm";
import { performance } from "node:perf_hooks";
import { setImmediate as yieldToRequests } from "node:timers/promises";
import { config } from "../../config.js";
import { db } from "../../db/client.js";
import { assistantSettings, facts, matches, preferences, users, vacancies } from "../../db/schema.js";
import { canonicalSkill, findSkills, SPOKEN_LANGUAGES } from "../../lib/skills.js";
import { scoreMatch, type CandidateProfile, type MatchResult } from "./score.js";
import { assessCandidate, forgetAssessmentCandidate, type AssessmentCandidate, type Assessment } from "./assessment.js";
import { visibleVacancy } from "../vacancies/visibility.js";
import { canonicalRole } from "../../lib/roles.js";
import { normalize } from "../../lib/text.js";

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
 * the candidate's profile changes (profile writes invalidate immediately), so staleness is bounded by
 * PROFILE_CACHE_MS only for Apply/Skip feedback.
 */
const PROFILE_CACHE_MS = 5 * 60_000;
const profileCache = new Map<string, { profile: AssessmentCandidate; at: number }>();

export function invalidateProfile(userId: string) {
  profileCache.delete(userId);
  forgetAssessmentCandidate(userId);
}

/** The profile `match-vacancy` scores with, from the same short-lived cache (HIRING_PLAN.md H10 reach uses it too). */
export async function cachedProfile(userId: string): Promise<AssessmentCandidate> {
  const hit = profileCache.get(userId);
  if (hit && Date.now() - hit.at < PROFILE_CACHE_MS) return hit.profile;
  const profile = await buildProfile(userId);
  profileCache.set(userId, { profile, at: Date.now() });
  if (profileCache.size > 50_000) profileCache.delete(profileCache.keys().next().value!);
  return profile;
}

export async function buildProfile(userId: string): Promise<AssessmentCandidate> {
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

  const confirmed = factRows.filter((f) => f.status === "confirmed");
  const experience = confirmed.filter((f) => f.kind === "experience");
  const skills = new Set<string>();
  const languages = new Set<string>();
  for (const f of confirmed) {
    if (f.kind === "skill") skills.add(canonicalSkill(String(f.data.name ?? f.text)));
    if (f.kind === "language") languages.add(canonicalSkill(String(f.data.language ?? f.text)));
    if (f.kind === "experience" || f.kind === "certificate" || f.kind === "summary") for (const s of findSkills(f.text)) skills.add(s);
  }
  for (const s of skills) if (SPOKEN_LANGUAGES.has(s)) languages.add(s);

  const summaryYears = confirmed.find((f) => f.kind === "summary" && typeof f.data.totalYears === "number")?.data.totalYears as
    number | undefined;
  return {
    accountId: userId,
    confirmedFactCount: confirmed.filter((f) => !["contact", "location"].includes(f.kind)).length,
    evidence: confirmed
      .filter((f) => !["contact", "location"].includes(f.kind))
      .map((f) => ({
        id: f.id,
        kind: f.kind,
        text: [f.text, f.data.description, ...(Array.isArray(f.data.bullets) ? f.data.bullets : [])]
          .filter((s) => typeof s === "string")
          .join("\n"),
      })),
    tentativeTexts: factRows.filter((f) => f.status === "suggested" && !["contact", "location"].includes(f.kind)).map((f) => f.text),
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

function toPrefs(p: Prefs): AssessmentCandidate["preferences"] {
  return {
    salaryMin: p.salaryMin,
    salaryCurrency: p.salaryCurrency,
    salaryPeriod: p.salaryPeriod,
    salaryGross: p.salaryGross,
    hardRules: p.hardRules,
    locations: p.locations,
    workFormats: p.workFormats,
    schedules: p.schedules,
    dealBreakers: p.dealBreakers,
    blockedCompanies: p.blockedCompanies,
  };
}

export async function saveMatch(
  userId: string,
  vacancyId: string,
  r: MatchResult,
  assessment: Assessment | null = null,
): Promise<{ id: string; isNew: boolean }> {
  const [row] = await db
    .insert(matches)
    .values({
      userId,
      vacancyId,
      assessment,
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
        assessment,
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

/** Candidates who finished onboarding. Suspended accounts are not matched or alerted. */
async function activeCandidates() {
  return db
    .select({ id: users.id })
    .from(users)
    .where(sql`${users.status} = 'active' and (${users.onboardingStep} = 'done' or ${users.discoveryReady} = true)`);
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
    if (
      !(
        await db
          .select({ id: vacancies.id })
          .from(vacancies)
          .where(and(eq(vacancies.id, vacancyId), visibleVacancy(userId)))
          .limit(1)
      ).length
    )
      continue;
    const profile = await cachedProfile(userId);
    const result = scoreMatch(profile, vacancy, config.USD_UZS_RATE);
    const assessment = config.CANDIDATE_ASSESSMENT_MODE === "legacy" ? null : assessCandidate(profile, vacancy);
    const saved = await saveMatch(userId, vacancyId, result, assessment);
    if (saved.isNew && result.excludedBy === null) {
      alerts.push(saved.id);
      if (withAutopilot.has(userId)) autopilot.push(saved.id);
    }
  }
  return { alerts, autopilot };
}

/** Re-scores all visible active vacancies, or an explicitly bounded window/seed. */
export async function matchUser(
  userId: string,
  days?: number,
  options: {
    limit?: number;
    onlyMissing?: boolean;
    writeBatch?: (persist: (connection: Pick<typeof db, "insert">) => Promise<void>, stored: number) => Promise<void>;
  } = {},
): Promise<number> {
  invalidateProfile(userId);
  const profile = await cachedProfile(userId);
  const until = new Date();
  // Importers can stamp rows with an app clock ahead of PostgreSQL. Bound by stored data,
  // rather than silently dropping those active jobs until the database clock catches up.
  const [boundary] = await db
    .select({ at: sql<string>`${vacancies.lastSeenAt}::text` })
    .from(vacancies)
    .where(and(eq(vacancies.status, "active"), visibleVacancy(userId)))
    .orderBy(desc(vacancies.lastSeenAt))
    .limit(1);
  if (!boundary) return 0;
  const since = days === undefined ? null : new Date(until.getTime() - days * 86_400_000);
  let stored = 0;
  // Keyset batches preserve coverage beyond the old newest-2,000 cutoff without loading the catalogue at once.
  let cursor: { id: string; at: string } | undefined;
  while (options.limit === undefined || stored < options.limit) {
    const recent: (VacancyRow & { pageCursor: string })[] = await db
      // Preserve PostgreSQL microseconds in the cursor; JavaScript Date truncates them.
      .select({ ...getTableColumns(vacancies), pageCursor: sql<string>`${vacancies.lastSeenAt}::text` })
      .from(vacancies)
      .where(
        and(
          eq(vacancies.status, "active"),
          visibleVacancy(userId),
          options.onlyMissing
            ? sql`not exists (select 1 from matches existing where existing.user_id = ${userId}::uuid and existing.vacancy_id = ${vacancies.id})`
            : undefined,
          since ? gt(vacancies.lastSeenAt, since) : undefined,
          sql`${vacancies.lastSeenAt} <= ${boundary.at}::timestamptz`,
          cursor ? sql`(${vacancies.lastSeenAt},${vacancies.id}) < (${cursor.at}::timestamptz,${cursor.id}::uuid)` : undefined,
        ),
      )
      .orderBy(desc(vacancies.lastSeenAt), desc(vacancies.id))
      .limit(Math.min(250, options.limit === undefined ? 250 : options.limit - stored));
    if (!recent.length) break;
    const missingSearch = recent.filter((v) => !v.discoveryText);
    if (missingSearch.length) {
      const values = sql.join(
        missingSearch.map(
          (v) =>
            sql`(${v.id}::uuid, ${normalize([canonicalRole(v.title), v.title, v.company, v.city, ...v.skills.map(canonicalSkill), ...v.requirements, ...v.responsibilities, v.description].join(" "))})`,
        ),
        sql`, `,
      );
      await db.execute(sql`update vacancies as v set discovery_text = s.body from (values ${values}) as s(id, body) where v.id = s.id`);
    }
    const batch: Array<typeof matches.$inferInsert> = [];
    let sliceStarted = performance.now();
    for (const v of recent) {
      const result = scoreMatch(profile, v, config.USD_UZS_RATE);
      const assessment = config.CANDIDATE_ASSESSMENT_MODE === "legacy" ? null : assessCandidate(profile, v);
      batch.push({ userId, vacancyId: v.id, ...result, assessment });
      stored++;
      // API and workers can share a process. Keep catalogue work from monopolizing its event loop.
      if (performance.now() - sliceStarted >= 20) {
        await yieldToRequests();
        sliceStarted = performance.now();
      }
    }
    const persist = async (connection: Pick<typeof db, "insert">) => {
      const insertion = connection.insert(matches).values(batch);
      // A bounded seed must never overwrite results that a full worker stored in the meantime.
      if (options.onlyMissing) {
        await insertion.onConflictDoNothing({ target: [matches.userId, matches.vacancyId] });
        return;
      }
      await insertion.onConflictDoUpdate({
        target: [matches.userId, matches.vacancyId],
        set: {
          score: sql`excluded.score`,
          level: sql`excluded.level`,
          reasons: sql`excluded.reasons`,
          gaps: sql`excluded.gaps`,
          unknowns: sql`excluded.unknowns`,
          excludedBy: sql`excluded.excluded_by`,
          assessment: sql`excluded.assessment`,
          updatedAt: new Date(),
        },
      });
    };
    if (options.writeBatch) await options.writeBatch(persist, stored);
    else await persist(db);
    const last = recent[recent.length - 1]!;
    cursor = { id: last.id, at: last.pageCursor };
    if (recent.length < 250) break;
  }
  return stored;
}
