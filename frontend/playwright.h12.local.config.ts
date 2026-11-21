import { defineConfig } from "@playwright/test";
import employer from "./playwright.employer.config";

// Local only (not committed): the installed Chrome, the H12 spec and the specs whose screens changed, against a
// harness on port 4019 (its own database) so it never meets an older harness.
export default defineConfig({
  ...employer,
  testMatch: ["employer-team.spec.ts", "employer-added.spec.ts", "employer-workspace.spec.ts"],
  use: { ...employer.use, baseURL: "http://localhost:5180" },
  webServer: {
    command: "pnpm exec vite --host localhost --port 5180 --strictPort",
    url: "http://localhost:5180",
    reuseExistingServer: false,
    timeout: 60000,
    env: { API_PROXY_TARGET: "http://127.0.0.1:4019", VITE_API_URL: "" },
  },
  projects: (employer.projects ?? []).map((p) => ({ ...p, use: { ...p.use, channel: "chrome" } })),
});
