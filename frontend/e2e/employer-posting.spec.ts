import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";
import { createTranslator } from "../src/i18n/catalog";

/**
 * Posting a vacancy (EMPLOYER_ADMIN_PLAN.md → M3) against the real API, started with EMPLOYER_SIDE=on and
 * AI_PROVIDER=none: the pasted post is a channel template, so the form is filled by rules with no AI call. The
 * admin is made with `pnpm admin:grant`, the only way to grant the role. Every account is deleted at the end.
 */
const password = "Posting-vacancy-2026!";
const csrf = { "X-Requested-With": "fetch" };
const t = createTranslator("en").t;
const backend = fileURLToPath(new URL("../../backend", import.meta.url));

async function register(request: APIRequestContext, name: string): Promise<string> {
  const email = `e2e-posting-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  const response = await request.post("/api/v1/auth/register", {
    headers: csrf,
    data: { email, password, displayName: name, locale: "en" },
  });
  expect(response.status()).toBe(201);
  return email;
}

const deleteAccount = (request: APIRequestContext) =>
  request.delete("/api/v1/auth/me", { headers: csrf, data: { confirm: "DELETE", password } });

async function noHorizontalOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

async function newPage(browser: Browser, isMobile: boolean) {
  const context = await browser.newContext(isMobile ? { viewport: { width: 360, height: 780 }, isMobile: true } : {});
  const page = await context.newPage();
  await page.addInitScript(() => window.localStorage.getItem("ui.locale") || window.localStorage.setItem("ui.locale", "en"));
  return { context, page };
}

test("an employer pastes a post and publishes it, an admin approves it, and a candidate sees it", async ({ page, browser, isMobile }) => {
  test.setTimeout(180_000);
  const config = await (await page.request.get("/api/v1/auth/config")).json();
  test.skip(!config.employerEnabled, "Start the backend with EMPLOYER_SIDE=on");
  await page.addInitScript(() => window.localStorage.getItem("ui.locale") || window.localStorage.setItem("ui.locale", "en"));
  if (isMobile) await page.setViewportSize({ width: 360, height: 780 });

  const company = `Oila Market ${Date.now().toString(36)}`;
  await register(page.request, "Malika Owner");
  const created = await page.request.post("/api/v1/employer/companies", {
    headers: csrf,
    data: { name: company, kind: "company", city: "Toshkent" },
  });
  expect(created.status()).toBe(201);
  const companyId: string = (await created.json()).company.id;

  const admin = await newPage(browser, isMobile);
  const candidate = await newPage(browser, isMobile);
  try {
    // Step 1: paste the post the employer already wrote.
    await page.goto("/employer");
    await page.getByRole("link", { name: "Post a vacancy" }).first().click();
    await expect(page.getByRole("heading", { level: 1, name: "Post a vacancy" })).toBeVisible();
    await noHorizontalOverflow(page);
    await page.getByRole("radio", { name: /Paste a post you already have/ }).check();
    await page
      .getByLabel("Your post")
      .fill(
        [
          "Xodim kerak!",
          `Kompaniya: ${company}`,
          "Lavozim: Buxgalter",
          "Maosh: 7-9 mln so'm",
          "Manzil: Toshkent, Yunusobod",
          "Talablar:",
          "- 2 yil tajriba",
          "- 1C, Excel",
          "Murojaat: +998 90 123 45 67",
        ].join("\n"),
      );
    await page.getByRole("button", { name: "Fill in the form" }).click();

    // Step 2: the form is filled; the employer completes it and sees what candidates will see.
    await expect(page).toHaveURL(/\/employer\/vacancies\/[\w-]+\/edit$/);
    const postingId = new URL(page.url()).pathname.split("/").at(-2)!;
    await expect(page.getByLabel(/^Job title/)).toHaveValue("Buxgalter");
    await expect(page.getByLabel(/^From/)).toHaveValue("7000000");
    await page
      .getByLabel(/^Description/)
      .fill(
        "We keep the books of a family supermarket chain: primary documents, VAT reports and payroll in 1C. Friendly team, official employment.",
      );
    await page.getByLabel(/^Format/).selectOption({ label: "In the office" });
    await page.getByRole("button", { name: "Add a duty" }).click();
    await page.getByLabel("Duties, line 1").fill("Keep primary documents");
    await page.getByLabel("Duties, line 1").press("Enter");
    await page.getByLabel("Duties, line 2").fill("Prepare monthly VAT reports");
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();
    const preview = page.getByRole("region", { name: "What candidates will see" });
    await expect(preview.getByText("Posted by the employer")).toBeVisible();
    await expect(preview.getByRole("heading", { name: /Buxgalter/ })).toBeVisible();
    await noHorizontalOverflow(page);

    // Step 3: an unverified company's first posting is checked by a person.
    await page.getByRole("button", { name: "Publish" }).click();
    await expect(page.getByRole("heading", { name: "Your vacancy is being checked." })).toBeVisible();
    await noHorizontalOverflow(page);
    await page.getByRole("link", { name: "Back to vacancies" }).click();
    await expect(page.getByRole("link", { name: /Buxgalter/ })).toContainText("Being checked");
    await noHorizontalOverflow(page);

    // The admin reads it as candidates will see it and approves the version they read.
    const adminEmail = await register(admin.page.request, "Dilnoza Admin");
    // `pnpm` is a .cmd script on Windows, so it runs through a shell; the address is generated above and checked here.
    expect(adminEmail).toMatch(/^[\w-]+@example\.com$/);
    execSync(`pnpm admin:grant ${adminEmail}`, { cwd: backend, stdio: "pipe" });
    await admin.page.goto("/admin?tab=moderation");
    await expect(admin.page.getByRole("heading", { name: "Postings to review" })).toBeVisible();
    const item = admin.page
      .getByRole("listitem")
      .filter({ hasText: company })
      .filter({ has: admin.page.getByRole("button", { name: "Approve" }) });
    await expect(item.getByText(/First check/)).toBeVisible();
    await noHorizontalOverflow(admin.page);
    await item.getByRole("button", { name: "Approve" }).click();
    await admin.page.getByRole("alertdialog").getByRole("button", { name: "Approve" }).click();
    await expect(item).toHaveCount(0);

    // The employer sees it live.
    await page.goto(`/employer/vacancies/${postingId}/edit`);
    await expect(page.getByText("Live", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
    const posting = (await (await page.request.get(`/api/v1/employer/companies/${companyId}/postings/${postingId}`)).json()).posting;
    expect(posting.status).toBe("published");

    // A candidate opens it in Jobs with the employer line.
    await register(candidate.page.request, "Aziz Candidate");
    await candidate.page.goto("/onboarding");
    await candidate.page.getByLabel(t("candidate.targetRole")).fill("Buxgalter");
    await candidate.page.getByRole("button", { name: t("candidate.start"), exact: true }).click();
    await expect(candidate.page).toHaveURL(/\/jobs/);
    await candidate.page.goto(`/jobs/${posting.vacancyId}`);
    await expect(candidate.page.getByRole("heading", { level: 1, name: /Buxgalter/ })).toBeVisible();
    await expect(candidate.page.getByText("Posted by the employer").first()).toBeVisible();
    await noHorizontalOverflow(candidate.page);
  } finally {
    await deleteAccount(candidate.page.request);
    await deleteAccount(admin.page.request);
    await candidate.context.close();
    await admin.context.close();
    await deleteAccount(page.request);
  }
});
