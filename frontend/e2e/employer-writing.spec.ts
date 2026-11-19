import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

/**
 * Writing a vacancy from a few words (HIRING_PLAN.md H2) against the real API of the employer harness
 * (`backend/src/scripts/employer-test-server.ts`) started with EMPLOYER_E2E_FAKE_AI=1: an in-process fake model answers
 * the draft and the check with fixed data. No real provider is called and nothing leaves the machine. Postings go
 * live without review in the harness.
 */
test.skip(process.env.EMPLOYER_REAL_API !== "1", "Requires the employer API harness and playwright.employer.config.ts");

const password = "Writing-vacancy-2026!";
const csrf = { "X-Requested-With": "fetch" };
const NOTES = "Chilonzordagi do'konimizga kassir kerak, faqat ayollar. 2/2 smena, oyiga 5-6 mln so'm. Tel 90 123 45 67";
/** The fake model's rewrite of the first duty (see the harness). */
const REWRITE = "Kassada mijozlarga xizmat ko'rsatish va to'lovlarni qabul qilish";

async function register(request: APIRequestContext) {
  const email = `e2e-writing-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  const response = await request.post("/api/v1/auth/register", {
    headers: csrf,
    data: { email, password, displayName: "Malika Owner", locale: "en" },
  });
  expect(response.status()).toBe(201);
}

async function noHorizontalOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

test("an employer writes a vacancy from a few words, decides on the suggestions and publishes it", async ({ page, isMobile }) => {
  test.setTimeout(180_000);
  const config = await (await page.request.get("/api/v1/auth/config")).json();
  test.skip(!config.employerEnabled, "Start backend/src/scripts/employer-test-server.ts first");
  await page.addInitScript(() => window.localStorage.getItem("ui.locale") || window.localStorage.setItem("ui.locale", "en"));
  if (isMobile) await page.setViewportSize({ width: 360, height: 780 });

  await register(page.request);
  try {
    const created = await page.request.post("/api/v1/employer/companies", {
      headers: csrf,
      data: { name: `Oila Market ${Date.now().toString(36)}`, kind: "company", city: "Toshkent" },
    });
    expect(created.status()).toBe(201);

    // Step 1: a few words.
    await page.goto("/employer/vacancies/new");
    await expect(page.getByRole("heading", { level: 1, name: "Post a vacancy" })).toBeVisible();
    await expect(page.getByRole("radio", { name: /Tell me in a few words/ })).toBeChecked();
    await noHorizontalOverflow(page);
    await page.getByLabel("About the job").fill(NOTES);
    const drafted = page.waitForResponse((r) => r.url().endsWith("/postings/draft") && r.request().method() === "POST");
    await page.getByRole("button", { name: "Write it" }).click();
    const result = await (await drafted).json();
    test.skip(result.drafted !== true, "Start the harness with EMPLOYER_E2E_FAKE_AI=1");

    await expect(page).toHaveURL(/\/employer\/vacancies\/[\w-]+\/edit/);
    await expect(page.getByText("Your draft is ready. Check it, especially the lines marked Suggested.")).toBeVisible();

    // Nothing invented: pay and place from the notes, the made-up benefit cleared, the limit left out.
    await expect(page.getByLabel(/^Job title/)).toHaveValue("Kassir");
    await expect(page.getByLabel(/^From/)).toHaveValue("5000000");
    await expect(page.getByLabel(/^What you offer/)).toHaveValue("");
    await expect(page.getByRole("region", { name: "What I left out" })).toContainText("faqat ayollar");
    await expect(page.getByLabel(/^Description/)).not.toHaveValue(/ayollar/);
    await noHorizontalOverflow(page);

    // Proposed lines wait for a decision, and publishing waits for them.
    await expect(page.getByText("Suggested", { exact: true })).toHaveCount(2);
    await expect(page.getByText("a decision on each line marked Suggested")).toBeVisible();
    await expect(page.getByRole("button", { name: "Publish" })).toBeDisabled();
    await page.getByRole("button", { name: "Keep “Kassa apparati bilan ishlash”" }).click();
    await page.getByRole("button", { name: "Keep “Mijozlarga xizmat ko'rsatish”" }).click();
    await expect(page.getByText("Suggested", { exact: true })).toHaveCount(0);
    await page.getByRole("region", { name: "What I left out" }).getByRole("button", { name: "Got it" }).click();
    await expect(page.getByRole("region", { name: "What I left out" })).toHaveCount(0);

    // The assistant reads it and proposes a clearer duty.
    await page.getByRole("button", { name: "Check the vacancy" }).click();
    const panel = page.getByRole("region", { name: "What the assistant noticed" });
    await expect(panel.getByText(/Say what the cashier does at the till/)).toBeVisible();
    await noHorizontalOverflow(page);
    await panel.getByRole("button", { name: /^Apply the proposal for: A duty/ }).click();
    await expect(page.getByLabel("Duties, line 1")).toHaveValue(REWRITE);
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();

    // Publishing checks the new version first; nothing important is noticed, so it goes live.
    await expect(page.getByRole("button", { name: "Publish" })).toBeEnabled();
    await page.getByRole("button", { name: "Publish" }).click();
    await expect(page.getByRole("heading", { name: "Your vacancy is live." })).toBeVisible();
    await noHorizontalOverflow(page);
  } finally {
    await page.request.delete("/api/v1/auth/me", { headers: csrf, data: { confirm: "DELETE", password } });
  }
});
