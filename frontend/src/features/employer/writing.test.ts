import { describe, expect, it } from "vitest";
import { createTranslator } from "@/i18n/catalog";
import { contentOf, formOf } from "./posting-form";
import { belowMarket, formIndex, hintIn, photoProblem, suggestionText, type Suggestion } from "./writing";

const hint = { scope: "city" as const, sample: 12, p25: 6_000_000, median: 7_500_000, p75: 9_000_000 };

describe("pay hint", () => {
  it("converts the market's monthly so'm into the posting's currency and period", () => {
    expect(hintIn(hint, 12_600, "UZS", "month")).toEqual({
      p25: 6_000_000,
      median: 7_500_000,
      p75: 9_000_000,
      currency: "UZS",
      period: "month",
    });
    expect(hintIn(hint, 12_600, "USD", "month")).toMatchObject({ p25: 476, median: 595, p75: 714, currency: "USD" });
    expect(hintIn(hint, 12_600, "UZS", "day")).toMatchObject({ p25: 273_000, median: 341_000 });
    expect(hintIn(hint, 12_600, "UZS", "year")).toMatchObject({ p25: 72_000_000 });
  });

  it("shows nothing it can't convert honestly", () => {
    expect(hintIn(hint, 12_600, "UZS", "project")).toBeNull();
    expect(hintIn(hint, 12_600, "EUR", "month")).toBeNull();
  });

  it("says pay more only when the offer's top is below the lower quarter", () => {
    expect(belowMarket({ min: 4_000_000, max: 5_000_000 }, 6_000_000)).toBe(true);
    expect(belowMarket({ min: 4_000_000, max: 6_500_000 }, 6_000_000)).toBe(false);
    expect(belowMarket({ min: 5_000_000, max: null }, 6_000_000)).toBe(true);
    expect(belowMarket({ min: null, max: null }, 6_000_000)).toBe(false);
  });
});

describe("lists and photos", () => {
  it("finds the form row of the API's n-th non-empty line", () => {
    expect(formIndex(["a", "", "b", "c"], 1)).toBe(2);
    expect(formIndex(["a", "", "b"], 0)).toBe(0);
    expect(formIndex(["a"], 3)).toBe(-1);
  });

  it("checks photos before upload", () => {
    expect(photoProblem({ type: "image/png", size: 1000 })).toBeNull();
    expect(photoProblem({ type: "application/pdf", size: 1000 })).toBe("unsupported_file");
    expect(photoProblem({ type: "image/jpeg", size: 6 * 1024 * 1024 })).toBe("photo_too_large");
  });

  it("never sends requirements: the API writes them from the two lists", () => {
    const content = contentOf({ ...formOf({ requirements: ["old"] }), mustHaves: ["1C", " "], niceToHaves: ["Russian"] });
    expect(content).not.toHaveProperty("requirements");
    expect(content).toMatchObject({ mustHaves: ["1C"], niceToHaves: ["Russian"] });
  });
});

describe("suggestion text", () => {
  const i18n = createTranslator("en");
  const base: Suggestion = { id: "x", code: "", field: "description", severity: "improve", message: null };

  it("words rule codes with their params and formats the market figure", () => {
    expect(suggestionText(i18n, { ...base, code: "too_many_must_haves", params: { count: 7 } })).toBe(
      "Must-haves: 7. Few candidates have them all; keep up to 6.",
    );
    expect(
      suggestionText(i18n, { ...base, code: "salary_below_market", params: { p25: 6_000_000, median: 7_000_000, sample: 9 } }),
    ).toContain("6M UZS a month");
  });

  it("shows the model's own words, as text, with what they are about", () => {
    expect(suggestionText(i18n, { ...base, code: "duty_vague", field: "responsibilities", message: "<b>Be specific</b>" })).toBe(
      "A duty: <b>Be specific</b>",
    );
  });

  it("falls back for a code this version doesn't know", () => {
    expect(suggestionText(i18n, { ...base, code: "new_rule" })).toBe("Something here is worth a second look.");
  });
});
