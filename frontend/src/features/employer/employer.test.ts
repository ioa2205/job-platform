import { beforeEach, describe, expect, it } from "vitest";
import { candidateHomeFor, homeFor } from "@/features/auth/session";
import { parentTab, showBackButton } from "@/features/telegram/back";
import { workingLanguageFor } from "./language";
import { chooseCompany, pickCompany } from "./selection";
import { isValidStir, stirDigits } from "./stir";
import type { CompanySummary } from "./types";

const company = (id: string, name = id): CompanySummary => ({ id, name, role: "owner", verification: "unverified", suspended: false });

describe("homeFor", () => {
  it("sends people whose home is hiring to the workspace, or to create a company first", () => {
    expect(homeFor({ onboardingStep: "cv", homeWorkspace: "employer", companies: [company("a")] })).toBe("/employer");
    expect(homeFor({ onboardingStep: "cv", homeWorkspace: "employer", companies: [] })).toBe("/employer/start");
  });

  it("keeps candidates and admins where they were", () => {
    expect(homeFor({ onboardingStep: "done", homeWorkspace: "candidate", companies: [company("a")] })).toBe("/today");
    expect(homeFor({ onboardingStep: "cv", homeWorkspace: "candidate", companies: [] })).toBe("/onboarding");
    expect(homeFor({ onboardingStep: "cv", discoveryReady: true })).toBe("/today");
    expect(homeFor({ role: "admin", onboardingStep: "cv", homeWorkspace: "employer", companies: [company("a")] })).toBe("/admin");
  });

  it("switches to job search at the candidate's own starting point", () => {
    expect(candidateHomeFor({ onboardingStep: "done" })).toBe("/today");
    expect(candidateHomeFor({ onboardingStep: "facts" })).toBe("/onboarding");
  });
});

describe("working language", () => {
  it("starts a new company in the language and script the person uses the site in", () => {
    expect(workingLanguageFor("uz-Latn")).toBe("uz_latn");
    expect(workingLanguageFor("uz-Cyrl")).toBe("uz_cyrl");
    expect(workingLanguageFor("ru")).toBe("ru");
    expect(workingLanguageFor("en")).toBe("en");
  });
});

describe("company switcher choice", () => {
  beforeEach(() => chooseCompany(null));

  it("uses the remembered company while the person still belongs to it", () => {
    const companies = [company("a"), company("b")];
    expect(pickCompany(companies, "b")?.id).toBe("b");
  });

  it("falls back to the first company when nothing or something stale is remembered", () => {
    const companies = [company("a"), company("b")];
    expect(pickCompany(companies, null)?.id).toBe("a");
    expect(pickCompany(companies, "gone")?.id).toBe("a");
    expect(pickCompany([], "a")).toBeNull();
  });

  it("stores only the id on this device", () => {
    chooseCompany("b");
    expect(window.localStorage.getItem("employer.company")).toBe("b");
    chooseCompany(null);
    expect(window.localStorage.getItem("employer.company")).toBeNull();
  });
});

describe("Telegram back button in the hiring workspace", () => {
  it("hides on the workspace's main places and returns to Overview from inner pages", () => {
    for (const path of ["/employer", "/employer/company", "/employer/start"]) expect(showBackButton(path)).toBe(false);
    expect(showBackButton("/employer/join")).toBe(true);
    expect(parentTab("/employer/join")).toBe("/employer");
  });
});

describe("STIR", () => {
  it("accepts nine digits typed with spaces or dashes, like the API", () => {
    expect(stirDigits("301 234-567")).toBe("301234567");
    expect(isValidStir("301234567")).toBe(true);
    expect(isValidStir(" 301 234 567 ")).toBe(true);
    expect(isValidStir("30123456")).toBe(false);
    expect(isValidStir("3012345678")).toBe(false);
    expect(isValidStir("30123456a")).toBe(false);
  });
});
