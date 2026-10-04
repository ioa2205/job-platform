/**
 * Match scoring. Pure function: no database, no AI, fully deterministic and unit-tested.
 *
 * 1. Hard filters (deal-breakers) remove a job entirely; the reason is kept in `excludedBy`.
 * 2. The rest is scored 0–100 from role, skills, experience, salary and language fit.
 * 3. Reasons, gaps and unknowns are codes with parameters; screens render them in the candidate's language.
 *    Unknown information is reported as unknown, never guessed.
 */
import type { MatchNote, Schedule, SalaryPeriod, Currency, WorkFormat, VacancyFlag } from "../../db/schema.js";
import { canonicalCity } from "../../lib/geo.js";
import { toMonthlyUzs } from "../../lib/salary.js";
import { SCAM_HIDE_THRESHOLD } from "../../lib/scam.js";
import { canonicalSkill } from "../../lib/skills.js";
import { normalize, tokens, trigramSimilarity } from "../../lib/text.js";
import { canonicalRole } from "../../lib/roles.js";

export type CandidateProfile = {
  targetRoles: string[];
  pastTitles: string[];
  skills: string[];
  languages: string[];
  experienceYears: number | null;
  preferences: {
    salaryMin: number | null;
    salaryCurrency: Currency;
    salaryPeriod: SalaryPeriod;
    locations: string[];
    workFormats: WorkFormat[];
    schedules: Schedule[];
    dealBreakers: string[];
    blockedCompanies: string[];
  };
  feedback: { appliedTitles: string[]; skippedRoleTitles: string[] };
};

export type VacancyForMatch = {
  title: string;
  company: string | null;
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: Currency | null;
  salaryPeriod: SalaryPeriod | null;
  salaryNegotiable: boolean;
  city: string | null;
  workFormat: WorkFormat | null;
  schedule: Schedule | null;
  experienceYearsMin: number | null;
  requirements: string[];
  responsibilities: string[];
  skills: string[];
  languagesRequired: string[];
  description: string;
  flags: VacancyFlag[];
  scamScore: number;
};

export type MatchLevel = "strong" | "good" | "possible" | "low";

export type MatchResult = {
  score: number;
  level: MatchLevel;
  reasons: MatchNote[];
  gaps: MatchNote[];
  unknowns: MatchNote[];
  excludedBy: MatchNote | null;
};

export const LEVEL_THRESHOLDS = { strong: 75, good: 60, possible: 45 } as const;

export function levelFor(score: number): MatchLevel {
  if (score >= LEVEL_THRESHOLDS.strong) return "strong";
  if (score >= LEVEL_THRESHOLDS.good) return "good";
  if (score >= LEVEL_THRESHOLDS.possible) return "possible";
  return "low";
}

function roleSimilarity(title: string, role: string): number {
  const aTitle = canonicalRole(title);
  const bRole = canonicalRole(role);
  const tri = Math.max(trigramSimilarity(title, role), trigramSimilarity(aTitle, bRole));
  const a = new Set(tokens(aTitle));
  const b = tokens(bRole);
  const overlap = b.length ? b.filter((t) => a.has(t)).length / b.length : 0;
  return Math.max(tri, overlap);
}

function containsPhrase(haystack: string, phrase: string): boolean {
  const p = normalize(phrase);
  if (!p) return false;
  return new RegExp(`(^|\\s)${p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=$|\\s)`).test(haystack);
}

