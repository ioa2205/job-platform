import { createHash } from "node:crypto";
import type { ApplyMethod, MatchNote } from "../../db/schema.js";
import { canonicalCity } from "../../lib/geo.js";
import { canonicalRole } from "../../lib/roles.js";
import { canonicalSkill } from "../../lib/skills.js";
import { normalize } from "../../lib/text.js";
import { SCAM_HIDE_THRESHOLD } from "../../lib/scam.js";
import type { CandidateProfile, VacancyForMatch } from "./score.js";
import { ACTIVITIES, DICTIONARY_VERSION, phraseIn, positiveClauses, relatedRole, roleAffinity, signals } from "./signals.js";

export const ASSESSMENT_VERSION = "candidate-assessment-1";
export type HardRules = {
  salary?: boolean;
  location?: boolean;
  workFormat?: boolean;
  schedule?: boolean;
  noNightShifts?: boolean;
  literalExclusions?: string[];
};
export type AssessmentCandidate = CandidateProfile & {
  accountId?: string;
  evidence?: Array<{ id: string; text: string; kind: string }>;
  tentativeTexts?: string[];
  confirmedFactCount?: number;
  // Send-only constraint. Keep it separate so it cannot rewrite or weaken discovery preferences.
  automationSalaryMin?: number | null;
  preferences: CandidateProfile["preferences"] & { hardRules?: HardRules | null; salaryGross?: boolean | null };
};
export type AssessmentVacancy = VacancyForMatch & {
  salaryGross?: boolean | null;
  applyMethods?: ApplyMethod[];
  status?: string;
  deadline?: Date | null;
  expiresAt?: Date | null;
};

/** Sending may have an additional saved floor; apply it only to this readiness calculation. */
export function withAutomationFloor(candidate: AssessmentCandidate, floor: number | null): AssessmentCandidate {
  return { ...candidate, automationSalaryMin: floor };
}
export type Assessment = {
  policyVersion: string;
  dictionaryVersion: string;
  candidateVersion: string;
  vacancyVersion: string;
  eligibility: "eligible" | "excluded";
  fit: "strong" | "good" | "possible" | "insufficient";
  confidence: "limited" | "moderate" | "supported";
  readiness: "ready" | "clarify" | "handoff" | "unavailable";
  rank: number;
  alignment: number | null;
  reasons: MatchNote[];
  uncertainties: MatchNote[];
  conflicts: MatchNote[];
  evidence: Array<{ factId: string; candidateText: string; vacancyText: string; kind: "skill" | "activity" }>;
  nextAction: "review" | "add_facts" | "check_conditions" | "open_source";
};

const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 24);
const vacancyCache = new Map<string, ReturnType<typeof signals>>();
const candidateCache = new Map<string, ReturnType<typeof signals>>();
export function forgetAssessmentCandidate(accountId: string) {
  for (const key of candidateCache.keys()) if (key.startsWith(`${accountId}:`)) candidateCache.delete(key);
}
export const assessmentCacheStats = { vacancyHits: 0, candidateHits: 0, misses: 0 };
function cached(
  cache: Map<string, ReturnType<typeof signals>>,
  key: string,
  compute: () => ReturnType<typeof signals>,
  kind: "vacancyHits" | "candidateHits",
) {
  const hit = cache.get(key);
  if (hit) {
    assessmentCacheStats[kind]++;
    return hit;
  }
  assessmentCacheStats.misses++;
  const result = compute();
  cache.set(key, result);
  if (cache.size > 10000) cache.delete(cache.keys().next().value!);
  return result;
}

