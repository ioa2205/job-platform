import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

/** Isolated landing and authentication-continuation checks; no real providers or applications. */
export default defineConfig({
  ...base,
  testMatch: "landing-public-jobs.spec.ts",
  use: { ...base.use, baseURL: "http://localhost:5177" },
  webServer: {
    command: "pnpm exec vite --host localhost --port 5177 --strictPort",
    url: "http://localhost:5177",
    reuseExistingServer: false,
    timeout: 60000,
    env: { VITE_API_URL: "" },
  },
});
