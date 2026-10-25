import { describe, expect, it, vi } from "vitest";
vi.mock("../src/ai/index.js", () => {
  throw new Error("Matching and planning must not load AI");
});
import {
  assessCandidate,
  withAutomationFloor,
  type AssessmentCandidate,
  type AssessmentVacancy,
} from "../src/modules/matching/assessment.js";

export const candidate = (over: Partial<AssessmentCandidate> = {}): AssessmentCandidate => ({
  targetRoles: ["Frontend developer"],
  pastTitles: [],
  skills: [],
  languages: [],
  experienceYears: null,
  preferences: {
    salaryMin: null,
    salaryCurrency: "UZS",
    salaryPeriod: "month",
    locations: [],
    workFormats: [],
    schedules: [],
    dealBreakers: [],
    blockedCompanies: [],
  },
  feedback: { appliedTitles: [], skippedRoleTitles: [] },
  ...over,
});
export const vacancy = (over: Partial<AssessmentVacancy> = {}): AssessmentVacancy => ({
  title: "Frontend developer",
  company: null,
  salaryMin: null,
  salaryMax: null,
  salaryCurrency: null,
  salaryPeriod: null,
  salaryNegotiable: false,
  city: null,
  workFormat: null,
  schedule: null,
  experienceYearsMin: null,
  requirements: [],
  responsibilities: [],
  skills: [],
  languagesRequired: [],
  description: "",
  flags: [],
  scamScore: 0,
  applyMethods: [{ type: "email", value: "hr@example.com" }],
  ...over,
});

