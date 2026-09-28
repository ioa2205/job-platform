import { expect, test } from "@playwright/test";

test("the landing page leads to sign-up and log in", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("munosib ishlar tayyor");

  // Try the assistant levels: the chosen one is pressed.
  const levels = page.getByRole("group", { name: /Yordamchi darajalari/ });
  await levels.getByRole("button", { name: /^Tayyorlash/ }).click();
  await expect(levels.getByRole("button", { name: /^Tayyorlash/ })).toHaveAttribute("aria-pressed", "true");

  // Questions open one at a time.
  await page.getByText("Vakansiyalarni qayerdan topadi?").click();
  await expect(page.getByText(/Ochiq Telegram ish kanallari/)).toBeVisible();

  await page.getByRole("link", { name: /yoki saytda foydalaning/ }).click();
  await expect(page).toHaveURL(/\/signup$/);
  await expect(page.getByRole("heading", { level: 1, name: "Hisob yarating" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Foydalanish shartlari" })).toBeVisible();

  await page.getByRole("link", { name: "Kirish" }).last().click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("heading", { level: 1, name: "Xush kelibsiz" })).toBeVisible();
});
