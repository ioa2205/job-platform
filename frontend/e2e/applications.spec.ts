import { expect, test, type Page, type TestInfo } from "@playwright/test";

const password = "Morning-stack-applications-2026!";
const csrf = { "X-Requested-With": "fetch" };
let applicationId: string;

test.beforeEach(async ({ page }) => {
  test.setTimeout(180_000);
  const email = `e2e-applications-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  const registered = await page.request.post("/api/v1/auth/register", {
    headers: csrf,
    data: { email, password, displayName: "Aziza Karimova", locale: "en" },
  });
  expect(registered.status()).toBe(201);
  const preferences = await page.request.put("/api/v1/profile/preferences", {
    headers: csrf,
    data: {
      targetRoles: ["Product designer"],
      salaryMin: 10_000_000,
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
  const job = await page.request.post("/api/v1/vacancies/manual", {
    headers: csrf,
    timeout: 60_000,
    data: {
      text: "Product Designer — Meridian (Toshkent, gibrid)\nMeridian jamoasiga Product Designer kerak. Talablar: marketplace yoki e-commerce sohasida 2+ yil tajriba, Figma, prototiplash. Ish haqi: 14–18 mln so‘m oyiga. Rezyume: hr@meridian-test.uz",
    },
  });
  expect(job.ok()).toBeTruthy();
  const { matchId } = await job.json();
  const started = await page.request.post(`/api/v1/matches/${matchId}/applications`, { headers: csrf, data: {} });
  expect(started.ok()).toBeTruthy();
  applicationId = (await started.json()).application.id;
  await expect
    .poll(async () => (await (await page.request.get(`/api/v1/applications/${applicationId}`)).json()).application.status, {
      timeout: 90_000,
      intervals: [1000, 2000, 3000],
    })
    .toBe("prepared");
});

test.afterEach(async ({ page }) => {
  const removed = await page.request.delete("/api/v1/auth/me", { headers: csrf, data: { confirm: "DELETE", password } });
  expect(removed.ok()).toBeTruthy();
});

async function inspectLayout(page: Page, info: TestInfo, name: string) {
  await page.evaluate(() => document.fonts.ready);
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport);
    await page.screenshot({ path: info.outputPath(`${name}-${viewport.width}.png`), fullPage: true, animations: "disabled" });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

test("review, edit, send yourself, and record a reply", async ({ page }, info) => {
  await page.goto(`/applications/${applicationId}`);
  await expect(page.getByRole("heading", { level: 1, name: "Here’s what Meridian will get." })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Send it yourself" })).toBeVisible();
  await expect(page.getByText("hr@meridian-test.uz", { exact: true })).toBeVisible();
  await inspectLayout(page, info, "review");
  await page.getByRole("button", { name: "Edit" }).click();
  await page.getByRole("textbox", { name: "Message" }).fill("My own message for Meridian.");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Saved. I’ll keep your wording.")).toBeVisible();
  await page.reload();
  await expect(page.getByText("My own message for Meridian.", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "I sent it" }).click();
  await expect(page.getByText("You confirmed you sent it")).toBeVisible();
  await inspectLayout(page, info, "detail");
  await page.goto("/applications");
  const waiting = page.getByRole("heading", { name: "Waiting for employers" }).locator("xpath=following-sibling::div");
  await expect(waiting.getByRole("link", { name: "Product Designer" })).toBeVisible();
  await inspectLayout(page, info, "tracker");
  await waiting.getByRole("link", { name: "Product Designer" }).click();
  await page.getByRole("button", { name: "They replied" }).click();
  await expect(page.getByText("They replied", { exact: true })).toBeVisible();
  await page.goto("/applications");
  const needs = page.getByRole("heading", { name: "Needs you" }).locator("xpath=following-sibling::div");
  await expect(needs.getByRole("link", { name: "Product Designer" })).toBeVisible();
});
