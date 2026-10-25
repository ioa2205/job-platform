import { expect, test, type Page } from "@playwright/test";
import type { User } from "../src/api/types";
import type { Analytics } from "../src/features/admin/queries";

const owner: User = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "admin@example.com",
  phone: null,
  displayName: "Platform owner",
  avatarUrl: null,
  locale: "en",
  role: "admin",
  paused: false,
  onboardingStep: "cv",
  discoveryReady: false,
  telegram: { linked: false, username: null },
  google: { linked: false },
  hasPassword: true,
  createdAt: "2026-09-01T00:00:00Z",
};

function report(days = 30): Analytics {
  return {
    costControls: {
      enabled: true,
      mainModel: "gemini-3.8-flash",
      fastModel: "gemini-3.1-flash-lite",
      resetAt: "2026-10-01T00:00:00Z",
      userDailyUsd: 0.5,
      budgets: [
        { scope: "ingestion", limitUsd: 2, chargedUsd: 0.12, reservedUsd: 0.01, remainingUsd: 1.87 },
        { scope: "candidate", limitUsd: 5, chargedUsd: 0.03, reservedUsd: 0, remainingUsd: 4.97 },
      ],
      scopes: [
        { scope: "ingestion", calls: 100, estimatedCostUsd: 0.12, unknownUsage: 1 },
        { scope: "candidate", calls: 5, estimatedCostUsd: 0.03, unknownUsage: 0 },
      ],
      processing: [],
      sources: [{ id: "source1", name: "Test Jobs", posts: 240, extracted: 120, cacheHits: 48, estimatedCostUsd: 0.12 }],
      escalations: 8,
      deferred: 2,
      stale: 39,
      cacheHits: 48,
      avoidedCalls: 90,
    },
    generatedAt: "2026-09-30T08:00:00Z",
    timezone: "Asia/Tashkent",
    from: "2026-08-31T19:00:00Z",
    to: "2026-09-30T08:00:00Z",
    collectionStartedAt: "2026-09-01T00:00:00Z",
    current: {
      users: 184,
      onboarded: 129,
      paused: 8,
      gmailActive: 73,
      gmailReconnect: 2,
      activeVacancies: 842,
      queuedListings: 12,
      failedListings: 3,
    },
    period: {
      visits: 1286,
      pageViews: 3920,
      activeAccounts: 108,
      registrations: 64,
      cohortComplete: 42,
      applications: 96,
      submitted: 71,
      matches: 540,
      interviews: 12,
    },
    daily: Array.from({ length: days }, (_, i) => ({
      date: `2026-09-${String(31 - days + i).padStart(2, "0")}`,
      visits: 12 + ((i * 17) % 61),
      pageViews: 60,
      registrations: 1 + (i % 5),
      calls: 20,
      failures: i % 7 === 0 ? 1 : 0,
      inputTokens: 18000 + i * 900,
      outputTokens: 3000 + i * 200,
    })),
    pages: [
      { name: "home", count: 1400 },
      { name: "jobs", count: 1200 },
      { name: "today", count: 800 },
    ],
    applicationStatuses: [
      { name: "submitted", count: 71 },
      { name: "prepared", count: 25 },
    ],
    onboarding: [
      { name: "done", count: 129 },
      { name: "cv", count: 42 },
      { name: "facts", count: 13 },
    ],
    ai: [
      {
        task: "vacancy_extract",
        provider: "gemini",
        model: "gemini-2.5-flash",
        calls: 580,
        failures: 3,
        inputTokens: 890400,
        outputTokens: 129000,
        estimatedCostUsd: 0.58962,
      },
      {
        task: "cv_extract",
        provider: "custom",
        model: "unknown-model",
        calls: 4,
        failures: 0,
        inputTokens: 1400,
        outputTokens: 300,
        estimatedCostUsd: null,
      },
    ],
    estimatedCostUsd: 0.58962,
    unpricedModels: ["unknown-model"],
    channels: [{ channel: "email", failures: 2, degradedUntil: "2026-09-30T10:00:00Z", lastSuccessAt: "2026-09-30T06:00:00Z" }],
  };
}

