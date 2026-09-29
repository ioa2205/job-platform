import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { csrf, finishOnboarding, password, register } from "./helpers/setup";

test.beforeEach(async ({ page }) => {
  test.setTimeout(120_000);
  await register(page, "personal");
  await finishOnboarding(page);
});
test.afterEach(async ({ page }) => {
  expect((await page.request.delete("/api/v1/auth/me", { headers: csrf, data: { confirm: "DELETE", password } })).ok()).toBeTruthy();
});

async function layout(page: Page, info: TestInfo, name: string) {
  const original = page.viewportSize()!;
  await page.evaluate(() => document.fonts.ready);
  for (const width of info.project.name === "phone" ? [390, 360] : [1440]) {
    await page.setViewportSize({ width, height: width === 1440 ? 1000 : 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.screenshot({ path: info.outputPath(`${name}-${width}.png`), fullPage: true, animations: "disabled" });
  }
  await page.setViewportSize(original);
}

test("name, photo and language edits persist across profile and account", async ({ page }, info) => {
  await page.goto("/profile");
  await page.getByRole("button", { name: "Edit personal details", exact: true }).click();
  const details = page.getByRole("region", { name: "Personal details", exact: true });
  const name = details.getByRole("textbox", { name: "Your name", exact: true });
  await name.fill("   ");
  await expect(details.getByRole("button", { name: "Save name", exact: true })).toBeDisabled();
  await name.fill("  Азиза Karimova  ");
  await details.getByRole("button", { name: "Save name", exact: true }).click();
  await expect(details.getByRole("status")).toHaveText("Your name is updated.");
  await expect(page.getByRole("heading", { name: "Азиза Karimova", exact: true })).toBeVisible();

  const picker = details.locator('input[type="file"]');
  await picker.setInputFiles({ name: "large.png", mimeType: "image/png", buffer: Buffer.alloc(5 * 1024 * 1024 + 1) });
  await expect(details.getByRole("alert")).toHaveText("Choose a photo smaller than 5 MB.");
  const photo = await details.locator('span[aria-hidden="true"]').first().screenshot();
  await picker.setInputFiles({ name: "avatar.png", mimeType: "image/png", buffer: photo });
  await expect(details.getByRole("img", { name: "Photo preview" })).toBeVisible();
  await details.getByRole("button", { name: "Save photo", exact: true }).click();
  await expect(details.getByRole("status")).toHaveText("Your photo is updated.");
  const avatar = details.locator('img[src*="/auth/me/photo"]');
  await expect(avatar).toBeVisible();
  await expect.poll(() => avatar.evaluate((image) => (image as HTMLImageElement).naturalWidth)).toBe(512);
  await layout(page, info, "profile-editor");
  await page.getByRole("button", { name: "Close editor" }).click();
  await page.getByRole("button", { name: "Add language", exact: true }).click();
  const languages = page.locator("#languages-section");
  await languages.getByRole("textbox", { name: "Language", exact: true }).fill("English");
  await languages.getByRole("combobox", { name: "Proficiency" }).selectOption("native");
  await languages.getByRole("button", { name: "Save", exact: true }).click();
  await expect(languages.getByText("English · Native", { exact: true })).toBeVisible();
  await languages.getByRole("button", { name: "Edit English · Native", exact: true }).click();
  await languages.getByRole("combobox", { name: "Proficiency" }).selectOption("C1");
  await languages.getByRole("button", { name: "Save", exact: true }).click();
  await expect(languages.getByText("English · C1", { exact: true })).toBeVisible();

  const work = page.locator("#experience-section");
  await work.getByRole("button", { name: "Add", exact: true }).click();
  await work.getByRole("textbox", { name: "Role", exact: true }).fill("Product designer");
  await work.getByRole("textbox", { name: "Company", exact: true }).fill("Meridian");
  await work
    .getByRole("textbox", { name: "Responsibilities and results" })
    .fill("Led research with 24 customers and shipped 3 improvements.");
  await work.getByRole("button", { name: "Save", exact: true }).click();
  await expect(work.getByText("Led research with 24 customers and shipped 3 improvements.", { exact: true })).toBeVisible();
  const facts = (await (await page.request.get("/api/v1/profile")).json()).facts;
  expect(facts.find((fact: { kind: string }) => fact.kind === "experience").data.description).toBe(
    "Led research with 24 customers and shipped 3 improvements.",
  );

  const about = page.locator("#education-section");
  await about.getByRole("button", { name: "Add", exact: true }).click();
  await about.getByRole("combobox", { name: "Type of detail" }).selectOption("headline");
  await about.locator("textarea").fill("Product designer with a love for clear interfaces");
  await about.getByRole("button", { name: "Save", exact: true }).click();
  await expect(details.getByText("Product designer with a love for clear interfaces", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Азиза Karimova", exact: true })).toBeVisible();
  await expect(languages.getByText("English · C1", { exact: true })).toBeVisible();
  await expect(avatar).toBeVisible();
  await layout(page, info, "profile-saved");

  await page.goto("/settings/account");
  await expect(details.getByRole("heading", { name: "Азиза Karimova", exact: true })).toBeVisible();
  await expect(avatar).toBeVisible();
  await page.getByRole("button", { name: "Edit personal details", exact: true }).click();
  await details.getByRole("button", { name: "Remove photo", exact: true }).click();
  await expect(details.getByRole("status")).toHaveText("Your photo is removed.");
  await expect(page.locator('img[src*="/auth/me/photo"]')).toHaveCount(0);
  await layout(page, info, "account-editor");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Account", exact: true })).toBeVisible();
  expect((await (await page.request.get("/api/v1/auth/me")).json()).user.avatarUrl).toBeNull();
  await page.goto("/profile");
  await languages.getByRole("button", { name: "Remove English · C1", exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Remove", exact: true }).click();
  await expect(languages.getByText("English · C1", { exact: true })).toHaveCount(0);
});

test("preferences preserve pay periods, expose alerts and discard unsaved changes", async ({ page }, info) => {
  const saved = (await (await page.request.get("/api/v1/profile")).json()).preferences;
  expect(
    (
      await page.request.put("/api/v1/profile/preferences", {
        headers: csrf,
        data: { ...saved, salaryMin: 25, salaryCurrency: "USD", salaryPeriod: "hour" },
      })
    ).ok(),
  ).toBeTruthy();
  await page.goto("/profile/preferences");
  const save = page.getByRole("button", { name: "Save", exact: true });
  await expect(page.getByRole("combobox", { name: "Pay period" })).toHaveValue("hour");
  await expect(save).toBeDisabled();
  await page.getByRole("button", { name: "Remote", exact: true }).click();
  await page.getByRole("slider", { name: "Minimum match for alerts" }).fill("85");
  await expect(page.getByText("You have unsaved changes.")).toBeVisible();
  await save.scrollIntoViewIfNeeded();
  await expect(save).toBeInViewport();
  // Fixed tabs must never cover Save, including in a 360px webview.
  expect(
    await save.evaluate((button) => {
      const r = button.getBoundingClientRect();
      return button.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    }),
  ).toBe(true);
  await save.click();
  await expect(page.getByText("Changes saved.", { exact: true })).toBeVisible();
  const next = (await (await page.request.get("/api/v1/profile")).json()).preferences;
  expect(next).toMatchObject({ salaryMin: 25, salaryCurrency: "USD", salaryPeriod: "hour", alertMinScore: 85, workFormats: ["remote"] });
  await page.getByRole("combobox", { name: "Pay period" }).selectOption("year");
  await page.getByRole("button", { name: "Discard changes", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Pay period" })).toHaveValue("hour");
  await expect(save).toBeDisabled();
  await page.reload();
  await expect(page.getByRole("combobox", { name: "Pay period" })).toHaveValue("hour");
  await expect(page.getByRole("slider", { name: "Minimum match for alerts" })).toHaveValue("85");
  await layout(page, info, "preferences");
  await page.getByRole("navigation", { name: "Settings", exact: true }).getByRole("link", { name: "Account", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Account", exact: true })).toBeVisible();
});
