/**
 * HIRING_PLAN.md H3 — the rules code applies around the applicant review, without a database or a model: the
 * checklist and its ids, counts and bands, the fit order, the quote and years checks, and the summary cut.
 */
import { describe, expect, it } from "vitest";
import type { ReviewItem, SubmissionSnapshot } from "../src/db/schema.js";
import {
  BAND_RANK,
  bandOf,
  buildChecklist,
  compareFit,
  countsOf,
  effectiveResult,
  UNREVIEWED_RANK,
  yearsIn,
  type FitRow,
} from "../src/modules/employers/assistant/checklist.js";
import { checkReview, cleanSummary, datedExperienceMonths, rowSummary, __test } from "../src/modules/employers/assistant/review.js";
import { blindText } from "../src/modules/employers/assistant/blind.js";

const NOW = new Date("2026-11-19T12:00:00Z");

describe("checklist", () => {
  it("adds years and languages as must-haves unless a must-have already names them", () => {
    const list = buildChecklist({
      mustHaves: ["1C va Excel", "Hisobot tayyorlash"],
      niceToHaves: ["Rus tili"],
      experienceYearsMin: 2,
      languagesRequired: ["English"],
    });
    expect(list.items.map((i) => [i.kind, i.source])).toEqual([
      ["must", "must_have"],
      ["must", "must_have"],
      ["must", "experience"],
      ["must", "language"],
      ["nice", "nice_to_have"],
    ]);
    expect(list.items[2]).toMatchObject({ text: "At least 2 years of work experience", years: 2 });
    expect(list.items[3]).toMatchObject({ text: "Knows English", language: "English" });

    const named = buildChecklist({ mustHaves: ["3 yil tajriba", "Ingliz tili B2"], experienceYearsMin: 3, languagesRequired: ["English"] });
    expect(named.items.map((i) => i.source)).toEqual(["must_have", "must_have"]);
  });

  it("keeps ids for unchanged lines, ignores order, and changes the hash when a line changes", () => {
    const a = buildChecklist({ mustHaves: ["1C va Excel", "Hisobot tayyorlash"], niceToHaves: [] });
    const reordered = buildChecklist({ mustHaves: ["Hisobot tayyorlash", "1C va Excel"], niceToHaves: [] });
    const edited = buildChecklist({ mustHaves: ["1C va Excel", "Oylik hisobot tayyorlash"], niceToHaves: [] });
    expect(reordered.hash).toBe(a.hash);
    expect(edited.hash).not.toBe(a.hash);
    expect(edited.items[0]!.id).toBe(a.items[0]!.id);
    expect(edited.items[1]!.id).not.toBe(a.items[1]!.id);
    // Case and apostrophes do not make a new line.
    expect(buildChecklist({ mustHaves: ["1c VA excel"] }).items[0]!.id).toBe(a.items[0]!.id);
  });

  it("reads years in Uzbek, Russian and English", () => {
    expect(yearsIn("kamida 3 yil tajriba")).toBe(3);
    expect(yearsIn("Опыт от 2 лет")).toBe(2);
    expect(yearsIn("5+ years in sales")).toBe(5);
    expect(yearsIn("1C va Excel")).toBeNull();
  });
});

describe("counts, bands and order", () => {
  const items = (results: Array<[ReviewItem["kind"], ReviewItem["result"]]>) =>
    results.map(([kind, result], i) => ({ id: `id${i}`, kind, result }));

  it("counts by code: interview lines do not count; the employer's check replaces the model's answer", () => {
    const list = items([
      ["must", "meets"],
      ["must", "partly"],
      ["must", "not_shown"],
      ["must", "interview"],
      ["nice", "meets"],
      ["nice", "not_shown"],
    ]);
    expect(countsOf(list)).toEqual({ mustTotal: 3, mustMet: 1, mustPartly: 1, niceTotal: 2, niceMet: 1 });
    const own = {
      id2: { verdict: "meets" as const, by: null, at: NOW.toISOString() },
      id0: { verdict: "not_met" as const, by: null, at: "" },
    };
    expect(countsOf(list, own)).toMatchObject({ mustMet: 1, mustPartly: 1 });
    expect(effectiveResult(list[0]!, own)).toBe("not_shown");
    expect(effectiveResult(list[2]!, own)).toBe("meets");
  });

  it("bands: all, most (at least half), some, none, no checklist", () => {
    const c = (mustMet: number, mustTotal: number) => ({ mustTotal, mustMet, mustPartly: 0, niceTotal: 0, niceMet: 0 });
    expect(bandOf(c(5, 5))).toBe("all");
    expect(bandOf(c(3, 5))).toBe("most");
    expect(bandOf(c(1, 2))).toBe("most");
    expect(bandOf(c(2, 5))).toBe("some");
    expect(bandOf(c(0, 5))).toBe("none");
    expect(bandOf(c(0, 0))).toBe("no_checklist");
    expect(BAND_RANK.check).toBeGreaterThan(UNREVIEWED_RANK);
  });

  it("fit: must-haves shown, then partly, then nice-to-haves, then who applied first; flagged and unread last", () => {
    const row = (id: string, mustMet: number, mustPartly: number, niceMet: number, day: number, band: FitRow["band"] = "most"): FitRow => ({
      id,
      counts: { mustTotal: 5, mustMet, mustPartly, niceTotal: 2, niceMet },
      band,
      deliveredAt: new Date(NOW.getTime() - day * 86_400_000),
    });
    const rows: FitRow[] = [
      { id: "unread", counts: null, band: null, deliveredAt: new Date(NOW.getTime() - 9 * 86_400_000) },
      row("flagged", 0, 0, 0, 8, "check"),
      row("late", 4, 0, 0, 1),
      row("early", 4, 0, 0, 3),
      row("partly", 3, 2, 0, 5),
      row("nice", 3, 0, 2, 6),
      row("top", 5, 0, 0, 0, "all"),
    ];
    expect([...rows].sort(compareFit).map((r) => r.id)).toEqual(["top", "early", "late", "partly", "nice", "unread", "flagged"]);
  });
});