export function scoreMatch(c: CandidateProfile, v: VacancyForMatch, usdUzsRate: number): MatchResult {
  const reasons: MatchNote[] = [];
  const gaps: MatchNote[] = [];
  const unknowns: MatchNote[] = [];
  const exclude = (note: MatchNote): MatchResult => ({ score: 0, level: "low", reasons: [], gaps: [], unknowns: [], excludedBy: note });
  const p = c.preferences;

  // ── Hard filters ──────────────────────────────────────────────────────────
  if (v.scamScore >= SCAM_HIDE_THRESHOLD) return exclude({ code: "likely_scam" });

  if (v.company) {
    const company = normalize(v.company);
    const blocked = p.blockedCompanies.find((b) => normalize(b) && (company.includes(normalize(b)) || normalize(b).includes(company)));
    if (blocked) return exclude({ code: "blocked_company", params: { company: v.company } });
  }

  const fullText = normalize([v.title, ...v.requirements, ...v.responsibilities, v.description].join(" "));
  const breaker = p.dealBreakers.find((d) => containsPhrase(fullText, d));
  if (breaker) return exclude({ code: "deal_breaker", params: { word: breaker } });

  const floor = toMonthlyUzs(p.salaryMin, p.salaryCurrency, p.salaryPeriod, usdUzsRate);
  const vacancyTop = toMonthlyUzs(v.salaryMax ?? null, v.salaryCurrency, v.salaryPeriod, usdUzsRate);
  const vacancyFrom = toMonthlyUzs(v.salaryMin ?? null, v.salaryCurrency, v.salaryPeriod, usdUzsRate);
  if (floor !== null && vacancyTop !== null && vacancyTop < floor) return exclude({ code: "salary_below_floor" });

  if (p.workFormats.length && v.workFormat && !p.workFormats.includes(v.workFormat)) {
    return exclude({ code: "format_mismatch", params: { format: v.workFormat } });
  }
  const wantsRemote = p.workFormats.includes("remote");
  if (p.locations.length && v.city && v.workFormat !== "remote") {
    const wanted = p.locations.map((l) => canonicalCity(l));
    if (!wanted.includes(v.city)) return exclude({ code: "city_mismatch", params: { city: v.city } });
  }
  if (p.schedules.length && v.schedule && !p.schedules.includes(v.schedule)) {
    return exclude({ code: "schedule_mismatch", params: { schedule: v.schedule } });
  }

  // ── Role fit (0–40) ───────────────────────────────────────────────────────
  let role = 20;
  const roles = c.targetRoles.length ? c.targetRoles : c.pastTitles;
  if (roles.length) {
    let best = 0;
    let bestRole = "";
    for (const r of roles) {
      const s = roleSimilarity(v.title, r);
      if (s > best) [best, bestRole] = [s, r];
    }
    role = Math.round(40 * Math.min(1, best / 0.6));
    if (best >= 0.45) reasons.push({ code: "role_match", params: { role: bestRole } });
  } else {
    unknowns.push({ code: "target_role_unknown" });
  }

  // ── Skills fit (0–30) ─────────────────────────────────────────────────────
  let skills = 15;
  const have = new Set(c.skills.map((s) => normalize(canonicalSkill(s))));
  const wanted = [...new Set(v.skills.map((s) => canonicalSkill(s)))];
  if (wanted.length) {
    const matched = wanted.filter((s) => have.has(normalize(s)));
    const missing = wanted.filter((s) => !have.has(normalize(s)));
    skills = Math.round(30 * (matched.length / wanted.length));
    if (matched.length) reasons.push({ code: "skills_match", params: { skills: matched.slice(0, 4).join(", "), count: matched.length } });
    if (missing.length) gaps.push({ code: "skills_missing", params: { skills: missing.slice(0, 4).join(", "), count: missing.length } });
  } else {
    unknowns.push({ code: "skills_not_listed" });
  }

  // ── Experience (0–15) ─────────────────────────────────────────────────────
  let experience = 10;
  if (v.experienceYearsMin === null) {
    unknowns.push({ code: "experience_not_stated" });
  } else if (v.experienceYearsMin === 0) {
    experience = 15;
    reasons.push({ code: "no_experience_needed" });
  } else if (c.experienceYears === null) {
    experience = 7;
    unknowns.push({ code: "your_experience_unknown" });
  } else if (c.experienceYears >= v.experienceYearsMin) {
    experience = 15;
    reasons.push({ code: "experience_ok", params: { required: v.experienceYearsMin, have: round1(c.experienceYears) } });
  } else if (c.experienceYears + 1 >= v.experienceYearsMin) {
    experience = 8;
    gaps.push({ code: "experience_short", params: { required: v.experienceYearsMin, have: round1(c.experienceYears) } });
  } else {
    experience = 0;
    gaps.push({ code: "experience_short", params: { required: v.experienceYearsMin, have: round1(c.experienceYears) } });
  }

  // ── Salary (0–10) ─────────────────────────────────────────────────────────
  let salary = 5;
  if (vacancyTop === null && vacancyFrom === null) {
    unknowns.push({ code: v.salaryNegotiable ? "salary_negotiable" : "salary_not_stated" });
  } else if (floor === null) {
    salary = 7;
  } else if ((vacancyTop ?? vacancyFrom!) >= floor) {
    salary = 10;
    reasons.push({ code: "salary_ok" });
  } else {
    // Only "from X" is known and X is below the floor: it may still reach it.
    salary = 4;
    gaps.push({ code: "salary_may_be_low" });
  }

  // ── Languages (0–5) ───────────────────────────────────────────────────────
  let language = 5;
  const spoken = new Set(c.languages.map((l) => normalize(canonicalSkill(l))));
  const missingLanguages = v.languagesRequired.filter((l) => !spoken.has(normalize(canonicalSkill(l))));
  if (missingLanguages.length) {
    language = 0;
    gaps.push({ code: "language_missing", params: { languages: missingLanguages.join(", ") } });
  }

  // ── Location notes ────────────────────────────────────────────────────────
  if (v.workFormat === "remote") reasons.push({ code: "remote" });
  else if (v.city && p.locations.length) reasons.push({ code: "city_match", params: { city: v.city } });
  else if (!v.city && !wantsRemote) unknowns.push({ code: "location_not_stated" });

  // ── Learning from Apply / Skip ────────────────────────────────────────────
  let adjust = 0;
  if (c.feedback.skippedRoleTitles.some((t) => roleSimilarity(v.title, t) >= 0.7)) adjust -= 15;
  if (c.feedback.appliedTitles.some((t) => roleSimilarity(v.title, t) >= 0.7)) adjust += 5;

  const score = Math.max(0, Math.min(100, role + skills + experience + salary + language + adjust));
  return { score, level: levelFor(score), reasons, gaps, unknowns, excludedBy: null };
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
