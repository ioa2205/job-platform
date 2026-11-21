import { defineConfig } from "@playwright/test";
import employer from "./playwright.employer.config";

// Local only (not committed): the installed Chrome, the H11 spec and the specs whose screens changed, against a
// harness on port 4018 (its own database) so it never meets an older harness.
export default defineConfig({
  ...employer,
  testMatch: ["employer-brand.spec.ts", "employer-reach.spec.ts"],
  use: { ...employer.use, baseURL: "http://localhost:5179" },
  webServer: {
    command: "pnpm exec vite --host localhost --port 5179 --strictPort",
    url: "http://localhost:5179",
    reuseExistingServer: false,
    timeout: 60000,
    env: { API_PROXY_TARGET: "http://127.0.0.1:4018", VITE_API_URL: "" },
  },
  projects: (employer.projects ?? []).map((p) => ({ ...p, use: { ...p.use, channel: "chrome" } })),
});
