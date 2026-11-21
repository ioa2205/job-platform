import { defineConfig } from "@playwright/test";
import employer from "./playwright.employer.config";

// Local only (not committed): the installed Chrome, just the H7 spec.
export default defineConfig({
  ...employer,
  testMatch: ["employer-interviews.spec.ts"],
  projects: (employer.projects ?? []).map((p) => ({ ...p, use: { ...p.use, channel: "chrome" } })),
});
