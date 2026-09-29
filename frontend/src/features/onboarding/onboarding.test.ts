import { describe, expect, it } from "vitest";
import type { Fact } from "@/api/types";
import { homeFor } from "@/features/auth/session";
import { answersToCv, checkCvFile } from "./cvFile";
import { descriptionOf, groupFacts, openQuestions, periodOf, jobOf } from "./facts";
import { addUnique, groupDigits, salaryDigits, suggestFromFacts } from "./preferences";

const fact = (kind: Fact["kind"], text: string, data: Record<string, unknown> = {}, status: Fact["status"] = "suggested"): Fact => ({
  id: `${kind}-${text}`,
  kind,
  text,
  data,
  source: "cv",
  status,
  createdAt: "2026-09-28T00:00:00.000Z",
});

describe("onboarding", () => {
  it("preserves imported work descriptions and legacy bullets when opening the editor", () => {
    expect(descriptionOf(fact("experience", "Designer\nLaunched 3 products"))).toBe("Launched 3 products");
    expect(
      descriptionOf(fact("experience", "Designer", { description: "Led a team", bullets: ["Led a team", "Shipped 2 releases", null] })),
    ).toBe("Led a team\nShipped 2 releases");
  });
  it("sends unfinished accounts to setup", () => {
    expect(homeFor({ onboardingStep: "cv" })).toBe("/onboarding");
    expect(homeFor({ onboardingStep: "done" })).toBe("/today");
  });

  it("checks CV files before sending", () => {
    expect(checkCvFile({ name: "cv.pdf", size: 1000, type: "application/pdf" })).toBeNull();
    expect(checkCvFile({ name: "CV.DOCX", size: 1000, type: "" })).toBeNull();
    expect(checkCvFile({ name: "cv.doc", size: 1000, type: "application/msword" })).toBe("wrongType");
    expect(checkCvFile({ name: "scan.jpg", size: 11 * 1024 * 1024, type: "image/jpeg" })).toBe("tooBig");
    expect(checkCvFile({ name: "cv.pdf", size: 0, type: "application/pdf" })).toBe("empty");
  });

  it("turns answers into a plain-text CV, skipping empty ones", () => {
    expect(
      answersToCv([
        { question: "Role?", answer: " Accountant " },
        { question: "City?", answer: "  " },
      ]),
    ).toBe("Role?\nAccountant");
  });

  it("groups kept facts and hides rejected ones", () => {
    const groups = groupFacts([
      fact("experience", "Designer"),
      fact("skill", "Figma"),
      fact("skill", "Excel", {}, "rejected"),
      fact("language", "Russian"),
      fact("summary", "", { totalYears: null }),
      fact("education", "TSUE"),
    ]);
    expect(groups.experience).toHaveLength(1);
    expect(groups.skills.map((f) => f.text)).toEqual(["Figma"]);
    expect(groups.other.map((f) => f.kind)).toEqual(["education"]);
  });

  it("shows job periods with years only", () => {
    const job = jobOf(fact("experience", "x", { title: "Designer", company: "Bozor", start: "2024-03", end: null, current: true }));
    expect(periodOf(job, "now")).toBe("2024 – now");
    expect(periodOf({ ...job, start: null, current: false }, "now")).toBe("");
  });

  it("drops questions already answered", () => {
    expect(openQuestions(["Portfolio?", "Driving licence?"], [fact("other", "https://a.uz", { question: "Portfolio?" })])).toEqual([
      "Driving licence?",
    ]);
  });

  it("suggests roles, city and the current employer from kept facts", () => {
    const hint = suggestFromFacts([
      fact("experience", "a", { title: "Product Designer", company: "Hamyon", start: "2022", current: false }),
      fact("experience", "b", { title: "Senior Product Designer", company: "Bozor", start: "2024", current: true }),
      fact("location", "Tashkent, Uzbekistan", { city: "Tashkent" }),
      fact("experience", "c", { title: "Intern", company: "X", start: "2020" }, "rejected"),
    ]);
    expect(hint).toEqual({ roles: ["Senior Product Designer", "Product Designer"], cities: ["Tashkent"], employer: "Bozor" });
  });

  it("formats salary input", () => {
    expect(salaryDigits("012 000 000 so'm")).toBe("12000000");
    expect(groupDigits("12000000").replaceAll(String.fromCharCode(0xa0), " ")).toBe("12 000 000");
    expect(addUnique(["Designer"], "designer")).toEqual(["Designer"]);
  });
});
