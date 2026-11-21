import { defineConfig } from "@playwright/test";
import employer from "./playwright.employer.config";

// Local only (not committed): the installed Chrome, the H10 spec and the specs whose screens changed, against a third
// harness on port 4017 (its own database) because older harnesses hold 4013 and 4016.
export default defineConfig({
  ...employer,
  testMatch: ["employer-reach.spec.ts", "employer-writing.spec.ts", "employer-questions.spec.ts"],
  use: { ...employer.use, baseURL: "http://localhost:5178" },
  webServer: {
    command: "pnpm exec vite --host localhost --port 5178 --strictPort",
    url: "http://localhost:5178",
    reuseExistingServer: false,
    timeout: 60000,
    env: { API_PROXY_TARGET: "http://127.0.0.1:4017", VITE_API_URL: "" },
  },
  projects: (employer.projects ?? []).map((p) => ({ ...p, use: { ...p.use, channel: "chrome" } })),
});
