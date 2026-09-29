import { expect, type Page } from "@playwright/test";

export const csrf = { "X-Requested-With": "fetch" };
export const password = "Morning-stack-journey-2026!";

export async function finishOnboarding(page: Page) {
  const response = await page.request.put("/api/v1/profile/preferences", {
    headers: csrf,
    data: {
      targetRoles: ["Product designer"],
      salaryMin: null,
      salaryCurrency: "UZS",
      salaryPeriod: "month",
      locations: ["Tashkent"],
      workFormats: [],
      schedules: [],
      dealBreakers: [],
      blockedCompanies: [],
      alertMinScore: 60,
      instantAlerts: true,
      digestHour: 9,
    },
  });
  expect(response.ok()).toBeTruthy();
}

export async function register(page: Page, prefix: string) {
  const response = await page.request.post("/api/v1/auth/register", {
    headers: csrf,
    data: {
      email: `e2e-${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`,
      password,
      displayName: "Aziza Karimova",
      locale: "en",
    },
  });
  expect(response.status()).toBe(201);
}
