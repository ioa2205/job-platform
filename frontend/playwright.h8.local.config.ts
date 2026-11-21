import { defineConfig } from "@playwright/test";
import employer from "./playwright.employer.config";

// Local only (not committed): the installed Chrome, just the H8 spec (and the specs whose Overview text changed).
export default defineConfig({
  ...employer,
  testMatch: ["employer-day.spec.ts", "employer-applications.spec.ts", "employer-workspace.spec.ts"],
  projects: (employer.projects ?? []).map((p) => ({ ...p, use: { ...p.use, channel: "chrome" } })),
});
