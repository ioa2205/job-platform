import { describe, expect, it } from "vitest";
import { pageCategory } from "./traffic";
import { homeFor } from "@/features/auth/session";

describe("admin and traffic routing", () => {
  it("never includes admin paths or private route identifiers", () => {
    expect(pageCategory("/admin")).toBeNull();
    expect(pageCategory("/admin/users")).toBeNull();
    expect(pageCategory("/api/v1/auth/google/callback")).toBeNull();
    expect(pageCategory("/jobs/private-vacancy-id")).toBe("jobs");
    expect(pageCategory("/auth/callback")).toBe("other");
    expect(pageCategory("/")).toBe("home");
  });
  it("sends admins straight to their dashboard, including before candidate onboarding", () => {
    expect(homeFor({ role: "admin", onboardingStep: "cv" })).toBe("/admin");
    expect(homeFor({ role: "candidate", onboardingStep: "cv" })).toBe("/onboarding");
    expect(homeFor({ role: "candidate", onboardingStep: "done" })).toBe("/today");
  });
});
