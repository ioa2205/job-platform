import { expect, test } from "@playwright/test";
import type { PublicJob } from "../src/api/types";
import { createTranslator } from "../src/i18n/catalog";
import { candidateFixture } from "./helpers/candidate-fixture";

for (const locale of ["en", "uz-Latn", "uz-Cyrl", "ru"] as const) {
  test(`public opportunities and selected-job sign-in in ${locale}`, async ({ page, isMobile }, info) => {
    test.setTimeout(60_000);
    const t = createTranslator(locale).t;
    const state = await candidateFixture(page, locale);
    state.user.discoveryReady = true;
    state.user.onboardingStep = "done";
    let signedIn = false;
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    if (isMobile) await page.setViewportSize({ width: 360, height: 844 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.route("**/api/v1/auth/me", (route) =>
      signedIn ? route.fulfill({ json: { user: state.user } }) : route.fulfill({ status: 401, json: { error: { code: "unauthorized" } } }),
    );
    await page.route("**/api/v1/auth/login", (route) => {
      signedIn = true;
      return route.fulfill({ json: { user: state.user } });
    });
    const items: PublicJob[] = state.rows.slice(0, 6).map(({ vacancy: v }, i) => ({
      id: v.id,
      title: v.title,
      company: i ? v.company : null,
      city: i ? v.city : null,
      workFormat: i ? (v.workFormat as PublicJob["workFormat"]) : null,
      salaryMin: v.salaryMin,
      salaryMax: v.salaryMax,
      salaryCurrency: v.salaryCurrency,
      salaryPeriod: v.salaryPeriod,
      salaryGross: v.salaryGross,
      firstSeenAt: v.firstSeenAt,
    }));
    await page.route("**/api/v1/public/jobs", (route) => route.fulfill({ json: { items } }));
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const section = page.getByRole("region", { name: t("publicJobs.title") });
    await expect(section.getByRole("article")).toHaveCount(6);
    await expect(section).not.toContainText(/HH\.uz|HeadHunter|Telegram/);
    await section.scrollIntoViewIfNeeded();
    await expect(section.getByText(t("publicJobs.salaryUnknown"), { exact: true }).first()).toBeVisible();
    await expect(section.getByText(t("publicJobs.locationUnknown"), { exact: true })).toBeVisible();
    await expect(section.getByText(t("publicJobs.companyUnknown"), { exact: true })).toBeVisible();
    await expect(page.locator("body")).not.toContainText(/M10/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await section.screenshot({ path: info.outputPath(`opportunities-${locale}.png`) });
    const more = section.getByRole("button", { name: t("publicJobs.browse"), exact: true });
    await more.click();
    const browseDialog = page.getByRole("dialog");
    await expect(browseDialog.getByRole("heading", { name: t("publicJobs.browseTitle") })).toBeVisible();
    await expect(browseDialog.getByText(t("publicJobs.benefitSearch"), { exact: true })).toBeVisible();
    const signupHref = await browseDialog.getByRole("link", { name: t("publicJobs.signup"), exact: true }).getAttribute("href");
    expect(new URL(signupHref!, page.url()).searchParams.get("next")).toBe("/jobs?tab=explore");
    await browseDialog.getByRole("link", { name: t("publicJobs.login"), exact: true }).click();
    await expect(page).toHaveURL(/\/login\?next=/);
    expect(new URL(page.url()).searchParams.get("next")).toBe("/jobs?tab=explore");
    expect(await page.evaluate(() => sessionStorage.getItem("auth.next"))).toBe("/jobs?tab=explore");
    await page.goBack();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const selected = items[1]!;
    const card = section.getByRole("button", { name: selected.title, exact: true });
    await card.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText(selected.title, { exact: true })).toBeVisible();
    await dialog.screenshot({ path: info.outputPath(`job-signin-${locale}.png`) });
    await page.keyboard.press("Escape");
    await expect(dialog).not.toBeVisible();
    await expect(card).toBeFocused();
    await card.press("Enter");
    await dialog.getByRole("link", { name: t("publicJobs.signup"), exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/signup\\?next=`));
    expect(new URL(page.url()).searchParams.get("next")).toBe(`/jobs/${selected.id}`);
    await expect(page.getByRole("heading", { level: 1, name: t("auth.signup.title") })).toBeVisible();
    expect(await page.evaluate(() => sessionStorage.getItem("auth.next"))).toBe(`/jobs/${selected.id}`);
    await page.goBack();
    await section.getByRole("button", { name: selected.title, exact: true }).click();
    await page
      .getByRole("dialog")
      .getByRole("link", { name: t("publicJobs.login"), exact: true })
      .click();
    await expect(page).toHaveURL(/\/login\?next=/);
    expect(new URL(page.url()).searchParams.get("next")).toBe(`/jobs/${selected.id}`);
    await page.goto("/login/email");
    await page.getByLabel(t("auth.email.email"), { exact: true }).fill("fixture@example.com");
    await page.getByLabel(t("auth.email.password"), { exact: true }).fill("Fixture-password-42!");
    await page.getByRole("button", { name: t("auth.email.submit"), exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/jobs/${selected.id}$`));
    await expect(page.getByRole("heading", { level: 1, name: selected.title })).toBeVisible();
    expect(await page.evaluate(() => sessionStorage.getItem("auth.next"))).toBeNull();
    expect(errors).toEqual([]);
  });
}

test("a slow or unavailable showcase leaves the landing usable and can retry to an honest empty state", async ({ page }) => {
  const t = createTranslator("en").t;
  await candidateFixture(page, "en");
  await page.route("**/api/v1/auth/me", (route) => route.fulfill({ status: 401, json: { error: { code: "unauthorized" } } }));
  let finish: (() => void) | undefined;
  const held = new Promise<void>((resolve) => {
    finish = resolve;
  });
  let mode: "held" | "failed" | "empty" = "held";
  await page.route("**/api/v1/public/jobs", async (route) => {
    if (mode === "held") await held;
    return route.fulfill({
      status: mode === "empty" ? 200 : 503,
      json: mode === "empty" ? { items: [] } : { error: { code: "unavailable" } },
    });
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("link", { name: t("landing.hero.web"), exact: true })).toBeVisible();
  const section = page.getByRole("region", { name: t("publicJobs.title") });
  await section.scrollIntoViewIfNeeded();
  await expect(section.getByText(t("publicJobs.loading"))).toBeAttached();
  mode = "failed";
  finish!();
  await expect(section.getByText(t("publicJobs.unavailable"), { exact: true })).toBeVisible();
  await expect(section.getByRole("article")).toHaveCount(0);
  mode = "empty";
  await section.getByRole("button", { name: t("publicJobs.retry") }).click();
  await expect(section.getByText(t("publicJobs.empty"), { exact: true })).toBeVisible();
  await expect(section.getByRole("article")).toHaveCount(0);
  await section.getByRole("button", { name: t("publicJobs.browse") }).click();
  await expect(page.getByRole("dialog").getByRole("heading", { name: t("publicJobs.browseTitle") })).toBeVisible();
});
