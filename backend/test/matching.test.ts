import { describe, expect, it } from "vitest";
import { scoreMatch, type CandidateProfile, type VacancyForMatch } from "../src/modules/matching/score.js";
import { experienceYears } from "../src/modules/matching/service.js";

const RATE = 12600;

const candidate = (over: Partial<CandidateProfile> = {}): CandidateProfile => ({
  targetRoles: ["Buxgalter"],
  pastTitles: ["Bosh buxgalter yordamchisi"],
  skills: ["1C", "Excel", "Accounting"],
  languages: ["Uzbek", "Russian"],
  experienceYears: 3,
  preferences: {
    salaryMin: 5_000_000,
    salaryCurrency: "UZS",
    salaryPeriod: "month",
    locations: ["Toshkent"],
    workFormats: [],
    schedules: [],
    dealBreakers: [],
    blockedCompanies: [],
  },
  feedback: { appliedTitles: [], skippedRoleTitles: [] },
  ...over,
});

const vacancy = (over: Partial<VacancyForMatch> = {}): VacancyForMatch => ({
  title: "Бухгалтер",
  company: "Anor Bank",
  salaryMin: 6_000_000,
  salaryMax: 8_000_000,
  salaryCurrency: "UZS",
  salaryPeriod: "month",
  salaryNegotiable: false,
  city: "Tashkent",
  workFormat: "office",
  schedule: "full_time",
  experienceYearsMin: 2,
  requirements: ["2 yil tajriba", "1C"],
  responsibilities: [],
  skills: ["1C", "Excel"],
  languagesRequired: ["Russian"],
  description: "",
  flags: [],
  scamScore: 0,
  ...over,
});

describe("match scoring", () => {
  it("rates a clear fit as strong and explains why", () => {
    const r = scoreMatch(candidate(), vacancy(), RATE);
    expect(r.excludedBy).toBeNull();
    expect(r.level).toBe("strong");
    expect(r.reasons.map((x) => x.code)).toEqual(
      expect.arrayContaining(["role_match", "skills_match", "experience_ok", "salary_ok", "city_match"]),
    );
    expect(r.gaps).toEqual([]);
  });

  it("matches a Russian title to an Uzbek target role", () => {
    const r = scoreMatch(candidate(), vacancy({ title: "Бухгалтер" }), RATE);
    expect(r.reasons).toContainEqual({ code: "role_match", params: { role: "Buxgalter" } });
  });

  it("applies deal-breakers before scoring", () => {
    expect(scoreMatch(candidate(), vacancy({ scamScore: 60 }), RATE).excludedBy).toEqual({ code: "likely_scam" });
    expect(
      scoreMatch(candidate({ preferences: { ...candidate().preferences, blockedCompanies: ["anor"] } }), vacancy(), RATE).excludedBy?.code,
    ).toBe("blocked_company");
    expect(scoreMatch(candidate(), vacancy({ salaryMin: 2_000_000, salaryMax: 3_000_000 }), RATE).excludedBy?.code).toBe(
      "salary_below_floor",
    );
    expect(scoreMatch(candidate(), vacancy({ city: "Samarkand" }), RATE).excludedBy?.code).toBe("city_mismatch");
    expect(
      scoreMatch(
        candidate({ preferences: { ...candidate().preferences, dealBreakers: ["tungi smena"] } }),
        vacancy({ requirements: ["Tungi smena ishlash"] }),
        RATE,
      ).excludedBy,
    ).toEqual({ code: "deal_breaker", params: { word: "tungi smena" } });
  });

  it("does not exclude a remote job in another city", () => {
    expect(scoreMatch(candidate(), vacancy({ city: "Samarkand", workFormat: "remote" }), RATE).excludedBy).toBeNull();
  });

  it("compares salaries across currencies", () => {
    // $500/month ≈ 6.3 mln so'm ≥ 5 mln floor
    const r = scoreMatch(candidate(), vacancy({ salaryMin: 500, salaryMax: 500, salaryCurrency: "USD" }), RATE);
    expect(r.excludedBy).toBeNull();
    expect(r.reasons.map((x) => x.code)).toContain("salary_ok");
  });

  it("keeps 'from' salaries below the floor as a gap, not an exclusion", () => {
    const r = scoreMatch(candidate(), vacancy({ salaryMin: 3_000_000, salaryMax: null }), RATE);
    expect(r.excludedBy).toBeNull();
    expect(r.gaps.map((g) => g.code)).toContain("salary_may_be_low");
  });

  it("reports unknowns instead of guessing", () => {
    const r = scoreMatch(candidate(), vacancy({ salaryMin: null, salaryMax: null, experienceYearsMin: null, skills: [] }), RATE);
    expect(r.unknowns.map((u) => u.code)).toEqual(
      expect.arrayContaining(["salary_not_stated", "experience_not_stated", "skills_not_listed"]),
    );
  });

  it("lists missing skills and languages as gaps", () => {
    const r = scoreMatch(candidate(), vacancy({ skills: ["1C", "SAP", "Power BI"], languagesRequired: ["English"] }), RATE);
    expect(r.gaps).toContainEqual({ code: "skills_missing", params: { skills: "SAP, Power BI", count: 2 } });
    expect(r.gaps).toContainEqual({ code: "language_missing", params: { languages: "English" } });
  });

  it("learns from skips for the wrong role", () => {
    const before = scoreMatch(candidate(), vacancy(), RATE).score;
    const after = scoreMatch(candidate({ feedback: { appliedTitles: [], skippedRoleTitles: ["Бухгалтер"] } }), vacancy(), RATE).score;
    expect(after).toBeLessThan(before);
  });

  it("scores an unrelated job low", () => {
    const r = scoreMatch(candidate(), vacancy({ title: "Haydovchi", skills: ["Driving license"], requirements: [] }), RATE);
    expect(["low", "possible"]).toContain(r.level);
  });
});

describe("experience years", () => {
  it("counts overlapping jobs once", () => {
    expect(
      experienceYears([
        { start: "2019-01", end: "2020-12" },
        { start: "2020-06", end: "2021-12" },
      ]),
    ).toBe(3);
  });
  it("returns null without dates", () => {
    expect(experienceYears([{ title: "x" }])).toBeNull();
  });
});
