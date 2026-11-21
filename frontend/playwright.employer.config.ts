import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

// Applications on the platform (M5), claiming collected vacancies (M8, EMPLOYER_ADMIN_PLAN.md) and writing with the
// assistant (HIRING_PLAN.md H2) against backend/src/scripts/employer-test-server.ts on port 4013. A separate port and
// proxy prevent reuse of the owner's normal dev server or a production API URL.
process.env.EMPLOYER_REAL_API = "1";
export default defineConfig({
  ...base,
  testMatch: [
    "employer-applications.spec.ts",
    "employer-claims.spec.ts",
    "employer-writing.spec.ts",
    "employer-review.spec.ts",
    "employer-answering.spec.ts",
    "employer-added.spec.ts",
    "employer-interviews.spec.ts",
    "employer-day.spec.ts",
    "employer-questions.spec.ts",
    "employer-reach.spec.ts",
    "employer-brand.spec.ts",
  ],
  use: { ...base.use, baseURL: "http://localhost:5176" },
  webServer: {
    command: "pnpm exec vite --host localhost --port 5176 --strictPort",
    url: "http://localhost:5176",
    reuseExistingServer: false,
    timeout: 60000,
    env: { API_PROXY_TARGET: "http://127.0.0.1:4013", VITE_API_URL: "" },
  },
});
