/**
 * "Who this reaches" for one posting (HIRING_PLAN.md H10 step 1), next to the front-page counts in `reach.ts`.
 *
 * - The posting's saved content (a draft or a live vacancy) is scored with `scoreMatch` against every active candidate
 *   (finished profile, not paused, not an admin, account active), using the profile `match-vacancy` uses. Nothing is
 *   written: no match rows, no alerts.
 * - A candidate fits at level `good` or better. Anyone a hard rule excludes (deal-breakers, the company's name on their
 *   blocked list, a salary floor above the vacancy's pay, format, city, schedule) does not count.
 * - `activeThisWeek`: of those who fit, people who used the app or decided on a vacancy in the last 7 days.
 * - Both numbers go through `coarse()`: rounded down, null below 10 (principle 7). While the platform has fewer than
 *   `REACH_MIN_PROFILES` active profiles, both are null.
 * - Bounded: a 10-minute cache per posting and content hash, at most 30 computations an hour per company, and a 3-second
 *   time budget after which the answer is null ("timeout").
 *
 * The raw pool (never returned to the employer) also feeds the daily diagnostics (`diagnostics.ts`).
 */
import { and, eq, gte, inArray } from "drizzle-orm";
import { setImmediate as yieldToRequests } from "node:timers/promises";
import { config } from "../../config.js";
import { db } from "../../db/client.js";
import { matches, sessions, users, type PostingContent } from "../../db/schema.js";
import { canonicalSkill } from "../../lib/skills.js";
import { normalize } from "../../lib/text.js";
import { cachedProfile } from "../matching/service.js";
import { scoreMatch, type VacancyForMatch } from "../matching/score.js";
import { vacancyValues } from "../vacancies/pipeline.js";
import { contentHash } from "./assistant/check.js";
import { toVacancy } from "./posting-content.js";
import { coarse, REACH_MIN_PROFILES } from "./reach.js";

/** Below this many people a reach number is hidden; at or above it, rounded down (principle 7). */
export const REACH_FLOOR = 10;
export const REACH_CACHE_MS = 10 * 60_000;
export const REACH_BUDGET_MS = 3_000;
/** Computations (cache misses) per company per hour. */
export const REACH_PER_HOUR = 30;
const WEEK_MS = 7 * 86_400_000;

export type ReachStatus = "ok" | "small_platform" | "timeout" | "incomplete";

/** What the scoring found, before rounding. Internal: only `coarse()` numbers leave the server. */
export type ReachPool = {
  /** Candidates scored (the active profiles). */
  profiles: number;
  /** Fit at level good or better, not excluded. */
  fits: number;
  /** Of those, active in the last 7 days. */
  active: number;
  /** Would fit if the vacancy asked for no languages (the pool `language_gate` looks at). */
  languagePool: number;
  /** For each required language, how many of `languagePool` list it. */
  languageListed: Record<string, number>;
};

export type ReachEstimate = { status: ReachStatus; fits: number | null; activeThisWeek: number | null; pool: ReachPool | null };

/** The posting's content as the vacancy row it would become, for scoring only. Null without a title. */
export function vacancyForReach(content: PostingContent, companyName: string): VacancyForMatch | null {
  const title = content.title?.trim();
  if (!title) return null;
  const { vacancy, rawText } = toVacancy(
    { ...content, title, description: content.description ?? "" },
    "00000000-0000-0000-0000-000000000000",
    companyName,
  );
  return { ...vacancyValues(vacancy, { postedAt: null, rawText, extractedBy: "employer" }), description: content.description ?? "" };
}

/** Active candidates the reach counts: finished profile, not paused, not an admin, account active. */
async function activeCandidateIds(): Promise<string[]> {
  const rows = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.role, "candidate"), eq(users.status, "active"), eq(users.onboardingStep, "done"), eq(users.paused, false)));
  return rows.map((r) => r.id);
}

