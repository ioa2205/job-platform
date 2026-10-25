import { describe, expect, it } from "vitest";
import { jobsKeys } from "./queries";
import { serverFilters, validateJobSearch, type JobSearch } from "./search";
describe("temporary Jobs state", () => {
  it("validates hostile URLs, bounded values, and comparison identities", () => {
    const s = validateJobSearch({
      tab: "explore",
      salaryMin: "-1",
      days: "Infinity",
      workFormat: "everywhere",
      q: "a".repeat(500),
      compare: "https://evil.example,11111111-1111-4111-8111-111111111111,11111111-1111-4111-8111-111111111111",
    });
    expect(s.tab).toBe("explore");
    expect(s.salaryMin).toBeUndefined();
    expect(s.days).toBeUndefined();
    expect(s.workFormat).toBeUndefined();
    expect(s.q).toHaveLength(150);
    expect(s.compare).toBe("11111111-1111-4111-8111-111111111111");
  });
  it("gives every server filter its own query cache identity", () => {
    const base: JobSearch = { tab: "explore" };
    const variations: Partial<JobSearch>[] = [
      { q: "accountant" },
      { location: "Tashkent" },
      { workFormat: "remote" },
      { salaryMin: 1 },
      { salaryCurrency: "USD" },
      { salaryPeriod: "hour" },
      { statedSalary: "true" },
      { days: 2 },
      { confidence: "limited" },
      { sort: "newest" },
    ];
    const keys = variations.map((v) => JSON.stringify(jobsKeys.feed("explore", { ...base, ...v })));
    expect(new Set(keys).size).toBe(variations.length);
    expect(keys).not.toContain(JSON.stringify(jobsKeys.feed("explore", base)));
    expect(serverFilters({ ...base, compare: "x" })).not.toHaveProperty("compare");
    expect(jobsKeys.feed("explore", { ...base, compare: "x" })).toEqual(jobsKeys.feed("explore", base));
  });
});
