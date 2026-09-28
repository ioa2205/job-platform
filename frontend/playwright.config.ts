import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests run against the real backend: start it first (`cd backend && pnpm dev`).
 * The frontend dev server is started here (or reused if already running).
 */
export default defineConfig({
  testDir: "./e2e",
  // The dev server compiles each route on first visit; give assertions room for that.
  expect: { timeout: 10_000 },
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: "http://localhost:5173",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    { name: "phone", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    command: "pnpm dev",
    url: "http://localhost:5173",
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
