import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

/**
 * The hiring workspace (EMPLOYER_ADMIN_PLAN.md → M1, overview as of M5). Needs the backend with EMPLOYER_SIDE=on.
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

  // A signed-out visit to the workspace goes through the employer door and keeps the page (LAUNCH_PLAN.md L4).
  await page.goto("/employer/vacancies");
  await expect(page).toHaveURL(/\/employers\/login\?next=%2Femployer%2Fvacancies$/);
  await expect(page.getByRole("heading", { level: 1, name: "Log in to hire" })).toBeVisible();
  // The job seeker door forgets that hiring destination.
  await page.getByRole("link", { name: "Log in as a job seeker" }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect(await page.evaluate(() => window.sessionStorage.getItem("auth.next"))).toBeNull();

  // Landing → the audience switch → employers page → "Post a vacancy" opens the employer sign-up.
  await page.goto("/");
  await page.getByRole("link", { name: "Employers", exact: true }).first().click();
  await expect(page).toHaveURL(/\/employers$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/See who fits your vacancy first/);
  await noHorizontalOverflow(page);
  await page.getByRole("link", { name: "Post a vacancy" }).first().click();
  await expect(page).toHaveURL(/\/employers\/signup$/);
  await expect(page.getByRole("heading", { level: 1, name: "Create your employer account" })).toBeVisible();
  await noHorizontalOverflow(page);

  await register(page.request, "Malika Owner");
  await page.goto("/employer/start");
  await expect(page.getByRole("heading", { level: 1, name: "Set up your company" })).toBeVisible();
  await noHorizontalOverflow(page);
  await page.getByLabel("Company name").fill("Oila Market");
  await page.getByText("A recruiting agency").click();
  await page.getByLabel(/^City/).fill("Toshkent");
  await expect(page.getByRole("progressbar", { name: "Step 1 of 3 · Your company" })).toBeVisible();
  await page.getByRole("button", { name: "Create the company" }).click();

  // Guided setup: verification next (skippable), then the first vacancy.
  await expect(page).toHaveURL(/\/employer\/welcome$/);
  await expect(page.getByRole("heading", { level: 1, name: "Ask for the verified mark" })).toBeVisible();
  await expect(page.getByRole("progressbar", { name: "Step 2 of 3 · Verification" })).toBeVisible();
  await noHorizontalOverflow(page);
  await page.getByRole("link", { name: "Skip for now" }).click();
  await expect(page).toHaveURL(/\/employer\/vacancies\/new\?setup=true$/);
  await expect(page.getByRole("progressbar", { name: "Step 3 of 3 · First vacancy" })).toBeVisible();

  // Overview: no candidate setup banner in the hiring workspace.
  await page.goto("/employer");
  // H8: a company that never published sees its setup steps first.
  await expect(page.getByRole("heading", { level: 1, name: "Let’s get your first vacancy out." })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Your first steps" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Oila Market: Not verified" })).toBeVisible();
  await expect(page.getByText(/Finish setting up|finish setup/i)).toHaveCount(0);
  await noHorizontalOverflow(page);

  // With a company, the set-up page leads to the workspace (sign-in from /employers, the bot's /start hire);
  // adding another company is an explicit choice.
  await page.goto("/employer/start");
  await expect(page).toHaveURL(/\/employer$/);
  await page.goto("/employer/start?add=true");
  await expect(page.getByRole("heading", { level: 1, name: "Set up your company" })).toBeVisible();
  await page.goto("/employer");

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

  // Verification (M2): the owner asks; the company is then being checked, and the pill says so.
  await expect(page.getByText(/A person on our team checks that the company exists/)).toBeVisible();
  await page.getByLabel("Legal name").fill("Oila Market MChJ");
  await page.getByLabel(/^STIR/).fill("301 234 56");
  await expect(page.getByRole("button", { name: "Send for verification" })).toBeDisabled();
  await page.getByLabel(/^STIR/).fill("301 234 567");
  await page.getByLabel("How can we confirm you represent the company?").fill("Call the office number on oila.uz and ask for HR.");
  await page.getByRole("button", { name: "Send for verification" }).click();
  await expect(page.getByText("Being checked by a person on our team.")).toBeVisible();
  await expect(page.getByText(/^Sent on /)).toBeVisible();
  await expect(page.getByRole("button", { name: "Send for verification" })).toHaveCount(0);
  await expect(page.getByText(/sends the company back to “not verified”/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Oila Market: Being checked" })).toBeVisible();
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
    await expect(colleague.getByRole("heading", { level: 1, name: "Let’s get your first vacancy out." })).toBeVisible();
    await colleague.getByRole("link", { name: /Oila Market: Being checked/ }).click();
    await expect(colleague.getByText("Only an owner can change the profile.")).toBeVisible();
    await expect(colleague.getByText("Being checked by a person on our team.")).toBeVisible();
    await noHorizontalOverflow(colleague);
    await page.reload();
    await expect(page.getByText("Rustam Recruiter", { exact: true })).toBeVisible();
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
