import { test, expect } from "@playwright/test";

test("CV typography and exact link destinations stay readable at desktop and phone widths", async ({ page }, info) => {
  await page.goto("/e2e/fixtures/cv-document.html");
  const cv = page.locator(".cv-document");
  await expect(cv.getByRole("heading", { name: "Aziza Karimova" })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const links = [
    ["LinkedIn", "https://www.linkedin.com/in/aziza-karimova/"],
    ["GitHub", "https://github.com/aziza"],
    ["Community planner", "https://github.com/aziza/community-planner?tab=readme#setup"],
  ];
  for (const [name, href] of links) await expect(cv.getByRole("link", { name, exact: true })).toHaveAttribute("href", href!);
  await expect(cv.locator(".cv-header")).not.toContainText("community-planner");
  await expect(cv.getByRole("link", { name: "Community planner", exact: true })).toHaveAttribute("target", "_blank");
  await expect(cv.getByText("Ўзбек тили (она тили), English (C1), Russian (B2)")).toBeVisible();
  await cv.screenshot({ path: info.outputPath("cv-document.png"), animations: "disabled" });
  for (const width of info.project.name === "phone" ? [390, 360, 320] : [1440, 800]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const bounds = await cv.boundingBox();
    for (const link of await cv.getByRole("link").all()) {
      const box = await link.boundingBox();
      expect(box!.x).toBeGreaterThanOrEqual(bounds!.x);
      expect(box!.x + box!.width).toBeLessThanOrEqual(bounds!.x + bounds!.width + 1);
    }
  }
});
