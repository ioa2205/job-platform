import { afterEach, describe, expect, it, vi } from "vitest";
import {
  assessCandidate,
  forgetAssessmentCandidate,
  type AssessmentCandidate,
  type AssessmentVacancy,
} from "../src/modules/matching/assessment.js";
import * as signalModule from "../src/modules/matching/signals.js";

const candidate = (id: string): AssessmentCandidate => ({
  accountId: id,
  targetRoles: ["Frontend developer"],
  pastTitles: [],
  skills: [],
  languages: [],
  experienceYears: null,
  evidence: [{ id: "same-fact-id", kind: "project", text: "Build user interfaces with JavaScript and React" }],
  tentativeTexts: ["TypeScript and React"],
  preferences: {
    salaryMin: null,
    salaryCurrency: "UZS",
    salaryPeriod: "month",
    locations: [],
    workFormats: [],
    schedules: [],
    dealBreakers: [],
    blockedCompanies: [],
    hardRules: {},
  },
  feedback: { appliedTitles: [], skippedRoleTitles: [] },
});
const vacancy: AssessmentVacancy = {
  title: "Frontend developer",
  company: "Generated performance regression",
  salaryMin: null,
  salaryMax: null,
  salaryCurrency: null,
  salaryPeriod: null,
  salaryNegotiable: false,
  city: null,
  workFormat: null,
  schedule: null,
  experienceYearsMin: null,
  requirements: ["JavaScript and React"],
  responsibilities: ["Build user interfaces"],
  skills: ["JavaScript", "React"],
  languagesRequired: [],
  description: "Develop web interfaces with React",
  flags: [],
  scamScore: 0,
  applyMethods: [{ type: "email", value: "generated@example.com" }],
};
const now = new Date("2026-10-25T00:00:00Z");
afterEach(() => vi.restoreAllMocks());

describe("matching signal reuse without changing evidence", () => {
  it("does not analyze the same CV facts and posting text again on a warm assessment", () => {
    const signals = vi.spyOn(signalModule, "signals");
    const c = candidate("cache-reuse-regression");
    const first = assessCandidate(c, vacancy, now);
    expect(first.evidence.length).toBeGreaterThan(0);
    const analyzed = signals.mock.calls.length;
    expect(analyzed).toBeGreaterThan(0);
    expect(assessCandidate(c, vacancy, now)).toEqual(first);
    expect(signals).toHaveBeenCalledTimes(analyzed);
  });

  it("re-analyzes edited confirmed facts and isolates other candidate accounts", () => {
    const c = candidate("cache-edit-regression");
    const before = assessCandidate(c, vacancy, now);
    expect(before.evidence.some((item) => item.factId === "same-fact-id")).toBe(true);
    c.evidence![0]!.text = "No JavaScript or React experience";
    c.tentativeTexts = [];
    const edited = assessCandidate(c, vacancy, now);
    expect(edited.candidateVersion).not.toBe(before.candidateVersion);
    expect(edited.evidence).toEqual([]);
    expect(edited.eligibility).toBe("eligible");
    const other = assessCandidate(candidate("cache-other-account"), vacancy, now);
    expect(other.evidence.some((item) => item.factId === "same-fact-id")).toBe(true);
    expect(other.candidateVersion).not.toBe(edited.candidateVersion);
  });

  it("invalidates changed unreviewed CV signals without treating them as confirmed evidence", () => {
    const c = { ...candidate("cache-tentative-regression"), evidence: [], tentativeTexts: ["React JavaScript"] };
    const before = assessCandidate(c, vacancy, now);
    expect(before.uncertainties.some((item) => item.code === "tentative_facts")).toBe(true);
    expect(before.evidence).toEqual([]);
    c.tentativeTexts = ["No React or JavaScript experience"];
    const after = assessCandidate(c, vacancy, now);
    expect(after.candidateVersion).not.toBe(before.candidateVersion);
    expect(after.uncertainties.some((item) => item.code === "tentative_facts")).toBe(false);
    expect(after.evidence).toEqual([]);
    expect(after.eligibility).toBe("eligible");
  });

  it("clears derived candidate signals through the existing invalidation path", () => {
    const signals = vi.spyOn(signalModule, "signals");
    const c = candidate("cache-forget-regression");
    const first = assessCandidate(c, vacancy, now);
    const analyzed = signals.mock.calls.length;
    forgetAssessmentCandidate(c.accountId!);
    expect(assessCandidate(c, vacancy, now)).toEqual(first);
    expect(signals.mock.calls.length).toBeGreaterThan(analyzed);
  });
});
