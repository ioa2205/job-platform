import { expect, test } from "@playwright/test";

const password = "Morning-stack-2026!";
const csrf = { "X-Requested-With": "fetch" };

// A fresh account per test, created and deleted through the API (the sign-in screens arrive in step 2).
test.beforeEach(async ({ page }) => {
  const email = `e2e-shell-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  const response = await page.request.post("/api/v1/auth/register", {
    headers: csrf,
    data: { email, password, displayName: "Aziza Karimova", locale: "uz" },
  });
  expect(response.status()).toBe(201);
});

test.afterEach(async ({ page }) => {
  await page.request.delete("/api/v1/auth/me", { headers: csrf, data: { confirm: "DELETE", password } });
});

test("the signed-in shell: status, pause and resume, navigation, language, sign out", async ({ page, isMobile }) => {
  await page.goto("/today");
  await expect(page.getByRole("heading", { level: 1, name: "Bugun" })).toBeVisible();
  await expect(page.getByRole("group", { name: /^Yordamchi ishlayapti/ })).toBeVisible();

  await page.getByRole("button", { name: "To‘xtatish" }).click();
  await expect(page.getByRole("group", { name: /^Yordamchi to‘xtatilgan/ })).toBeVisible();
  await page.getByRole("button", { name: "Davom ettirish" }).click();
  await expect(page.getByRole("button", { name: "To‘xtatish" })).toBeVisible();

  await page.getByRole("navigation").getByRole("link", { name: "Arizalar" }).click();
  await expect(page).toHaveURL(/\/applications$/);

  // Language: its own button on desktop, inside the account menu on phones. The account keeps the choice.
  if (isMobile) await page.getByRole("button", { name: /^Hisob:/ }).click();
  else await page.getByRole("button", { name: /^UZ,/ }).click();
  await page.getByRole("menuitemradio", { name: "English" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Applications" })).toBeVisible();
  const me = await (await page.request.get("/api/v1/auth/me")).json();
  expect(me.user.locale).toBe("en");

  await page.getByRole("button", { name: /^Account:/ }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto("/today");
  await expect(page).toHaveURL(/\/$/);

  // Sign back in so afterEach can delete the account.
  const email = me.user.email as string;
  await page.request.post("/api/v1/auth/login", { headers: csrf, data: { email, password } });
});
