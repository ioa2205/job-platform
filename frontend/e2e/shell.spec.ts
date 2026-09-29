import { expect, test } from "@playwright/test";

const password = "Morning-stack-2026!";
const csrf = { "X-Requested-With": "fetch" };

// A fresh account per test, created and deleted through the API (Telegram and SMS sign-in need real devices).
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

test("the signed-in shell: status, pause and resume, navigation, language, sign out, log back in", async ({ page, isMobile }) => {
  test.setTimeout(60_000);
  await page.goto("/today");
  await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("group", { name: /^Yordamchi ishlayapti/ })).toBeVisible();

  await page.getByRole("button", { name: "To‘xtatish" }).click();
  await expect(page.getByRole("group", { name: /^Yordamchi to‘xtatilgan/ })).toBeVisible();
  await page
    .getByRole("group", { name: /^Yordamchi to‘xtatilgan/ })
    .getByRole("button", { name: "Davom ettirish" })
    .click();
  await expect(page.getByRole("button", { name: "To‘xtatish" })).toBeVisible();

  await page.getByRole("navigation").getByRole("link", { name: "Arizalar" }).click();
  await expect(page).toHaveURL(/\/applications$/);

  // Language: its own button on desktop, inside the account menu on phones. The account keeps the choice.
  if (isMobile) await page.getByRole("button", { name: /^Hisob:/ }).click();
  else await page.getByRole("button", { name: /^UZ,/ }).click();
  await page.getByRole("menuitemradio", { name: "English" }).click();
  await expect(page.getByRole("heading", { name: "No applications yet." })).toBeVisible();
  await expect.poll(async () => (await (await page.request.get("/api/v1/auth/me")).json()).user.locale).toBe("en");
  const me = await (await page.request.get("/api/v1/auth/me")).json();

  await page.getByRole("button", { name: /^Account:/ }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/$/);

  // Signed out, a private page asks to log in and returns there afterwards.
  await page.goto("/applications");
  await expect(page).toHaveURL(/\/login\?next=%2Fapplications$/);
  await page.getByRole("link", { name: "Can’t get in?" }).click();
  await page.getByRole("link", { name: /I signed up with email/ }).click();
  await page.getByLabel("Email").fill(me.user.email as string);
  await page.getByLabel("Password").fill("not-the-password");
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByRole("alert")).toHaveText(/email or password isn’t right/);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(/\/applications$/);
  await expect(page.getByRole("heading", { name: "No applications yet." })).toBeVisible();
});
