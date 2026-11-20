import { describe, expect, it } from "vitest";
import type { NotificationItem } from "@/api/types";
import { createTranslator } from "@/i18n";
import { notificationTarget, notificationText } from "@/features/notifications/notifications";
import { readerLanguage, translated, translationFor, type VacancyTranslation } from "@/features/jobs/translation";
import { diagnosticAction, diagnosticBody, reachText, translationForm, type Diagnostic, type Reach } from "./reach";

const en = createTranslator("en");
const ru = createTranslator("ru");

describe("the reach line (HIRING_PLAN.md H10)", () => {
  const reach = (over: Partial<Reach>): Reach => ({ status: "ok", fits: 40, activeThisWeek: 10, ...over });
  it("says rounded numbers, and words where the data can't support one", () => {
    expect(reachText(reach({}), en)).toBe("About 40+ active candidates fit this vacancy; 10+ of them were active this week.");
    expect(reachText(reach({ fits: 1200, activeThisWeek: null }), en)).toContain("About 1,200+ active candidates");
    expect(reachText(reach({ activeThisWeek: null }), en)).toContain("fewer than 10 of them were active");
    expect(reachText(reach({ fits: null, activeThisWeek: null }), en)).toContain("Fewer than 10 active candidates fit it");
    expect(reachText(reach({ status: "small_platform", fits: null, activeThisWeek: null }), en)).toBe(
      "Reach shows once more candidates have joined.",
    );
    expect(reachText(reach({ status: "timeout", fits: null, activeThisWeek: null }), en)).toContain("couldn’t count");
    expect(reachText(reach({ status: "incomplete", fits: null, activeThisWeek: null }), ru)).toBe(
      "Добавьте название, чтобы увидеть охват.",
    );
  });
});

describe("diagnostic cards", () => {
  const d = (code: Diagnostic["code"], field: string | null, params: Diagnostic["params"] = {}): Diagnostic => ({ code, field, params });
  it("send each one to the section that fixes it, or to the review queue", () => {
    expect(diagnosticAction(d("pay_missing", "salary"))).toEqual({ kind: "edit", section: "posting-pay" });
    expect(diagnosticAction(d("low_open_rate", "title"))).toEqual({ kind: "edit", section: "posting-role" });
    expect(diagnosticAction(d("low_apply_rate", "description"))).toEqual({ kind: "edit", section: "posting-role" });
    expect(diagnosticAction(d("few_fit", "mustHaves"))).toEqual({ kind: "edit", section: "posting-need" });
    expect(diagnosticAction(d("language_gate", "languagesRequired"))).toEqual({ kind: "edit", section: "posting-need" });
    expect(diagnosticAction(d("slow_answers", null, { days: 6 }))).toEqual({ kind: "review" });
  });
  it("fill in the stored numbers in the reader's format", () => {
    expect(diagnosticBody(d("pay_below_market", "salary", { median: 11_000_000, sample: 12 }), en)).toBe(
      "Similar vacancies here pay about 11,000,000 so‘m a month (median of 12).",
    );
    expect(diagnosticBody(d("low_open_rate", "title", { suggested: 40, share: 0 }), en)).toContain("40+ people; 0% or fewer");
    expect(diagnosticBody(d("language_gate", "languagesRequired", { language: "English", share: 20 }), en)).toContain("20% of people");
    expect(diagnosticBody(d("too_many_must_haves", "mustHaves", { count: 8, advised: 6 }), en)).toContain("8 must-haves; 6 or fewer");
    expect(diagnosticBody(d("slow_answers", null, { days: 1 }), en)).toBe("Applicants wait 1 day for a first answer.");
    expect(diagnosticBody(d("slow_answers", null, { days: 5 }), ru)).toBe("Кандидаты ждут первого ответа 5 дней.");
    expect(diagnosticBody({ code: "unknown" as Diagnostic["code"], field: null, params: {} }, en)).toBeNull();
  });
});

describe("the translation form", () => {
  it("pairs every line with the original's, empty when there is no translation yet", () => {
    const original = { title: "Buxgalter", description: "Matn", responsibilities: ["a", "b"], requirements: ["c"], benefits: [] };
    expect(translationForm(undefined, original)).toEqual({
      title: "",
      description: "",
      responsibilities: ["", ""],
      requirements: [""],
      benefits: [],
    });
    const entry = {
      language: "ru" as const,
      title: "Бухгалтер",
      description: "Текст",
      responsibilities: ["а"],
      requirements: ["в"],
      benefits: [],
      source: "machine" as const,
      outdated: true,
      replacedEdit: false,
      translatedAt: "2026-11-20T10:00:00Z",
    };
    expect(translationForm(entry, original).responsibilities).toEqual(["а", ""]);
  });
});

describe("the candidate's language", () => {
  const ruText: VacancyTranslation = {
    title: "Бухгалтер",
    description: "Текст",
    responsibilities: ["Учёт"],
    requirements: ["1С", "Excel"],
    benefits: [],
    source: "machine",
  };
  const v = {
    title: "Buxgalter",
    description: "Matn",
    responsibilities: ["Hisob"],
    requirements: ["1C"],
    benefits: [],
    translations: { ru: ruText },
  };
  it("reads Uzbek for both Uzbek scripts, Russian for Russian and the original in English", () => {
    expect(readerLanguage("uz-Latn")).toBe("uz_latn");
    expect(readerLanguage("uz-Cyrl")).toBe("uz_latn");
    expect(readerLanguage("ru")).toBe("ru");
    expect(readerLanguage("en")).toBeNull();
    expect(translationFor(v, "ru")).toBe(ruText);
    expect(translationFor(v, "uz-Latn")).toBeNull();
    expect(translationFor(v, "en")).toBeNull();
  });
  it("swaps the text and keeps a list that doesn't pair with the original", () => {
    const shown = translated(v, ruText);
    expect(shown.title).toBe("Бухгалтер");
    expect(shown.responsibilities).toEqual(["Учёт"]);
    expect(shown.requirements).toEqual(["1C"]);
    expect(translated(v, null)).toBe(v);
  });
});

describe("the invitation in the inbox", () => {
  const item: NotificationItem = {
    id: "n",
    kind: "employer_invitation",
    data: { invitationId: "i", companyId: "c", vacancyId: "v 1", title: "Bosh buxgalter", company: "Oila Market" },
    deliveredVia: [],
    readAt: null,
    createdAt: "2026-11-20T08:00:00.000Z",
  };
  it("names the company and opens the job", () => {
    expect(notificationText(item, en)).toBe("Oila Market, where you applied before, invites you to apply: Bosh buxgalter.");
    expect(notificationText(item, createTranslator("uz-Latn"))).toContain("Siz avval ariza bergan Oila Market");
    expect(notificationTarget(item)).toBe("/jobs/v%201");
  });
});
