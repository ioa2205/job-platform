import { expect, test, type Page, type TestInfo } from "@playwright/test";

const password = "Morning-stack-settings-2026!";
const csrf = { "X-Requested-With": "fetch" };

async function inspectLayout(page: Page, info: TestInfo, name: string) {
  await page.evaluate(() => document.fonts.ready);
  for (const width of [1440, 390, 360]) {
    await page.setViewportSize({ width, height: width === 1440 ? 900 : 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    if (width !== 360) await page.screenshot({ path: info.outputPath(`${name}-${width}.png`), animations: "disabled" });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

test.beforeEach(async ({ page }) => {
  test.setTimeout(120_000);
  const email = `e2e-settings-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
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
});

test.afterEach(async ({ page }) => {
  const removed = await page.request.delete("/api/v1/auth/me", { headers: csrf, data: { confirm: "DELETE", password } });
  expect(removed.ok()).toBeTruthy();
});

test("assistant settings, account and empty inbox", async ({ page }, info) => {
  await page.goto("/settings/assistant");
  await expect(page.getByRole("heading", { name: "How much I do on my own" })).toBeVisible();
  const email = page.getByRole("group", { name: "Email" });
  await expect(email.getByRole("radio", { name: /Send on approval/ })).toBeChecked();
  await expect(email.getByRole("radio", { name: /Send on approval/ })).toBeDisabled();
  await expect(page.getByText(/Running at Prepare for now/)).toBeVisible();
  await inspectLayout(page, info, "assistant-settings");
  const telegram = page.getByRole("group", { name: "Telegram recruiters" });
  await expect(telegram.getByRole("radio", { name: /Prepare/ })).toBeChecked();
  await telegram.locator("label").first().click();
  await expect(telegram.getByRole("radio", { name: /Suggest/ })).toBeChecked();
  const view = await (await page.request.get("/api/v1/assistant")).json();
  expect(view.channels.find((channel: { channel: string }) => channel.channel === "telegram").chosen).toBe(0);

  await page.getByRole("button", { name: "Pause everything" }).click();
  await expect(page.getByText("I’m paused. Nothing is prepared or sent.")).toBeVisible();
  await expect(page.getByRole("group", { name: /Assistant is paused/ })).toBeVisible();
  await page.getByRole("button", { name: "Resume" }).last().click();
  await expect(page.getByText("I’m paused. Nothing is prepared or sent.")).toHaveCount(0);

  await page.getByRole("switch", { name: "Test mode" }).click();
  await expect(page.getByRole("switch", { name: "Test mode" })).toHaveAttribute("aria-checked", "true");
  expect((await (await page.request.get("/api/v1/assistant")).json()).testMode).toBe(true);

  await page.goto("/settings/account");
  await expect(page.getByRole("heading", { name: "Account", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Download" })).toHaveAttribute("href", /\/api\/v1\/auth\/me\/export$/);
  await expect(page.getByText("This device")).toBeVisible();
  await inspectLayout(page, info, "account-settings");

  await page.goto("/notifications");
  await expect(page.getByText("Nothing yet.")).toBeVisible();
  await inspectLayout(page, info, "notifications");
});