async function setup(page: Page, role: "admin" | "candidate" = "admin") {
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({ json: { user: { ...owner, role, onboardingStep: role === "admin" ? "cv" : "done" } } }),
  );
  await page.route("**/api/v1/admin/analytics?*", (route) =>
    route.fulfill({ json: report(Number(new URL(route.request().url()).searchParams.get("days"))) }),
  );
  await page.route("**/api/v1/admin/directory?*", (route) => {
    const query = new URL(route.request().url()).searchParams.get("q");
    return route.fulfill({
      json: {
        items: query
          ? []
          : [
              {
                id: owner.id,
                email: owner.email,
                displayName: owner.displayName,
                telegramUsername: null,
                role: "admin",
                onboardingStep: "cv",
                paused: false,
                createdAt: owner.createdAt,
                lastSeenAt: "2026-09-30T08:00:00Z",
                tokens: 65000,
              },
            ],
        total: query ? 0 : 1,
        page: 1,
        pageSize: 25,
      },
    });
  });
  await page.route("**/api/v1/admin/sources", (route) =>
    route.fulfill({
      json: {
        items: [
          {
            id: owner.id,
            kind: "telegram_channel",
            market: "uz",
            handle: "@design_jobs",
            title: "Design jobs",
            tags: [],
            enabled: true,
            lastCheckedAt: "2026-09-30T07:55:00Z",
            lastSuccessAt: "2026-09-30T07:00:00Z",
            lastError: null,
            consecutiveFailures: 2,
            itemsCollected: 460,
          },
        ],
      },
    }),
  );
}

test("admin reports, date selection, export, directory and operations fit desktop and mobile", async ({ page }, testInfo) => {
  await setup(page);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Platform overview" })).toBeVisible();
  await expect(page.getByText("1,286", { exact: true })).toBeVisible();
  await expect(page.getByText(/Cost excludes unpriced models/)).toBeVisible();
  await page.getByLabel("Reporting period").selectOption("7");
  await expect.poll(() => page.locator("svg[role=img] rect").count()).toBe(14);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export daily CSV" }).click();
  expect((await download).suggestedFilename()).toMatch(/^admin-daily-.*\.csv$/);
  await page.screenshot({ path: testInfo.outputPath("admin-overview.png"), fullPage: true });
  await page.getByRole("button", { name: "Traffic", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Where people go" })).toBeVisible();
  await page.locator("summary").filter({ hasText: "View daily data" }).click();
  await expect(page.getByRole("table", { name: "View daily data" })).toBeVisible();
  await page.getByRole("button", { name: "AI usage", exact: true }).click();
  await expect(page.getByRole("table", { name: "Usage by task and model" })).toContainText("unknown-model");
  await expect(page.getByRole("table", { name: "Spending controls", exact: true })).toContainText("Shared job catalogue");
  await expect(page.getByText(/Routine extraction:/)).toContainText("gemini-3.1-flash-lite");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("admin-cost-controls.png"), fullPage: true });
  await page.getByRole("button", { name: "People", exact: true }).click();
  await expect(page.getByRole("table", { name: "People" })).toContainText("admin@example.com");
  await page.getByRole("searchbox").fill("missing");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByRole("heading", { name: "No accounts found" })).toBeVisible();
  await page.getByRole("button", { name: "Operations", exact: true }).click();
  await expect(page.getByRole("table", { name: "Job sources" })).toContainText("Needs attention");
  await page.screenshot({ path: testInfo.outputPath("admin-operations.png"), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});

test("candidates cannot open the admin interface", async ({ page }) => {
  await setup(page, "candidate");
  let reports = 0;
  page.on("request", (request) => {
    if (request.url().includes("/admin/analytics")) reports++;
  });
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/today$/);
  expect(reports).toBe(0);
});

test("admin API errors show a retry state rather than empty statistics", async ({ page }) => {
  await setup(page);
  await page.route("**/api/v1/admin/analytics?*", (route) =>
    route.fulfill({ status: 403, json: { error: { code: "forbidden", message: "Admin required" } } }),
  );
  await page.goto("/admin");
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.getByRole("button", { name: /Try again|Retry/ })).toBeVisible();
  await expect(page.getByText("1,286", { exact: true })).toHaveCount(0);
});
