import { expect, test, type Page, type TestInfo } from "@playwright/test";

const password = "Morning-stack-jobs-2026!";
const csrf = { "X-Requested-With": "fetch" };
let vacancyId: string;
let matchId: string;

test.beforeEach(async ({ page }) => {
  test.setTimeout(180_000);
  const email = `e2e-jobs-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  const registered = await page.request.post("/api/v1/auth/register", {
    headers: csrf,
    data: { email, password, displayName: "Aziza Karimova", locale: "en" },
  });
  expect(registered.status()).toBe(201);
  const preferences = await page.request.put("/api/v1/profile/preferences", {
    headers: csrf,
    data: {
      targetRoles: ["Product designer"],
      salaryMin: 10_000_000,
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
  expect(preferences.ok()).toBeTruthy();
  const job = await page.request.post("/api/v1/vacancies/manual", {
    headers: csrf,
    timeout: 60_000,
    data: {
      text: "Product Designer — Meridian (Toshkent, gibrid)\nMeridian jamoasiga Product Designer kerak.\nTalablar: marketplace yoki e-commerce sohasida 2+ yil tajriba, Figma, prototiplash.\nIsh haqi: 14–18 mln so‘m oyiga. Rezyume: hr@meridian-test.uz",
    },
  });
  expect(job.ok()).toBeTruthy();
  ({ vacancyId, matchId } = await job.json());
});

test.afterEach(async ({ page }) => {
  const removed = await page.request.delete("/api/v1/auth/me", { headers: csrf, data: { confirm: "DELETE", password } });
  expect(removed.ok()).toBeTruthy();
});

/** Optional six-shot visual pass, once per screen and size; no language screenshot matrix. */
async function inspectLayout(page: Page, info: TestInfo, name: string) {
  if (!process.env.JOBS_SCREENSHOTS) return;
  await page.evaluate(() => document.fonts.ready);
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport);
    await page.screenshot({ path: info.outputPath(`${name}-${viewport.width}.png`), fullPage: true, animations: "disabled" });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

test("jobs: save, inspect, start an application, and return to Today", async ({ page }, info) => {
  await page.goto("/jobs");
  const card = page.getByRole("article").filter({ has: page.locator(`a[href="/jobs/${vacancyId}"]`) });
  await expect(page.getByRole("link", { name: /Fits you/ })).toHaveAttribute("aria-current", "page");
  await expect(card).toBeVisible();
  await inspectLayout(page, info, "jobs");
  await card.getByRole("button", { name: /Save Product Designer/ }).click();
  await expect(page.getByRole("link", { name: "Saved 1", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Saved 1", exact: true }).click();
  await expect(card).toBeVisible();
  await card.getByRole("link", { name: "Product Designer at Meridian", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/jobs/${vacancyId}`));
  await expect(page.getByRole("heading", { level: 1, name: "Product Designer", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "My read" })).toBeVisible();
  await expect(page.getByText("14–18M UZS", { exact: true })).toBeVisible();
  await inspectLayout(page, info, "job-detail");
  const starting = page.waitForResponse(
    (response) => response.url().endsWith(`/matches/${matchId}/applications`) && response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  const response = await starting;
  expect(response.ok()).toBeTruthy();
  const { application } = await response.json();
  await expect(page.getByRole("status").filter({ hasText: "Preparing your application:" })).toBeVisible();
  expect((await page.request.get(`/api/v1/applications/${application.id}`)).ok()).toBeTruthy();
  await page.goto("/today");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await inspectLayout(page, info, "today");
});

test("jobs: report a vacancy from its detail page", async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 360, height: 780 });
  await page.goto(`/jobs/${vacancyId}`);
  // The title is "Product Designer" when AI reads the post and its whole first line when the rules do.
  await expect(page.getByRole("heading", { level: 1, name: /^Product Designer/ })).toBeVisible();
  await page.getByRole("button", { name: "Report this vacancy" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("The employer is never told who reported.");
  await expect(dialog.getByRole("button", { name: "Send report" })).toBeDisabled();
  await dialog.getByLabel("They ask for money, a deposit or card details").check();
  await dialog.getByLabel("What happened? (optional)").fill("They asked me to pay for training first");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const sent = page.waitForResponse((r) => r.url().endsWith(`/vacancies/${vacancyId}/report`) && r.request().method() === "POST");
  await dialog.getByRole("button", { name: "Send report" }).click();
  const response = await sent;
  expect(response.status()).toBe(200);
  expect((await response.json()).report).toMatchObject({ reason: "asks_for_money", status: "open" });
  await expect(dialog).toContainText("Thank you. We will check it.");
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();
});
