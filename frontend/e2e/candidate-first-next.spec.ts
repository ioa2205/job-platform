import { expect, test } from "@playwright/test";
import { createTranslator } from "../src/i18n/catalog";
import { locales } from "../src/i18n/locales";
import { candidateFixture } from "./helpers/candidate-fixture";

for (const locale of locales)
  test(`candidate first/next fixture journey in ${locale}`, async ({ page, isMobile }, info) => {
    test.setTimeout(90000);
    const t = createTranslator(locale).t;
    const state = await candidateFixture(page, locale);
    if (isMobile) await page.setViewportSize({ width: 360, height: 844 });
    await page.goto("/onboarding");
    await expect(page.getByRole("heading", { name: t("candidate.setupTitle") })).toBeVisible();
    await page.getByLabel(t("candidate.targetRole")).fill("Frontend developer");
    await expect(page.getByRole("status").filter({ hasText: t("candidateRules.draft") })).toBeVisible();
    await page.reload();
    await expect(page.getByLabel(t("candidate.targetRole"))).toHaveValue("Frontend developer");
    await page.getByRole("button", { name: t("candidate.start") }).click();
    await expect(page).toHaveURL(/\/jobs/);
    await expect(page.getByText(t("candidate.preliminary"), { exact: false }).first()).toBeVisible();
    await expect(page.getByText(t("money.notStated"), { exact: true }).first()).toBeVisible();
    await page.getByLabel(t("candidate.search"), { exact: true }).fill("Frontend");
    await page.getByRole("button", { name: t("refinement.filters"), exact: true }).click();
    await page.getByLabel(t("candidate.minimum"), { exact: true }).fill("5000000");
    await page.getByRole("button", { name: t("candidate.search"), exact: true }).click();
    await expect(page).toHaveURL(/q=Frontend/);
    await expect(page.getByText(t("candidate.broadened"))).toBeVisible();
    await page.getByRole("button", { name: t("jobs.more") }).click();
    await expect(page.getByRole("link", { name: `${t("candidate.compare")}: Frontend developer 21`, exact: true })).toBeVisible();
    for (const n of [1, 2])
      await page.getByRole("link", { name: `${t("candidate.compare")}: Frontend developer ${n}`, exact: true }).click();
    await expect(page.getByRole("heading", { name: t("candidate.comparison") })).toBeVisible();
    await expect(page.locator("#comparison-heading").locator("..").getByText(t("candidate.availability")).first()).toBeVisible();
    await page.getByLabel(t("candidate.searchName"), { exact: true }).fill("Frontend saved");
    await page.getByRole("button", { name: t("candidate.saveSearch") }).click();
    await expect(page.getByLabel(t("candidate.searchName"), { exact: true }).nth(1)).toHaveValue("Frontend saved");
    await page.reload();
    await expect(page.getByLabel(t("candidate.searchName"), { exact: true }).nth(1)).toHaveValue("Frontend saved");
    const job = state.rows[0]!;
    await page
      .getByRole("button", {
        name: t("jobs.saveLabel", { job: `${job.vacancy.title} ${t("jobs.at", { company: job.vacancy.company! })}` }),
        exact: true,
      })
      .click();
    await page.goto(`/jobs/${job.vacancy.id}`);
    await expect(page.getByRole("heading", { name: job.vacancy.title, exact: true })).toBeVisible();
    await expect(page.getByText(t("candidate.confidenceHelp"))).toBeVisible();
    await page.getByRole("button", { name: t("jobs.apply"), exact: true }).click();
    await page.getByRole("link", { name: t("jobs.openApplication"), exact: true }).click();
    await expect(page.getByRole("heading", { name: t("applications.before") })).toBeVisible();
    await expect(page.getByRole("heading", { name: t("applications.sendYourself") })).toBeVisible();
    await expect(page.getByRole("link", { name: t("applications.openChat") })).toHaveAttribute("href", /t\.me\/recruiter_fixture/);
    await page.goto("/today");
    const plan = page.getByRole("region", { name: t("candidate.planTitle") });
    await expect(plan.getByRole("heading", { name: t("candidate.urgent") })).toBeVisible();
    await plan.getByLabel(t("candidate.budget"), { exact: true }).selectOption("5");
    await page.reload();
    await expect(plan.getByLabel(t("candidate.budget"), { exact: true })).toHaveValue("5");
    await plan
      .getByRole("button", { name: t("candidate.dismiss"), exact: true })
      .first()
      .click();
    await page.reload();
    await plan.locator("summary").click();
    await expect(plan.getByRole("button", { name: t("candidate.restore"), exact: true })).toBeVisible();
    await plan.getByRole("button", { name: t("candidate.restore"), exact: true }).click();
    await expect(plan.getByRole("button", { name: t("candidate.dismiss"), exact: true })).toHaveCount(4);
    await plan
      .getByRole("button", { name: t("candidate.snooze"), exact: true })
      .first()
      .click();
    await page.reload();
    await plan.locator("summary").click();
    await expect(plan.getByRole("button", { name: t("candidate.restore"), exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath(`today-${locale}.png`), fullPage: true });
    if (locale === "en" && isMobile) {
      await page.setViewportSize({ width: 320, height: 844 });
      await page.goto("/jobs?tab=explore");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.screenshot({ path: info.outputPath("jobs-320.png"), fullPage: true });
    }
    expect(state.requests.filter((r) => /send|approve|regenerate|connections\/google/.test(r.path))).toEqual([]);
    expect(state.requests.filter((r) => r.path === "/profile/preferences" && r.method !== "GET")).toEqual([]);
    expect(state.unexpected).toEqual([]);
  });

test("comparison preserves unknown and expired states, and privacy describes real limitations", async ({ page }) => {
  const t = createTranslator("en").t;
  const state = await candidateFixture(page, "en");
  state.rows[0]!.vacancy.status = "expired";
  await page.goto(`/jobs?tab=explore&compare=${state.rows[0]!.vacancy.id},99999999-9999-4999-8999-999999999999`);
  const comparison = page.locator("#comparison-heading").locator("..");
  await expect(comparison.getByText(t("jobs.expired"), { exact: true })).toBeVisible();
  await expect(comparison.getByRole("alert")).toBeVisible();
  await page.goto("/privacy");
  await expect(page.getByRole("heading", { name: t("candidate.privacyTitle") })).toBeVisible();
  await expect(page.getByText(t("candidate.ownerMissing"), { exact: true })).toBeVisible();
  expect(state.unexpected).toEqual([]);
});

test("Jobs offers filter reset and retryable temporary failures", async ({ page }) => {
  test.setTimeout(60000);
  const t = createTranslator("en").t;
  const state = await candidateFixture(page, "en");
  await page.goto("/jobs?tab=explore&q=NoSuchGeneratedRole");
  await expect(page.getByText(t("candidate.searching"), { exact: true })).toBeVisible();
  await page.getByRole("link", { name: t("candidate.reset"), exact: true }).click();
  await expect(page).not.toHaveURL(/q=/);
  await expect(page.getByRole("link", { name: `${t("candidate.compare")}: Frontend developer 1`, exact: true })).toBeVisible();
  await page.getByLabel(t("candidate.searchName"), { exact: true }).fill("Initial search");
  const created = page.waitForResponse(
    (response) => response.url().endsWith("/api/v1/saved-searches") && response.request().method() === "POST",
  );
  await page.getByRole("button", { name: t("candidate.saveSearch") }).click();
  expect((await created).status()).toBe(201);
  expect(state.searches).toHaveLength(1);
  await page.getByLabel(t("candidate.searchName"), { exact: true }).nth(1).fill("Updated search");
  const renamed = page.waitForResponse(
    (response) => response.url().includes("/api/v1/saved-searches/") && response.request().method() === "PATCH",
  );
  await page.getByRole("button", { name: t("candidate.rename"), exact: true }).click();
  expect((await renamed).status()).toBe(200);
  await page.reload();
  await expect(page.getByLabel(t("candidate.searchName"), { exact: true }).nth(1)).toHaveValue("Updated search");
  await page.getByRole("button", { name: t("candidate.open"), exact: true }).click();
  await page.getByRole("button", { name: t("candidate.delete"), exact: true }).click();
  await expect(page.getByLabel(t("candidate.searchName"), { exact: true })).toHaveCount(1);
  await page.route("**/api/v1/feed?*", (route) =>
    route.fulfill({ status: 503, json: { error: { code: "temporarily_unavailable", message: "Unavailable" } } }),
  );
  await page.goto("/jobs?tab=explore&q=temporary-failure");
  await expect(page.getByRole("button", { name: t("states.retry"), exact: true })).toBeVisible();
});

test("preserves search queries and filters when navigating into a job and back", async ({ page }) => {
  const t = createTranslator("en").t;
  const state = await candidateFixture(page, "en");
  const sales = structuredClone(state.rows[0]!);
  sales.vacancy.id = "99999999-1111-4111-8111-111111111111";
  sales.vacancy.title = "B2B Sales Manager";
  sales.vacancy.company = "Superclerk";
  sales.vacancy.workFormat = "remote";
  sales.match.id = "99999999-2222-4222-8222-222222222222";
  sales.match.score = 15;
  sales.match.level = "low";
  sales.match.assessment = { ...sales.match.assessment!, fit: "insufficient", rank: 10 };
  state.rows.unshift(sales);

  await page.goto("/jobs");
  // Default view shows profile-fitted jobs and hides low-fit roles.
  await expect(page.getByRole("link", { name: /Frontend developer 1/ }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: /B2B Sales Manager/ })).toHaveCount(0);

  // Search outside profile fit + toggle remote filter.
  const searchBox = page.getByPlaceholder(t("refinement.searchHint"));
  await searchBox.fill("Sales");
  await searchBox.press("Enter");
  await page.getByRole("link", { name: t("refinement.remote"), exact: true }).click();
  await expect(page).toHaveURL(/q=Sales/);
  await expect(page).toHaveURL(/workFormat=remote/);
  await expect(page.getByRole("link", { name: /B2B Sales Manager/ }).first()).toBeVisible();

  // Navigate to detail and back via the in-page Back link.
  await page.locator(`a[href^="/jobs/${sales.vacancy.id}"]`).first().click();
  await expect(page).toHaveURL(new RegExp(`/jobs/${sales.vacancy.id}`));
  await page.getByRole("link", { name: t("jobs.all"), exact: true }).click();
  await expect(page).toHaveURL(/q=Sales/);
  await expect(page).toHaveURL(/workFormat=remote/);
  await expect(page.getByPlaceholder(t("refinement.searchHint"))).toHaveValue("Sales");
  await expect(page.locator(`a[href^="/jobs/${sales.vacancy.id}"]`).first()).toBeVisible();

  // Navigate to detail again and test browser history Back.
  await page.locator(`a[href^="/jobs/${sales.vacancy.id}"]`).first().click();
  await expect(page).toHaveURL(new RegExp(`/jobs/${sales.vacancy.id}`));
  await page.goBack();
  await expect(page).toHaveURL(/q=Sales/);
  await expect(page).toHaveURL(/workFormat=remote/);
  await expect(page.getByPlaceholder(t("refinement.searchHint"))).toHaveValue("Sales");
  await expect(page.locator(`a[href^="/jobs/${sales.vacancy.id}"]`).first()).toBeVisible();
});
