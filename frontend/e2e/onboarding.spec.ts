import { expect, test } from "@playwright/test";

const password = "Morning-stack-2026!";
const csrf = { "X-Requested-With": "fetch" };

test.beforeEach(async ({ page }) => {
  const email = `e2e-setup-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  const response = await page.request.post("/api/v1/auth/register", {
    headers: csrf,
    data: { email, password, displayName: "Aziza Karimova", locale: "uz" },
  });
  expect(response.status()).toBe(201);
});

test.afterEach(async ({ page }) => {
  await page.request.delete("/api/v1/auth/me", { headers: csrf, data: { confirm: "DELETE", password } });
});

// The whole setup once, on desktop: it waits for the real CV reader (AI), so it is slow by nature.
test("setup: language, answers instead of a CV, check facts, preferences, level, done", async ({ page, isMobile }) => {
  test.skip(isMobile, "One run is enough; the phone layout is covered by the shell test.");
  test.setTimeout(180_000);

  await page.goto("/onboarding");
  await expect(page).toHaveURL(/\/onboarding\/language$/);
  await page.getByText("Hello!").click();
  await expect(page.getByRole("heading", { level: 1, name: "Which language should I use with you?" })).toBeVisible();
  await page.getByRole("link", { name: "Continue" }).click();

  await page.getByRole("link", { name: /No CV\? Answer a few questions/ }).click();
  await page.getByLabel("What work do you do, or want to do?").fill("Product designer");
  await page
    .getByLabel(/Where have you worked\?/)
    .fill("Bozor, online marketplace — senior product designer, 2024 to now\nHamyon, mobile wallet — product designer, 2022–2024");
  await page.getByLabel(/What are you good at\?/).fill("Figma, user research, prototyping, design systems");
  await page.getByRole("button", { name: "Read my answers" }).click();

  await expect(page.getByRole("status").filter({ hasText: /Done\. I found/ })).toBeVisible({ timeout: 120_000 });
  await page.getByRole("link", { name: "Continue" }).click();

  await expect(page.getByRole("heading", { level: 1, name: "Is this right?" })).toBeVisible();
  await page.getByRole("button", { name: "Looks right" }).click();

  await expect(page.getByRole("heading", { level: 1, name: "What should I look for?" })).toBeVisible();
  await page.getByRole("button", { name: "Add a role" }).click();
  await page.getByRole("textbox", { name: "Add a role" }).fill("UX designer");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Hybrid" }).click();
  await page.getByRole("button", { name: "Continue" }).click();

  await expect(page.getByRole("heading", { level: 1, name: "How much should I do on my own?" })).toBeVisible();
  await expect(page.getByRole("radio", { name: /Send on approval/ })).toBeChecked();
  await page.getByRole("button", { name: "Finish setup" }).click();

  await expect(page.getByRole("heading", { level: 1, name: "You’re set, Aziza." })).toBeVisible();
  const me = await (await page.request.get("/api/v1/auth/me")).json();
  expect(me.user.onboardingStep).toBe("done");
  const profile = await (await page.request.get("/api/v1/profile")).json();
  expect(profile.preferences.targetRoles).toContain("UX designer");
  expect(profile.preferences.workFormats).toEqual(["hybrid"]);
});
