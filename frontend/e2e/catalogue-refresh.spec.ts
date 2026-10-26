import { expect, test } from "@playwright/test";
import { createTranslator } from "../src/i18n/catalog";
import { candidateFixture } from "./helpers/candidate-fixture";

for (const locale of ["en", "uz-Cyrl"] as const)
  test(`browse jobs during refresh and receive updates in ${locale}`, async ({ page, isMobile }, info) => {
    test.setTimeout(60000);
    const t = createTranslator(locale).t;
    const state = await candidateFixture(page, locale);
    state.user.discoveryReady = true;
    state.user.onboardingStep = "done";
    state.catalogue.value = { state: "running", revision: "before", updatedAt: null };
    if (isMobile) await page.setViewportSize({ width: 360, height: 844 });
    await page.goto("/jobs?tab=explore&q=frontend");
    const first = page.getByRole("link", { name: /Frontend developer 1 / }).first();
    await expect(first).toBeVisible();
    await expect(page.getByText(t("feedRefresh.updating"), { exact: true })).toBeVisible();
    const feeds = () => state.requests.filter((request) => request.path === "/feed").length;
    const initialFeeds = feeds();
    await expect.poll(() => state.requests.filter((request) => request.path === "/feed/refresh").length).toBeGreaterThanOrEqual(2);
    expect(feeds()).toBe(initialFeeds);
    const incoming = structuredClone(state.rows[0]!);
    incoming.vacancy.id = "33333333-3333-4333-8333-333333333333";
    incoming.vacancy.title = "Frontend developer newly arrived";
    incoming.match.id = "44444444-4444-4444-8444-444444444444";
    state.rows.unshift(incoming);
    state.catalogue.value = { state: "ready", revision: "after", updatedAt: new Date().toISOString() };
    const newJob = page.getByRole("link", { name: /Frontend developer newly arrived/ }).first();
    await expect(newJob).toBeVisible();
    await expect(page).toHaveURL(/tab=explore/);
    await expect(page).toHaveURL(/q=frontend/);
    await expect(page.getByText(t("feedRefresh.updating"), { exact: true })).toBeHidden();
    expect(feeds()).toBe(initialFeeds + 1);
    state.catalogue.value = { ...state.catalogue.value, state: "failed" };
    await page.reload();
    await expect(newJob).toBeVisible();
    await expect(page.getByText(t("feedRefresh.failed"), { exact: true })).toBeVisible();
    await page.screenshot({ path: info.outputPath("jobs-refresh-retains-cards.png") });
    const [request] = await Promise.all([
      page.waitForRequest((request) => request.method() === "POST" && request.url().endsWith("/api/v1/feed/refresh")),
      page.getByRole("button", { name: t("feedRefresh.retry"), exact: true }).click(),
    ]);
    expect(request.headers()["x-requested-with"]).toBe("fetch");
    await expect(page.getByText(t("feedRefresh.updating"), { exact: true })).toBeVisible();
    await expect(newJob).toBeVisible();
    if (isMobile) await page.setViewportSize({ width: 320, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(state.unexpected).toEqual([]);
  });