const cv = (experience: SubmissionSnapshot["cv"]["experience"], summary = "Buxgalter. 1C va Excel dasturlarida ishlayman.") =>
  ({
    fullName: "Dilnoza Karimova",
    headline: "Buxgalter",
    contacts: [{ type: "phone", value: "+998901112233" }],
    summary: { text: summary, factIds: [] },
    experience,
    education: [],
    skills: [
      { text: "1C", factIds: [] },
      { text: "Excel", factIds: [] },
    ],
    languages: [{ text: "Rus tili", factIds: [] }],
    certificates: [],
  }) as SubmissionSnapshot["cv"];

describe("code checks after the model", () => {
  const checklist = buildChecklist({ mustHaves: ["1C va Excel", "2 yil tajriba", "Soliq hisobotlari"], niceToHaves: ["Rus tili"] });
  const [excel, years, tax, russian] = checklist.items.map((i) => i.id) as [string, string, string, string];

  it("turns an answer without the CV's exact words into not shown, and short dated experience into partly", () => {
    const snap = {
      fullName: "Dilnoza Karimova",
      cv: cv([{ factId: "f1", title: "Buxgalter", company: "Savdo MChJ", period: "2025-06 — hozir", bullets: [] }]),
    };
    const blind = blindText(snap.cv, null, { names: [snap.fullName] }).text;
    const out = checkReview(
      {
        summary: "Dilnoza Karimova buxgalter bo'lib ishlaydi.",
        items: [
          { id: excel, result: "meets", quote: "1C va Excel dasturlarida", note: null },
          { id: years, result: "meets", quote: "Buxgalter", note: null },
          { id: tax, result: "meets", quote: "soliq hisobotlarini topshirganman", note: "Invented." },
          { id: "abcdefabcdef", result: "meets", quote: "1C", note: null },
        ],
      },
      checklist,
      blind,
      snap,
      NOW,
    );
    const by = Object.fromEntries(out.items.map((i) => [i.id, i]));
    expect(by[excel]).toMatchObject({ result: "meets", quote: "1C va Excel dasturlarida" });
    expect(by[years]).toMatchObject({ result: "partly", adjusted: "years_short" });
    expect(by[tax]).toMatchObject({ result: "not_shown", quote: null, note: null, adjusted: "no_quote" });
    // Left out by the model: not shown. Invented ids are ignored.
    expect(by[russian]!.result).toBe("not_shown");
    expect(out.items).toHaveLength(4);
    // The summary is cut where the name starts, so nothing is left.
    expect(out.summary).toBeNull();
  });

  it("keeps meets for years when dated jobs add up, overlaps counted once", () => {
    const months = datedExperienceMonths(
      {
        experience: [
          { factId: "fA", title: "A", company: null, period: "03.2021 – 12.2022", bullets: [] },
          { factId: "fB", title: "B", company: null, period: "2022-06 — present", bullets: [] },
          { factId: "fC", title: "C", company: null, period: null, bullets: [] },
        ],
      },
      NOW,
    );
    expect(months).toBe(69);
    expect(datedExperienceMonths({ experience: [{ factId: "fA", title: "A", company: null, period: "2019", bullets: [] }] }, NOW)).toBe(12);
    expect(__test.monthsIn("Mar 2021 – Iyun 2023").map((m) => m.at % 12)).toEqual([2, 5]);
  });

  it("cuts the summary to four sentences and 400 characters, and before a placeholder", () => {
    expect(cleanSummary("One. Two. Three. Four. Five.")).toBe("One. Two. Three. Four.");
    expect(cleanSummary("Works as an accountant. Contact [phone] for more.")).toBe("Works as an accountant. Contact");
    const long = cleanSummary(`${"word ".repeat(120)}end.`);
    expect(long.length).toBeLessThanOrEqual(400);
    expect(long.endsWith("…")).toBe(true);
    expect(rowSummary("x".repeat(100))).toHaveLength(100);
    expect(rowSummary(`${"word ".repeat(60)}`)!.length).toBeLessThanOrEqual(160);
    expect(rowSummary(null)).toBeNull();
  });

  it("puts only checklist ids and the blind CV in the prompt", () => {
    const snap = { fullName: "Dilnoza Karimova", cv: cv([]) };
    const text = __test.prompt(blindText(snap.cv, "Salom, men Dilnoza", { names: [snap.fullName] }).text, checklist.items);
    expect(text).toContain(`${excel} | must-have | 1C va Excel`);
    expect(text).toContain(`${russian} | nice to have | Rus tili`);
    expect(text).not.toMatch(/Dilnoza|Karimova|998901112233/);
  });
});
