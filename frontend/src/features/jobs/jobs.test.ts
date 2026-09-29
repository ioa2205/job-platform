import { describe, expect, it } from "vitest";
import type { VacancySummary } from "@/api/types";
import { createTranslator } from "@/i18n";
import { dayLabel, formatAgo, formatDay, formatTime, greetingFor } from "@/lib/dates";
import {
  feedTab,
  formatSalary,
  levelOf,
  manualVacancy,
  noteText,
  placeLine,
  requiredLanguage,
  salaryBasis,
  salaryPeriod,
  shouldPollApplication,
  warningFlags,
  workFormat,
  workSchedule,
} from "./format";

const en = createTranslator("en");
const ru = createTranslator("ru");
const salary = { salaryMin: 14_000_000, salaryMax: 18_000_000, salaryCurrency: "UZS", salaryPeriod: "month" };
describe("salary", () => {
  it("formats UZS ranges once, in millions, with locale decimals", () => {
    expect(formatSalary(salary, en)).toEqual({ amount: "14–18M UZS", period: "a month" });
    expect(formatSalary({ ...salary, salaryMin: 14_500_000 }, ru)).toEqual({ amount: "14,5–18 млн сум", period: "в месяц" });
    expect(formatSalary({ ...salary, salaryMin: 14_500_000 }, createTranslator("uz-Latn"))?.amount).toBe("14,5–18 mln so‘m");
    expect(formatSalary({ ...salary, salaryMin: 14_555_555 }, en)?.amount).toBe("14.6–18M UZS");
  });
  it("keeps min-only, max-only, exact and low amounts honest", () => {
    expect(formatSalary({ ...salary, salaryMax: null }, en)?.amount).toBe("from 14M UZS");
    expect(formatSalary({ ...salary, salaryMin: null }, en)?.amount).toBe("up to 18M UZS");
    expect(formatSalary({ ...salary, salaryMin: 300_000, salaryMax: 900_000 }, en)?.amount).toBe("300,000–900,000 UZS");
    expect(formatSalary({ ...salary, salaryMin: 900_000, salaryMax: 1_100_000 }, en)?.amount).toBe("900,000–1,100,000 UZS");
    expect(formatSalary({ ...salary, salaryMax: 14_000_000 }, en)?.amount).toBe("14M UZS");
    expect(formatSalary({ ...salary, salaryMin: 0, salaryMax: 0 }, en)?.amount).toBe("0 UZS");
    expect(formatSalary({ ...salary, salaryMin: null, salaryMax: null }, en)).toBeNull();
  });
  it("uses currency formats without inventing missing currency or period", () => {
    expect(formatSalary({ ...salary, salaryMin: 1000, salaryMax: 2000, salaryCurrency: "USD" }, en)?.amount).toBe("$1,000–$2,000");
    expect(formatSalary({ ...salary, salaryMin: 1000, salaryMax: null, salaryCurrency: "EUR" }, en)?.amount).toContain("€1,000");
    expect(formatSalary({ ...salary, salaryMin: 1000, salaryMax: null, salaryCurrency: "RUB" }, ru)?.amount).toContain("₽");
    expect(formatSalary({ ...salary, salaryCurrency: null, salaryPeriod: null }, en)).toEqual({
      amount: "14,000,000–18,000,000",
      period: null,
    });
    expect(salaryPeriod("future", en.t)).toBeNull();
    expect(["hour", "day", "week", "year", "project"].map((p) => salaryPeriod(p, en.t))).toEqual([
      "an hour",
      "a day",
      "a week",
      "a year",
      "per project",
    ]);
  });
  it("shows only stated salary basis", () => {
    const detail = { ...salary, salaryGross: true, salaryText: "14–18 mln", salaryNegotiable: false };
    expect(salaryBasis(detail, en.t)).toBe("a month, before tax, as stated in the post");
    expect(salaryBasis({ ...detail, salaryGross: false }, en.t)).toContain("after tax");
    expect(salaryBasis({ ...detail, salaryGross: null, salaryText: null }, en.t)).toBe("a month");
    expect(salaryBasis({ ...detail, salaryMin: null, salaryMax: null, salaryNegotiable: true }, en.t)).toBe("Salary negotiable");
    expect(salaryBasis({ ...detail, salaryMin: null, salaryMax: null }, en.t)).toBe("Salary not stated");
  });
});

