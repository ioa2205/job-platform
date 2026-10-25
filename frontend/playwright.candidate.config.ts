import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

// A separate port/proxy prevents reuse of the owner's normal dev server or a production API URL.
process.env.CANDIDATE_REAL_API = "1";
export default defineConfig({
  ...base,
  testMatch: "candidate-real-api.spec.ts",
  use: { ...base.use, baseURL: "http://localhost:5175" },
  webServer: {
    command: "pnpm exec vite --host localhost --port 5175 --strictPort",
    url: "http://localhost:5175",
    reuseExistingServer: false,
    timeout: 60000,
    env: { API_PROXY_TARGET: "http://127.0.0.1:4012", VITE_API_URL: "" },
  },
});