/** Of the given people, those who used the app (a session) or decided on a vacancy in the last 7 days. */
async function activeSince(ids: string[], since: Date): Promise<number> {
  if (!ids.length) return 0;
  const active = new Set<string>();
  for (let i = 0; i < ids.length; i += 1000) {
    const chunk = ids.slice(i, i + 1000);
    const [used, decided] = await Promise.all([
      db
        .selectDistinct({ id: sessions.userId })
        .from(sessions)
        .where(and(inArray(sessions.userId, chunk), gte(sessions.lastUsedAt, since))),
      db
        .selectDistinct({ id: matches.userId })
        .from(matches)
        .where(and(inArray(matches.userId, chunk), gte(matches.decidedAt, since))),
    ]);
    for (const r of [...used, ...decided]) active.add(r.id);
  }
  return active.size;
}

const spokenKey = (language: string) => normalize(canonicalSkill(language));

/**
 * Scores the vacancy against every active candidate within the time budget. Null when the platform is too small or
 * the budget ran out. `now` and `deadline` are parameters so tests can make the budget run out.
 */
export async function reachPool(
  vacancy: VacancyForMatch,
  opts: { now?: Date; deadline?: number } = {},
): Promise<{ status: Exclude<ReachStatus, "incomplete">; pool: ReachPool | null }> {
  const now = opts.now ?? new Date();
  const deadline = opts.deadline ?? Date.now() + REACH_BUDGET_MS;
  const ids = await activeCandidateIds();
  if (ids.length < REACH_MIN_PROFILES) return { status: "small_platform", pool: null };
  const required = [...new Set(vacancy.languagesRequired.map(canonicalSkill))];
  const withoutLanguages = { ...vacancy, languagesRequired: [] };
  const fitIds: string[] = [];
  let languagePool = 0;
  const languageListed: Record<string, number> = Object.fromEntries(required.map((l) => [l, 0]));
  let sliceStarted = Date.now();
  for (const id of ids) {
    if (Date.now() > deadline) return { status: "timeout", pool: null };
    const profile = await cachedProfile(id);
    const result = scoreMatch(profile, vacancy, config.USD_UZS_RATE);
    if (result.excludedBy === null && (result.level === "strong" || result.level === "good")) fitIds.push(id);
    if (required.length) {
      const open = scoreMatch(profile, withoutLanguages, config.USD_UZS_RATE);
      if (open.excludedBy === null && (open.level === "strong" || open.level === "good")) {
        languagePool++;
        const spoken = new Set(profile.languages.map(spokenKey));
        for (const language of required) if (spoken.has(spokenKey(language))) languageListed[language]!++;
      }
    }
    // The API and workers can share a process: keep this loop from holding the event loop.
    if (Date.now() - sliceStarted >= 20) {
      await yieldToRequests();
      sliceStarted = Date.now();
    }
  }
  const active = await activeSince(fitIds, new Date(now.getTime() - WEEK_MS));
  return { status: "ok", pool: { profiles: ids.length, fits: fitIds.length, active, languagePool, languageListed } };
}

const cache = new Map<string, { at: number; value: ReachEstimate }>();

/** Tests change the data between requests; production relies on the 10-minute expiry. */
export function forgetPostingReach(): void {
  cache.clear();
}

/**
 * The estimate for one posting's saved content, cached for 10 minutes per content hash. `onCompute` runs only on a
 * cache miss, before the work (the per-company quota).
 */
export async function postingReach(
  posting: { id: string; content: PostingContent },
  company: { name: string; market: string },
  opts: { onCompute?: () => void; now?: Date; deadline?: number } = {},
): Promise<ReachEstimate> {
  const key = `${posting.id}:${contentHash(posting.content)}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < REACH_CACHE_MS) return hit.value;
  const vacancy = vacancyForReach(posting.content, company.name);
  if (!vacancy) return { status: "incomplete", fits: null, activeThisWeek: null, pool: null };
  opts.onCompute?.();
  // Accounts carry no market; every candidate is in Uzbekistan today, so other markets have no audience yet.
  const found = company.market === "uz" ? await reachPool(vacancy, opts) : { status: "small_platform" as const, pool: null };
  const value: ReachEstimate = {
    status: found.status,
    fits: found.pool ? coarse(found.pool.fits, REACH_FLOOR) : null,
    activeThisWeek: found.pool ? coarse(found.pool.active, REACH_FLOOR) : null,
    pool: found.pool,
  };
  // A timeout is not cached: the next request may be quicker.
  if (found.status !== "timeout") cache.set(key, { at: Date.now(), value });
  if (cache.size > 2000) cache.delete(cache.keys().next().value!);
  return value;
}