describe("candidate assessment specification (no human relevance labels)", () => {
  it("keeps a sparse exact title preliminary", () => {
    const a = assessCandidate(candidate(), vacancy());
    expect(a.eligibility).toBe("eligible");
    expect(a.fit).toBe("possible");
    expect(a.confidence).toBe("limited");
    expect(a.readiness).toBe("clarify");
  });
  it("uses multilingual duties and equivalent skills without title dependence", () => {
    const a = assessCandidate(
      candidate({ skills: ["JS", "React"], evidence: [{ id: "f", kind: "project", text: "Build user interfaces with React and JS" }] }),
      vacancy({ title: "Digital craft specialist", requirements: ["JavaScript, React"], responsibilities: ["Разработка интерфейсов"] }),
    );
    expect(a.fit).toBe("strong");
    expect(a.evidence.length).toBeGreaterThan(0);
    expect(a.reasons.map((r) => r.code)).toContain("confirmed_activities");
  });
  it("does not claim suggested skills or soft skills prove competency", () => {
    expect(
      assessCandidate(
        candidate({ tentativeTexts: ["React JavaScript"], skills: ["Teamwork"] }),
        vacancy({ skills: ["React", "JavaScript", "Teamwork"] }),
      ).fit,
    ).toBe("possible");
  });
  it("keeps unknown, legacy and incomparable conditions discoverable", () => {
    const c = candidate();
    c.preferences = { ...c.preferences, salaryMin: 5000000, locations: ["Toshkent"], hardRules: { salary: true, location: true } };
    expect(assessCandidate(c, vacancy({ salaryMax: 200, salaryCurrency: "USD", salaryPeriod: "month", city: null })).eligibility).toBe(
      "eligible",
    );
    expect(
      assessCandidate(c, vacancy({ salaryMax: 2000000, salaryCurrency: "UZS", salaryPeriod: "month", salaryGross: null })).eligibility,
    ).toBe("eligible");
    c.preferences.salaryGross = false;
    expect(
      assessCandidate(c, vacancy({ salaryMax: 2000000, salaryCurrency: "UZS", salaryPeriod: "month", salaryGross: false })).eligibility,
    ).toBe("excluded");
    expect(
      assessCandidate(c, vacancy({ salaryMin: 2000000, salaryMax: null, salaryCurrency: "UZS", salaryPeriod: "month", salaryGross: false }))
        .eligibility,
    ).toBe("eligible");
  });
  it("does not convert negation into a skill or night conflict", () => {
    const c = candidate({ evidence: [{ id: "f", kind: "summary", text: "No JavaScript experience" }] });
    c.preferences.hardRules = { noNightShifts: true };
    expect(assessCandidate(c, vacancy({ description: "No night shifts", skills: ["JavaScript"] })).eligibility).toBe("eligible");
    expect(assessCandidate(c, vacancy({ description: "Night shifts required" })).eligibility).toBe("excluded");
    expect(assessCandidate(c, vacancy({ skills: ["JavaScript"] })).fit).not.toBe("strong");
  });
  it("preserves punctuation and specialty counterexamples", () => {
    for (const [have, want] of [
      ["C++", "C#"],
      ["Java", "JavaScript"],
      ["SQL", "NoSQL"],
    ]) {
      const a = assessCandidate(candidate({ skills: [have!] }), vacancy({ title: "Unrelated", skills: [want!] }));
      expect(a.reasons.some((r) => r.code === "confirmed_skills")).toBe(false);
    }
    expect(assessCandidate(candidate({ targetRoles: ["Sales manager"] }), vacancy({ title: "Office manager" })).fit).toBe("insufficient");
  });
  it("adding relevant evidence improves support; removing it creates uncertainty", () => {
    const v = vacancy({ skills: ["React", "JavaScript"] });
    const sparse = assessCandidate(candidate(), v);
    const supported = assessCandidate(candidate({ skills: ["React", "JS"] }), v);
    expect(supported.rank).toBeGreaterThanOrEqual(sparse.rank);
    expect(sparse.uncertainties.map((u) => u.code)).toContain("skills_not_shown");
    expect(sparse.eligibility).toBe(supported.eligibility);
  });
  it("preserves negation even when an extracted skill list contains the negated term", () => {
    const a = assessCandidate(
      candidate({ skills: ["JavaScript"] }),
      vacancy({ title: "Other", skills: ["JavaScript"], requirements: ["No JavaScript required"] }),
    );
    expect(a.reasons.some((r) => r.code === "confirmed_skills")).toBe(false);
    const c = candidate();
    c.preferences.hardRules = { noNightShifts: true };
    expect(assessCandidate(c, vacancy({ description: "Tungi smena yo‘q" })).eligibility).toBe("eligible");
  });
  it("does not let unknown soft labels or office tools prove an unrelated occupation", () => {
    expect(
      assessCandidate(candidate({ skills: ["Responsible", "Punctual"] }), vacancy({ skills: ["Responsible", "Punctual"] })).fit,
    ).not.toBe("strong");
    const a = assessCandidate(candidate({ skills: ["Excel", "Word"] }), vacancy({ title: "Neurosurgeon", skills: ["Excel", "Word"] }));
    expect(a.fit).not.toBe("strong");
    expect(a.rank).toBeLessThan(20);
    expect(a.eligibility).toBe("eligible");
  });
  it("keeps an extra Autopilot floor conservative without changing discovery preferences", () => {
    const c = candidate({ skills: ["React", "JavaScript"] });
    c.preferences.hardRules = {};
    const v = vacancy({
      skills: ["React", "JavaScript"],
      salaryMin: 6000000,
      salaryMax: 9000000,
      salaryCurrency: "UZS",
      salaryPeriod: "month",
    });
    expect(assessCandidate(c, v).readiness).toBe("ready");
    expect(assessCandidate(withAutomationFloor(c, 5000000), v).readiness).toBe("clarify");
    expect(c.preferences.salaryMin).toBeNull();
  });
  it("enforces a known Autopilot floor without weakening a stricter hard preference", () => {
    const c = candidate({ skills: ["React", "JavaScript"] });
    c.preferences.hardRules = {};
    c.preferences.salaryGross = false;
    const v = vacancy({
      skills: ["React", "JavaScript"],
      salaryMin: 6000000,
      salaryMax: 9000000,
      salaryCurrency: "UZS",
      salaryPeriod: "month",
      salaryGross: false,
    });
    expect(assessCandidate(c, v).readiness).toBe("ready");
    expect(assessCandidate(withAutomationFloor(c, 10000000), v).eligibility).toBe("excluded");
    c.preferences.salaryMin = 10000000;
    c.preferences.hardRules = { salary: true };
    expect(assessCandidate(withAutomationFloor(c, 5000000), v).eligibility).toBe("excluded");
    expect(c.preferences.salaryMin).toBe(10000000);
  });
  it("keeps missing mandatory conditions discoverable while requiring clarification before automation", () => {
    const c = candidate({ skills: ["React", "JavaScript"] });
    const v = vacancy({ skills: ["React", "JavaScript"], city: null, workFormat: null, schedule: null });
    c.preferences.hardRules = {};
    expect(assessCandidate(c, v).readiness).toBe("ready");
    for (const key of ["location", "workFormat", "schedule", "salary"] as const) {
      const constrained = candidate({
        ...c,
        preferences: {
          ...c.preferences,
          locations: ["Tashkent"],
          workFormats: ["office"],
          schedules: ["full_time"],
          salaryMin: 5000000,
          hardRules: { [key]: true },
        },
      });
      const assessment = assessCandidate(constrained, v);
      expect(assessment.eligibility).toBe("eligible");
      expect(assessment.readiness).toBe("clarify");
    }
    expect(assessCandidate(withAutomationFloor(c, 5000000), v).readiness).toBe("clarify");
  });
  it("does not assume a mandatory no-night-shifts condition from missing schedule data", () => {
    const c = candidate({ skills: ["React", "JavaScript"] });
    c.preferences.hardRules = { noNightShifts: true };
    const v = vacancy({ skills: ["React", "JavaScript"], schedule: null });
    expect(assessCandidate(c, v)).toMatchObject({ eligibility: "eligible", readiness: "clarify" });
    expect(assessCandidate(c, { ...v, description: "Day shifts only. Build user interfaces." }).readiness).toBe("ready");
    expect(assessCandidate(c, { ...v, description: "Night shifts every week." }).eligibility).toBe("excluded");
  });
});
