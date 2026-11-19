import { describe, expect, it } from "vitest";
import { createTranslator, locales } from "@/i18n";
import { formOf, sameChecklist } from "./posting-form";
import { findQuoteRange, foldQuote } from "./quote";
import { reviewChip, reviewGroups, reviewStatus, type Review, type RowReview } from "./submissions";

const row = (patch: Partial<RowReview>): RowReview => ({
  status: "ready",
  band: "most",
  mustMet: 2,
  mustPartly: 1,
  mustTotal: 3,
  niceMet: 0,
  niceTotal: 0,
  summary: "Five years of sales in Tashkent.",
  stale: false,
  ...patch,
});

describe("the applicant's chip", () => {
  it("shows the must-haves the CV shows, softly when most are there", () => {
    expect(reviewChip(row({}))).toEqual({ key: "of", count: 3, met: 2, partly: 1, tone: "soft" });
    expect(reviewChip(row({ band: "some", mustMet: 1, mustPartly: 0 }))).toMatchObject({ key: "of", tone: "plain" });
    expect(reviewChip(row({ band: "all", mustMet: 3, mustPartly: 0 }))).toEqual({ key: "all", count: 3, partly: 0, tone: "lime" });
    expect(reviewChip(row({ band: "none", mustMet: 0, mustPartly: 2 }))).toEqual({ key: "none", count: 3, partly: 2, tone: "plain" });
  });

  it("uses nice-to-haves only without must-haves, and warns on a flagged CV", () => {
    expect(reviewChip(row({ band: "no_checklist", mustMet: 0, mustTotal: 0, niceMet: 1, niceTotal: 2 }))).toEqual({
      key: "nice",
      count: 2,
      met: 1,
      partly: 0,
      tone: "plain",
    });
    expect(reviewChip(row({ band: "no_checklist", mustMet: 0, mustTotal: 0, niceTotal: 0 }))).toBeNull();
    expect(reviewChip(row({ band: "check", mustMet: null, mustTotal: null }))).toEqual({ key: "check", tone: "apricot" });
  });

  it("shows no chip before a reading, and says why", () => {
    const pending = row({ status: "pending", band: null, mustMet: null, mustPartly: null, mustTotal: null });
    expect(reviewChip(pending)).toBeNull();
    expect(reviewChip(null)).toBeNull();
    expect(reviewStatus(pending)).toBe("pending");
    expect(reviewStatus({ ...pending, status: "waiting_allowance" })).toBe("waiting");
    expect(reviewStatus({ ...pending, status: "failed" })).toBe("failed");
    expect(reviewStatus({ ...pending, status: "unavailable" })).toBeNull();
    // A re-check that failed keeps the earlier answer, so no status line.
    expect(reviewStatus(row({ status: "failed" }))).toBeNull();
  });

  it("has every chip message in every language", () => {
    for (const locale of locales) {
      const { t } = createTranslator(locale);
      expect(t("employer.review.chip.of", { met: 2, count: 3 })).toMatch(/2/);
      expect(t("employer.review.chip.all", { count: 3 })).toMatch(/3/);
      expect(t("employer.review.page.blind")).not.toBe("employer.review.page.blind");
    }
  });
});

describe("checklist lines", () => {
  it("groups lines by kind in the vacancy's order", () => {
    const item = (id: string, kind: "must" | "nice") =>
      ({
        id,
        kind,
        source: "must",
        text: id,
        result: "meets",
        effective: "meets",
        quote: null,
        note: null,
        adjusted: null,
        checkedBy: null,
      }) as unknown as Review["items"][number];
    const review = { items: [item("a", "must"), item("b", "nice"), item("c", "must")] } as Review;
    expect(reviewGroups(review)).toEqual({ must: [review.items[0], review.items[2]], nice: [review.items[1]] });
  });
});

describe("finding a quote in the CV", () => {
  it("matches across case, spacing, apostrophes, dashes and elements", () => {
    const root = document.createElement("div");
    root.innerHTML = "<p>Sotuv bo‘yicha   MENEJER</p><ul><li>2019–2024: Toshkent</li></ul>";
    expect(foldQuote("  Bo'yicha\n menejer ")).toBe("bo'yicha menejer");
    const range = findQuoteRange(root, "bo'yicha menejer 2019-2024");
    expect(range?.toString().replace(/\s+/g, " ")).toBe("bo‘yicha   MENEJER2019–2024".replace(/\s+/g, " "));
    expect(findQuoteRange(root, "Samarqand")).toBeNull();
    expect(findQuoteRange(root, "a")).toBeNull();
  });
});

describe("re-check warning", () => {
  it("fires only when the lines the assistant checks change", () => {
    const base = formOf({ title: "Sotuvchi", mustHaves: ["Excel", "Rus tili"], experienceYearsMin: 2 } as never);
    expect(sameChecklist(base, { ...base, mustHaves: ["rus  tili", "EXCEL"] })).toBe(true);
    expect(sameChecklist(base, { ...base, title: "Kassir" })).toBe(true);
    expect(sameChecklist(base, { ...base, mustHaves: ["Excel"] })).toBe(false);
    expect(sameChecklist(base, { ...base, experience: "3" })).toBe(false);
    expect(sameChecklist(base, { ...base, languages: "uz" })).toBe(false);
  });
});
