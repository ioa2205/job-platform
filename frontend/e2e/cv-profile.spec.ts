import { expect, test } from "@playwright/test";
import { csrf, finishOnboarding, password, register } from "./helpers/setup";

test.beforeEach(async ({ page }) => {
  test.setTimeout(120_000);
  await register(page, "cv-style");
});
test.afterEach(async ({ page }) => {
  expect((await page.request.delete("/api/v1/auth/me", { headers: csrf, data: { confirm: "DELETE", password } })).ok()).toBeTruthy();
});

test("professional links persist and appear in the CV preview and PDF", async ({ page }, info) => {
  await finishOnboarding(page);
  await page.goto("/profile/cv");
  await expect(page.getByText("Add and confirm your profile details to build your CV.", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Download CV", exact: true })).toHaveCount(0);
  for (const fact of [
    { kind: "headline", text: "Product engineer" },
    { kind: "location", text: "Tashkent, Uzbekistan" },
    {
      kind: "summary",
      text: "Engineer building thoughtful products and accessible services. Experienced in shipping useful tools with small teams.",
    },
    {
      kind: "experience",
      text: "Product engineer — Meridian",
      data: {
        title: "Product engineer",
        company: "Meridian",
        start: "2023-02",
        current: true,
        location: "Tashkent",
        description: "Built a planning tool used by 24 colleagues. Improved onboarding for new team members.",
      },
    },
    {
      kind: "education",
      text: "BSc, Engineering, University",
      data: {
        degree: "BSc",
        field: "Engineering",
        institution: "University",
        start: "2019",
        end: "2023",
        details: ["Graduated with honours"],
      },
    },
    {
      kind: "project",
      text: "Community planner",
      data: {
        title: "Community planner",
        url: "https://example.com/planner",
        description: "Built a shared calendar for local volunteers.",
      },
    },
    {
      kind: "volunteering",
      text: "Mentor",
      data: {
        title: "Mentor",
        company: "Community",
        start: "2024",
        current: true,
        description: "Helped new designers build their first portfolio.",
      },
    },
    { kind: "skill", text: "TypeScript", data: { name: "TypeScript", category: "Programming" } },
    { kind: "language", text: "English — C1" },
  ])
    expect((await page.request.post("/api/v1/profile/facts", { headers: csrf, data: fact })).ok()).toBeTruthy();
  await page.goto("/profile");
  const contacts = page.getByRole("region", { name: "Contact details & links", exact: true });
  await contacts.getByRole("button", { name: "Edit contact details", exact: true }).click();
  await contacts.getByLabel("LinkedIn", { exact: true }).fill("javascript:alert(1)");
  await contacts.getByRole("button", { name: "Save contact details", exact: true }).click();
  await expect(contacts.getByRole("alert")).toContainText("Enter a valid website address");
  await contacts.getByLabel("Email for employers", { exact: true }).fill("aziza-career@example.com");
  await contacts.getByLabel("Phone", { exact: true }).fill("+998 90 123 45 67");
  await contacts.getByLabel("LinkedIn", { exact: true }).fill("linkedin.com/in/aziza-karimova");
  await contacts.getByLabel("GitHub", { exact: true }).fill("github.com/aziza");
  await contacts.getByLabel("Portfolio or website", { exact: true }).fill("https://aziza.example.com");
  await page.evaluate(() => document.fonts.ready);
  await page.setViewportSize({ width: info.project.name === "phone" ? 390 : 1440, height: 900 });
  await contacts.scrollIntoViewIfNeeded();
  await contacts.screenshot({ path: info.outputPath("contact-editor.png"), animations: "disabled" });
  await contacts.getByRole("button", { name: "Save contact details", exact: true }).click();
  await expect(contacts.getByRole("status")).toHaveText("Contact details saved");
  await page.reload();
  await expect(contacts.getByText("https://github.com/aziza", { exact: true })).toBeVisible();
  await page.goto("/profile/cv");
  const cv = page.locator(".cv-document");
  await expect(cv.getByRole("link", { name: "linkedin.com/in/aziza-karimova", exact: true })).toHaveAttribute(
    "href",
    "https://linkedin.com/in/aziza-karimova",
  );
  await expect(cv.getByRole("link", { name: "github.com/aziza", exact: true })).toHaveAttribute("href", "https://github.com/aziza");
  await expect(cv.getByRole("heading", { name: "Projects", exact: true })).toBeVisible();
  await expect(cv.getByText("Graduated with honours", { exact: true })).toBeVisible();
  await expect(cv.getByRole("heading", { name: "Volunteering", exact: true })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  await page.screenshot({ path: info.outputPath("cv-preview.png"), fullPage: true, animations: "disabled" });
  if (info.project.name === "phone") {
    await page.setViewportSize({ width: 360, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  }
  const download = page.getByRole("link", { name: "Download CV", exact: true });
  const pdf = await page.request.get((await download.getAttribute("href"))!);
  expect(pdf.status()).toBe(200);
  expect(pdf.headers()["content-type"]).toContain("application/pdf");
  expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");
  await page.goto("/profile");
  await contacts.getByRole("button", { name: "Edit contact details", exact: true }).click();
  await contacts.getByLabel("GitHub", { exact: true }).fill("");
  await contacts.getByRole("button", { name: "Save contact details", exact: true }).click();
  await expect(contacts.getByRole("status")).toHaveText("Contact details saved");
  await page.goto("/profile/cv");
  await expect(cv.getByRole("link", { name: "github.com/aziza", exact: true })).toHaveCount(0);
});

test("setup asks for professional links and protects unsaved contact edits", async ({ page }) => {
  expect(
    (await page.request.post("/api/v1/profile/facts", { headers: csrf, data: { kind: "skill", text: "Product design" } })).ok(),
  ).toBeTruthy();
  await page.goto("/onboarding/facts");
  const contacts = page.getByRole("region", { name: "Contact details & links", exact: true });
  await expect(contacts.getByLabel("LinkedIn", { exact: true })).toBeVisible();
  await expect(contacts.getByLabel("GitHub", { exact: true })).toBeVisible();
  await contacts.getByLabel("LinkedIn", { exact: true }).fill("linkedin.com/in/aziza");
  const next = page.getByRole("button", { name: /looks right/i });
  await expect(next).toBeDisabled();
  await contacts.getByRole("button", { name: "Save contact details", exact: true }).click();
  await expect(next).toBeEnabled();
  await next.click();
  await expect(page).toHaveURL(/onboarding\/preferences/);
});