export function assessCandidate(c: AssessmentCandidate, v: AssessmentVacancy, now = new Date()): Assessment {
  const candidateVersion = hash([ASSESSMENT_VERSION, DICTIONARY_VERSION, c]);
  const vacancyVersion = hash([
    ASSESSMENT_VERSION,
    DICTIONARY_VERSION,
    v.title,
    v.company,
    v.salaryMin,
    v.salaryMax,
    v.salaryCurrency,
    v.salaryPeriod,
    v.salaryGross,
    v.salaryNegotiable,
    v.city,
    v.workFormat,
    v.schedule,
    v.experienceYearsMin,
    v.requirements,
    v.responsibilities,
    v.skills,
    v.languagesRequired,
    v.description,
    v.flags,
    v.scamScore,
    v.applyMethods,
    v.status,
    v.deadline,
    v.expiresAt,
  ]);
  const candidateTexts = c.evidence?.map((e) => e.text) ?? [];
  const candidateKey = `${c.accountId ?? "pure"}:${candidateVersion}`;
  const have = cached(candidateCache, candidateKey, () => signals(candidateTexts, c.skills), "candidateHits");
  const postingTexts = [...v.requirements, ...v.responsibilities, v.description];
  // A title is a discovery signal; it is never competency evidence.
  const want = cached(vacancyCache, vacancyVersion, () => signals(postingTexts, v.skills), "vacancyHits");
  const reasons: MatchNote[] = [];
  const uncertainties: MatchNote[] = [];
  const conflicts: MatchNote[] = [];
  const p = c.preferences;
  const rules = p.hardRules;
  const unknown = (code: string, params?: MatchNote["params"]) => uncertainties.push({ code, ...(params ? { params } : {}) });
  const conflict = (code: string, params?: MatchNote["params"]) => conflicts.push({ code, ...(params ? { params } : {}) });
  if ((v.status && v.status !== "active") || (v.deadline && v.deadline <= now) || (v.expiresAt && v.expiresAt <= now))
    conflict("not_active");
  if (v.scamScore >= SCAM_HIDE_THRESHOLD) conflict("likely_scam");
  if (v.company && p.blockedCompanies.some((b) => normalize(b) && phraseIn(v.company!, b)))
    conflict("blocked_company", { company: v.company });
  if (!rules && (p.salaryMin !== null || p.locations.length || p.workFormats.length || p.schedules.length || p.dealBreakers.length))
    unknown("legacy_rules_clarify");
  if (p.dealBreakers.length && (!rules || rules.literalExclusions === undefined))
    unknown("legacy_literal_rules", { words: p.dealBreakers.join(", ") });
  const fullText = [v.title, ...postingTexts].join("\n");
  for (const word of rules?.literalExclusions ?? []) if (phraseIn(fullText, word)) conflict("literal_exclusion", { word });
  if (rules?.noNightShifts) {
    const night = /night shifts?|tungi smena|nochn[a-z]* smen/;
    if (night.test(normalize(fullText))) {
      if (positiveClauses(fullText).some((s) => night.test(normalize(s)))) conflict("night_shift");
      else unknown("schedule_clarify");
    } else if (!/day shifts? only|daytime only|faqat kunduzgi|tolko dnevn[a-z]* smen/.test(normalize(fullText)))
      unknown("schedule_clarify");
  }
  const comparePreference = (key: "location" | "workFormat" | "schedule", wanted: string[], offered: string | null) => {
    if (!wanted.length) return;
    if (!offered) {
      unknown(`${key}_unknown`);
      return;
    }
    const canonical = key === "location" ? (s: string) => canonicalCity(s) ?? normalize(s) : normalize;
    if (!wanted.map(canonical).includes(canonical(offered))) {
      if (rules?.[key]) conflict(`${key}_conflict`);
      else unknown(`${key}_preference`);
    }
  };
  comparePreference("workFormat", p.workFormats, v.workFormat);
  comparePreference("schedule", p.schedules, v.schedule);
  if (v.workFormat === "remote") unknown("remote_eligibility_unknown");
  else comparePreference("location", p.locations, v.city);
  const salaryFloors = [
    ...(p.salaryMin !== null ? [{ amount: p.salaryMin, hard: rules?.salary ?? false }] : []),
    ...(c.automationSalaryMin != null ? [{ amount: c.automationSalaryMin, hard: true }] : []),
  ];
  if (v.salaryMin === null && v.salaryMax === null) unknown("salary_not_stated");
  else
    for (const floor of salaryFloors) {
      const comparable =
        v.salaryCurrency === p.salaryCurrency &&
        v.salaryPeriod === p.salaryPeriod &&
        v.salaryGross != null &&
        p.salaryGross != null &&
        v.salaryGross === p.salaryGross;
      if (!comparable) unknown("salary_basis_unknown");
      else if (v.salaryMax !== null && v.salaryMax < floor.amount) {
        if (floor.hard) conflict("salary_below_floor");
        else unknown("salary_preference");
      } else if (v.salaryMax === null && (v.salaryMin ?? 0) < floor.amount) unknown("salary_range_open");
    }
  const role = roleAffinity(v.title, c.targetRoles.length ? c.targetRoles : c.pastTitles);
  const family = relatedRole(v.title, [...c.targetRoles, ...c.pastTitles]);
  if (role >= 0.6 || family) reasons.push({ code: "role_signal" });
  const matchedSkills = want.substantive.filter((s) => have.substantive.includes(s));
  const generalTools = new Set(["Excel", "Word", "PowerPoint", "Microsoft Office", "Google Sheets"]);
  const specialistSkills = matchedSkills.filter((s) => !generalTools.has(s));
  const matchedActivities = want.activities.filter((a) => have.activities.includes(a));
  const relatedActivities = want.activities.filter(
    (a) => !matchedActivities.includes(a) && ACTIVITIES[a]!.roles.some((r) => c.targetRoles.some((t) => canonicalRole(t) === r)),
  );
  const tentative = cached(candidateCache, `${candidateKey}:tentative`, () => signals(c.tentativeTexts ?? []), "candidateHits");
  const tentativeCount = want.substantive.filter((s) => tentative.substantive.includes(s)).length;
  if (tentativeCount) unknown("tentative_facts");
  if (matchedSkills.length) reasons.push({ code: "confirmed_skills", params: { skills: matchedSkills.join(", ") } });
  if (matchedActivities.length) reasons.push({ code: "confirmed_activities", params: { activities: matchedActivities.join(", ") } });
  if (relatedActivities.length) reasons.push({ code: "related_activity" });
  const notShown = want.substantive.filter((s) => !have.substantive.includes(s));
  if (notShown.length) unknown("skills_not_shown", { skills: notShown.join(", ") });
  if (!want.substantive.length && !want.activities.length) unknown("posting_evidence_limited");
  if (!candidateTexts.length && !c.skills.length) unknown("candidate_evidence_limited");
  if (v.experienceYearsMin && c.experienceYears === null) unknown("your_experience_unknown");
  else if (v.experienceYearsMin && c.experienceYears !== null && c.experienceYears < v.experienceYearsMin)
    unknown("your_experience_unknown");
  if (v.languagesRequired.length) unknown("language_proficiency_check");
  const substantive = matchedSkills.length + matchedActivities.length;
  const professionalUncertainty = uncertainties.some((u) => ["your_experience_unknown", "language_proficiency_check"].includes(u.code));
  const professionalSignal = role >= 0.6 || matchedActivities.length > 0 || specialistSkills.length > 0;
  const comparable = (role > 0 ? 1 : 0) + substantive;
  const alignment = comparable
    ? Math.round((((role > 0 ? role * 20 : 0) + substantive * 40) / ((role > 0 ? 20 : 0) + substantive * 40)) * 100)
    : null;
  const confidence: Assessment["confidence"] = !professionalSignal
    ? "limited"
    : substantive >= 2 && !notShown.length && !professionalUncertainty
      ? "supported"
      : substantive
        ? "moderate"
        : "limited";
  const fit: Assessment["fit"] =
    substantive >= 2 && confidence === "supported" && (role >= 0.6 || matchedActivities.length > 0 || specialistSkills.length >= 2)
      ? "strong"
      : matchedActivities.length || specialistSkills.length || (role >= 0.6 && substantive)
        ? "good"
        : role >= 0.6 || family || relatedActivities.length || tentativeCount
          ? "possible"
          : "insufficient";
  const evidence: Assessment["evidence"] = [];
  const postingSignals = (index: number) =>
    cached(vacancyCache, `${vacancyVersion}:text:${index}`, () => signals([postingTexts[index]!]), "vacancyHits");
  for (const [index, fact] of (c.evidence ?? []).entries()) {
    if (!matchedSkills.length && !matchedActivities.length) break;
    const factSignals = cached(candidateCache, `${candidateKey}:fact:${index}`, () => signals([fact.text]), "candidateHits");
    for (const skill of matchedSkills.filter((s) => factSignals.skills.includes(s))) {
      evidence.push({
        factId: fact.id,
        candidateText: fact.text,
        vacancyText:
          postingTexts.find((_text, index) => postingSignals(index).skills.includes(skill)) ??
          v.skills.find((s) => canonicalSkill(s) === skill) ??
          skill,
        kind: "skill",
      });
    }
    for (const activity of matchedActivities.filter((a) => factSignals.activities.includes(a))) {
      evidence.push({
        factId: fact.id,
        candidateText: fact.text,
        vacancyText: postingTexts.find((_text, index) => postingSignals(index).activities.includes(activity)) ?? activity,
        kind: "activity",
      });
    }
  }
  // A "platform" method cannot be used until applying on the platform exists (EMPLOYER_ADMIN_PLAN.md M5).
  const methods = (v.applyMethods ?? []).filter((m) => m.type !== "platform");
  const hardConditionUnknown = uncertainties.some(
    (u) =>
      (u.code === "salary_not_stated" && (rules?.salary || c.automationSalaryMin != null)) ||
      (u.code === "location_unknown" && rules?.location) ||
      (u.code === "workFormat_unknown" && rules?.workFormat) ||
      (u.code === "schedule_clarify" && rules?.noNightShifts) ||
      (u.code === "schedule_unknown" && rules?.schedule),
  );
  let readiness: Assessment["readiness"] = conflicts.length
    ? "unavailable"
    : !methods.length
      ? "unavailable"
      : !(c.confirmedFactCount ?? c.skills.length + candidateTexts.length)
        ? "clarify"
        : hardConditionUnknown ||
            uncertainties.some((u) =>
              /legacy|eligibility|conflict|language_proficiency|your_experience_unknown|salary_basis_unknown|salary_range_open/.test(
                u.code,
              ),
            )
          ? "clarify"
          : methods.some((m) => m.type === "email")
            ? "ready"
            : "handoff";
  if (!methods.length) unknown("application_method_unknown");
  if (!substantive && readiness === "ready") readiness = "clarify";
  const feedback = c.feedback.skippedRoleTitles.some((t) => roleAffinity(v.title, [t]) >= 0.9)
    ? -3
    : c.feedback.appliedTitles.some((t) => roleAffinity(v.title, [t]) >= 0.9)
      ? 2
      : 0;
  const rank = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        role * 20 +
          Math.min(65, (specialistSkills.length + matchedActivities.length) * 22 + (matchedSkills.length - specialistSkills.length) * 4) +
          Math.min(8, (family && role < 0.6 ? 4 : 0) + relatedActivities.length * 4 + tentativeCount * 2) +
          feedback,
      ),
    ),
  );
  return {
    policyVersion: ASSESSMENT_VERSION,
    dictionaryVersion: DICTIONARY_VERSION,
    candidateVersion,
    vacancyVersion,
    eligibility: conflicts.length ? "excluded" : "eligible",
    fit,
    confidence,
    readiness,
    alignment,
    rank,
    reasons,
    uncertainties,
    conflicts,
    evidence: evidence.slice(0, 12),
    nextAction:
      readiness === "unavailable" ? "open_source" : readiness === "clarify" ? (substantive ? "check_conditions" : "add_facts") : "review",
  };
}
