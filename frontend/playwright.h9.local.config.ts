import { defineConfig } from "@playwright/test";
import employer from "./playwright.employer.config";

// Local only (not committed): the installed Chrome, just the H9 spec and the specs whose screens changed, against a
// second harness on port 4016 (its own database) because another harness already holds 4013.
export default defineConfig({
  ...employer,
  testMatch: ["employer-questions.spec.ts", "employer-applications.spec.ts", "employer-writing.spec.ts"],
  use: { ...employer.use, baseURL: "http://localhost:5177" },
  webServer: {
    command: "pnpm exec vite --host localhost --port 5177 --strictPort",
    url: "http://localhost:5177",
    reuseExistingServer: false,
    timeout: 60000,
    env: { API_PROXY_TARGET: "http://127.0.0.1:4016", VITE_API_URL: "" },
  },
  projects: (employer.projects ?? []).map((p) => ({ ...p, use: { ...p.use, channel: "chrome" } })),
});