describe("local dates", () => {
  const now = new Date(2026, 8, 29, 14, 0).getTime();
  const ago = (ms: number) => new Date(now - ms).toISOString();
  it("uses relative minutes, hours and days, then a date after a week", () => {
    expect(formatAgo(ago(5 * 60_000), now, "en")).toBe("5 minutes ago");
    expect(formatAgo(ago(2 * 3_600_000), now, "en")).toBe("2 hours ago");
    expect(formatAgo(ago(86_400_000), now, "en")).toBe("yesterday");
    expect(formatAgo(ago(3 * 86_400_000), now, "en")).toBe("3 days ago");
    expect(formatAgo(ago(7 * 86_400_000), now, "en")).toBe(formatDay(ago(7 * 86_400_000), "en", now));
    expect(formatAgo(ago(-60_000), now, "en")).toBe("this minute");
    expect(formatDay(new Date(2025, 8, 29).toISOString(), "en", now)).toContain("2025");
    expect(formatDay(ago(0), "en", now)).not.toContain("2026");
  });
  it("uses the browser calendar for today and tomorrow, including year boundaries", () => {
    expect(dayLabel(ago(0), now, "en", en.t)).toBe("Today");
    expect(dayLabel(ago(-86_400_000), now, "en", en.t)).toBe("Tomorrow");
    expect(dayLabel(ago(-2 * 86_400_000), now, "en", en.t)).toBe(formatDay(ago(-2 * 86_400_000), "en", now));
    expect(dayLabel(new Date(2027, 0, 1).toISOString(), new Date(2026, 11, 31, 23).getTime(), "en", en.t)).toBe("Tomorrow");
    expect(formatTime(new Date(now).toISOString(), "en")).toBe("14:00");
    expect(formatTime(new Date(2026, 8, 29, 0, 0).toISOString(), "en")).toBe("00:00");
  });
  it("greets at the local hour boundaries", () => {
    expect([0, 4, 5, 11, 12, 17, 18, 23].map(greetingFor)).toEqual([
      "evening",
      "evening",
      "morning",
      "morning",
      "afternoon",
      "afternoon",
      "evening",
      "evening",
    ]);
  });
});
describe("feed wording and inputs", () => {
  it("translates canonical language names and preserves free-text requirements", () => {
    expect(requiredLanguage("English", ru)).toBe("английский");
    expect(requiredLanguage("ru", en)).toBe("Russian");
    expect(requiredLanguage("Uzbek", en)).toBe("Uzbek");
    expect(requiredLanguage("German B2", en)).toBe("German B2");
  });
  it("stops polling on every final state and after forty attempts", () => {
    expect(shouldPollApplication("preparing", 39)).toBe(true);
    expect(shouldPollApplication("preparing", 40)).toBe(false);
    for (const status of [undefined, "prepared", "failed", "submitted", "approved", "withdrawn"])
      expect(shouldPollApplication(status, 0)).toBe(false);
  });
  it("translates notes and falls back calmly for future or invalid codes", () => {
    expect(noteText(en, { code: "role_match", params: { role: "Designer" } }, "reason")).toBe("Fits “Designer”");
    for (const kind of ["reason", "gap", "unknown", "excluded"] as const)
      expect(noteText(en, { code: "future_note" }, kind)).not.toContain("future_note");
    expect(noteText(en, { code: "../oops" }, "unknown")).toBe(en.t("notes.fallbackUnknown"));
  });
  it("formats places and schedules without guessing unknown values", () => {
    expect(placeLine({ city: "Tashkent", workFormat: "hybrid" }, en.t)).toBe("Tashkent, hybrid");
    expect(placeLine({ city: null, workFormat: null }, en.t)).toBe("");
    expect(["office", "remote", "future"].map((v) => workFormat(v, en.t))).toEqual(["office", "remote", ""]);
    expect(["full_time", "part_time", "shift", "flexible", "future"].map((v) => workSchedule(v, en.t))).toEqual([
      "Full-time",
      "Part-time",
      "Shift work",
      "Flexible hours",
      "",
    ]);
  });
  it("matches backend level boundaries and defaults invalid tabs", () => {
    expect([null, 44, 45, 59, 60, 74, 75, 100].map(levelOf)).toEqual([
      "low",
      "low",
      "possible",
      "possible",
      "good",
      "good",
      "strong",
      "strong",
    ]);
    expect([undefined, "bad", "new", "saved", "applied", "skipped"].map(feedTab)).toEqual([
      "new",
      "new",
      "new",
      "saved",
      "applied",
      "skipped",
    ]);
  });
  it("sends a single HTTP URL or full text, and refuses short text", () => {
    expect(manualVacancy(" https://example.uz/job ")).toEqual({ url: "https://example.uz/job" });
    expect(manualVacancy("too short")).toBeNull();
    expect(manualVacancy("javascript:alert(1)")).toBeNull();
    expect(manualVacancy("A vacancy for a product designer at a growing company.")).toEqual({
      text: "A vacancy for a product designer at a growing company.",
    });
    expect(manualVacancy("https://example.uz/job This is a job description")).toHaveProperty("text");
  });
  it("puts danger flags first without modifying the source", () => {
    const flags: VacancySummary["flags"] = [
      { code: "salary_not_stated", severity: "info" },
      { code: "work_abroad", severity: "warning" },
      { code: "payment_request", severity: "danger" },
    ];
    expect(warningFlags(flags).map((f) => f.code)).toEqual(["payment_request", "work_abroad"]);
    expect(flags[0]?.code).toBe("salary_not_stated");
  });
});
