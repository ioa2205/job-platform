import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

/** Isolated fake-API browser checks; never reuses the owner's dev server. */
export default defineConfig({
  ...base,
  testMatch: "cv-downloads.spec.ts",
  use: { ...base.use, baseURL: "http://localhost:5176" },
  webServer: {
    command: "pnpm exec vite --host localhost --port 5176 --strictPort",
    url: "http://localhost:5176",
    reuseExistingServer: false,
    timeout: 60000,
    env: { VITE_API_URL: "" },
  },
});
