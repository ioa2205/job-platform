import { expect, test, type Page, type TestInfo } from "@playwright/test";

const password = "Morning-stack-interviews-2026!";
const csrf = { "X-Requested-With": "fetch" };

test.beforeEach(async ({ page }) => {
  test.setTimeout(120_000);
  const email = `e2e-interviews-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  const registered = await page.request.post("/api/v1/auth/register", {
    headers: csrf,
    data: { email, password, displayName: "Aziza Karimova", locale: "en" },
  });
  expect(registered.status()).toBe(201);
  const preferences = await page.request.put("/api/v1/profile/preferences", {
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
  expect(preferences.ok()).toBeTruthy();
  const experience = await page.request.post("/api/v1/profile/facts", {
    headers: csrf,
    data: {
      kind: "experience",
      text: "Product designer — Bozor",
      data: { title: "Product designer", company: "Bozor", start: "2022-01", current: true },
    },
  });
  expect(experience.ok()).toBeTruthy();
  const skill = await page.request.post("/api/v1/profile/facts", { headers: csrf, data: { kind: "skill", text: "Figma" } });
  expect(skill.ok()).toBeTruthy();
});

test.afterEach(async ({ page }) => {
  const removed = await page.request.delete("/api/v1/auth/me", { headers: csrf, data: { confirm: "DELETE", password } });
  expect(removed.ok()).toBeTruthy();
});

async function inspectLayout(page: Page, info: TestInfo, name: string) {
  await page.evaluate(() => document.fonts.ready);
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: width === 1440 ? 900 : 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath(`${name}-${width}.png`), animations: "disabled" });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

test("interviews and profile without AI", async ({ page }, info) => {
  await page.goto("/interviews");
  await expect(page.getByText("No interviews yet.")).toBeVisible();
  await page.getByRole("link", { name: "Add an interview" }).first().click();
  await page.getByRole("textbox", { name: "Job title" }).fill("Product Designer");
  await page.getByRole("textbox", { name: "Company" }).fill("Atlas");
  const inTwoDays = new Date();
  inTwoDays.setDate(inTwoDays.getDate() + 2);
  const date = `${inTwoDays.getFullYear()}-${String(inTwoDays.getMonth() + 1).padStart(2, "0")}-${String(inTwoDays.getDate()).padStart(2, "0")}`;
  await page.getByLabel("Date").fill(date);
  await page.getByLabel("Time").fill("14:00");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { name: "Interview with Atlas" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Add to calendar" })).toHaveAttribute("href", /\.ics$/);
  await inspectLayout(page, info, "interview");

  await page.goto("/profile");
  await expect(page.getByRole("heading", { name: "What I know about you" })).toBeVisible();
  await expect(page.getByText("Product designer", { exact: true })).toBeVisible();
  await expect(page.getByText(/You told me/)).toBeVisible();
  await inspectLayout(page, info, "profile");
  await page.getByRole("button", { name: "Add a skill" }).click();
  await page.getByRole("textbox", { name: "Add a skill" }).fill("User research");
  await page.keyboard.press("Enter");
  await expect(page.getByText("User research", { exact: true })).toBeVisible();

  await page.goto("/profile/answers");
  const suggested = page.getByRole("heading", { name: "Questions employers often ask" }).locator("xpath=following-sibling::div");
  const first = suggested.locator("form").first();
  await first.locator("textarea").fill("I research the problem, make a prototype, and test it with users.");
  await first.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("I research the problem, make a prototype, and test it with users.")).toBeVisible();
});
