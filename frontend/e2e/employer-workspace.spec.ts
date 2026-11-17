import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

/**
 * The hiring workspace (EMPLOYER_ADMIN_PLAN.md → M1). Needs the backend with EMPLOYER_SIDE=on.
 * Accounts are created and deleted through the API, as in the other specs (Telegram and SMS sign-up need devices).
 */
const password = "Hiring-workspace-2026!";
const csrf = { "X-Requested-With": "fetch" };

async function register(request: APIRequestContext, name: string) {
  const email = `e2e-employer-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  const response = await request.post("/api/v1/auth/register", {
    headers: csrf,
    data: { email, password, displayName: name, locale: "en" },
  });
  expect(response.status()).toBe(201);
}

async function deleteAccount(request: APIRequestContext) {
  await request.delete("/api/v1/auth/me", { headers: csrf, data: { confirm: "DELETE", password } });
}

async function noHorizontalOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

async function openAccountMenu(page: Page) {
  await page
    .getByRole("button", { name: /^Account:/ })
    .last()
    .click();
}

test("an employer creates a company, edits it, invites a recruiter, and switches workspaces", async ({ page, browser, isMobile }) => {
  test.setTimeout(120_000);
  const config = await (await page.request.get("/api/v1/auth/config")).json();
  test.skip(!config.employerEnabled, "Start the backend with EMPLOYER_SIDE=on");
  await page.addInitScript(() => window.localStorage.getItem("ui.locale") || window.localStorage.setItem("ui.locale", "en"));

  // Landing → employers page → "Post a vacancy" goes through web sign-up and keeps the destination.
  await page.goto("/");
  if (isMobile) await page.getByRole("contentinfo").getByRole("link", { name: "For employers" }).click();
  else await page.getByRole("link", { name: "For employers" }).first().click();
  await expect(page).toHaveURL(/\/employers$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Hire from prepared applications/);
  await noHorizontalOverflow(page);
  await page.getByRole("link", { name: "Post a vacancy" }).click();
  await expect(page).toHaveURL(/\/signup\?next=%2Femployer%2Fstart$/);

  await register(page.request, "Malika Owner");
  await page.goto("/employer/start");
  await expect(page.getByRole("heading", { level: 1, name: "Set up your company" })).toBeVisible();
  await noHorizontalOverflow(page);
  await page.getByLabel("Company name").fill("Oila Market");
  await page.getByText("A recruiting agency").click();
  await page.getByLabel(/^City/).fill("Toshkent");
  await page.getByRole("button", { name: "Create the company" }).click();

  // Overview: no candidate setup banner in the hiring workspace.
  await expect(page).toHaveURL(/\/employer$/);
  await expect(page.getByRole("heading", { level: 1, name: "Welcome, Oila Market." })).toBeVisible();
  await expect(page.getByRole("link", { name: "Oila Market: Not verified" })).toBeVisible();
  await expect(page.getByText(/Finish setting up|finish setup/i)).toHaveCount(0);
  await noHorizontalOverflow(page);

  // Company: edit the profile.
  await page.getByRole("link", { name: "Finish the company profile" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Company" })).toBeVisible();
  await page.getByLabel(/^Website/).fill("https://oila.uz");
  await page.getByLabel(/^Telegram/).fill("t.me/oila_hr");
  await page.getByRole("button", { name: "Save the profile" }).click();
  await expect(page.getByText("Profile saved.", { exact: true }).first()).toBeVisible();
  await expect(page.getByLabel(/^Telegram/)).toHaveValue("@oila_hr");
  await expect(page.getByLabel(/^City/)).toHaveValue("Tashkent");
  await noHorizontalOverflow(page);

  // Invite: a link is shown, and a second account joins with it as a recruiter.
  await page.getByRole("button", { name: "Create a link" }).click();
  const link = await page.getByLabel("Invite link").inputValue();
  expect(link).toMatch(/\/employer\/join\?code=[\w-]+$/);
  const colleagueContext = await browser.newContext({ ...(isMobile ? { viewport: { width: 360, height: 780 }, isMobile: true } : {}) });
  const colleague = await colleagueContext.newPage();
  await colleague.addInitScript(() => window.localStorage.getItem("ui.locale") || window.localStorage.setItem("ui.locale", "en"));
  try {
    await register(colleague.request, "Rustam Recruiter");
    await colleague.goto(new URL(link).pathname + new URL(link).search);
    await colleague.getByRole("button", { name: "Join the company" }).click();
    await expect(colleague).toHaveURL(/\/employer$/);
    await expect(colleague.getByRole("heading", { level: 1, name: "Welcome, Oila Market." })).toBeVisible();
    await colleague.getByRole("link", { name: /Oila Market: Not verified/ }).click();
    await expect(colleague.getByText("Only an owner can change the profile.")).toBeVisible();
    await noHorizontalOverflow(colleague);
    await page.reload();
    await expect(page.getByText("Rustam Recruiter")).toBeVisible();
    await deleteAccount(colleague.request);
  } finally {
    await colleagueContext.close();
  }

  // Switch to job search and back.
  await openAccountMenu(page);
  await page.getByRole("menuitem", { name: "Switch to job search" }).click();
  await expect(page).toHaveURL(/\/onboarding/);
  await page.goto("/");
  await expect(page).toHaveURL(/\/onboarding/);
  await page.goto("/settings/account");
  await openAccountMenu(page);
  await page.getByRole("menuitem", { name: "Switch to hiring" }).click();
  await expect(page).toHaveURL(/\/employer$/);
  await page.goto("/");
  await expect(page).toHaveURL(/\/employer$/);

  // Russian: long labels still fit.
  await page.goto("/employer/company");
  if (isMobile) await openAccountMenu(page);
  else await page.getByRole("button", { name: /^EN,/ }).click();
  await page.getByRole("menuitemradio", { name: "Русский" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Компания" })).toBeVisible();
  await noHorizontalOverflow(page);

  await deleteAccount(page.request);
});
