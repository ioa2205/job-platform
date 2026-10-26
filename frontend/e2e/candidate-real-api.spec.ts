import { expect, test } from "@playwright/test";
import { createTranslator } from "../src/i18n/catalog";
import { locales } from "../src/i18n/locales";
import { csrf, password } from "./helpers/setup";

test.skip(process.env.CANDIDATE_REAL_API !== "1", "Requires the dedicated candidate API harness and Playwright config");

// Use candidate-test-server.ts and API_PROXY_TARGET=http://127.0.0.1:4012.
// Every response comes from the real API and dedicated generated-data PostgreSQL database.
for (const locale of locales) {
  test(`real API candidate journey in ${locale}`, async ({ page, isMobile }) => {
    test.setTimeout(120000);
    const t = createTranslator(locale).t;
    await page.addInitScript((language) => {
      localStorage.setItem("ui.locale", language);
    }, locale);
    if (isMobile) await page.setViewportSize({ width: 360, height: 844 });
    const config = await page.request.get("/api/v1/capabilities");
    expect(config.ok()).toBeTruthy();
    expect(await config.json()).toMatchObject({ assessmentMode: "enabled", emailConfigured: false });
    const registered = await page.request.post("/api/v1/auth/register", {
      headers: csrf,
      data: {
        email: `candidate-real-${locale}-${Date.now()}@example.com`,
        password,
        displayName: "Generated candidate",
        locale: locale === "ru" ? "ru" : locale === "en" ? "en" : "uz",
      },
    });
    expect(registered.status()).toBe(201);
    try {
      await page.goto("/onboarding");
      await page.getByLabel(t("candidate.targetRole")).fill("Frontend developer");
      await expect(page.getByRole("status").filter({ hasText: t("candidateRules.draft") })).toBeVisible();
      await page.reload();
      await expect(page.getByLabel(t("candidate.targetRole"))).toHaveValue("Frontend developer");
      await page.getByRole("button", { name: t("candidate.start"), exact: true }).click();
      await expect(page).toHaveURL(/\/jobs/);
      await expect(page.getByText(t("candidate.preliminary"), { exact: false }).first()).toBeVisible();
      const me = await (await page.request.get("/api/v1/auth/me")).json();
      expect(me.user).toMatchObject({ discoveryReady: true, onboardingStep: "cv" });
      const before = await (await page.request.get("/api/v1/profile")).json();
      await page.goto("/jobs?tab=explore");
      await page.getByLabel(t("candidate.search"), { exact: true }).fill("Frontend");
      await page.getByRole("button", { name: t("refinement.filters"), exact: true }).click();
      await page.getByLabel(t("candidate.minimum"), { exact: true }).fill("5000000");
      await page.getByRole("button", { name: t("candidate.search"), exact: true }).click();
      await expect(page).toHaveURL(/q=Frontend/);
      await expect(page.getByText(t("money.notStated"), { exact: true }).first()).toBeVisible();
      await page.getByRole("button", { name: t("jobs.more"), exact: true }).click();
      const compare = page.getByRole("link", { name: `${t("candidate.compare")}: Frontend developer`, exact: true });
      await expect(compare).toHaveCount(26);
      await compare.nth(0).click();
      await compare.nth(1).click();
      await expect(page.getByRole("heading", { name: t("candidate.comparison"), exact: true })).toBeVisible();
      await page.getByLabel(t("candidate.searchName"), { exact: true }).fill("Generated search");
      const savedSearch = page.waitForResponse((r) => r.url().endsWith("/api/v1/saved-searches") && r.request().method() === "POST");
      await page.getByRole("button", { name: t("candidate.saveSearch"), exact: true }).click();
      expect((await savedSearch).status()).toBe(201);
      await page.reload();
      await expect(page.getByLabel(t("candidate.searchName"), { exact: true }).nth(1)).toHaveValue("Generated search");
      const feed = await (await page.request.get("/api/v1/feed?tab=explore&limit=1")).json();
      const { vacancy } = feed.items[0];
      const saved = page.waitForResponse((r) => /\/matches\/[^/]+\/decision$/.test(r.url()) && r.request().method() === "POST");
      await page
        .getByRole("button", {
          name: t("jobs.saveLabel", { job: `${vacancy.title} ${t("jobs.at", { company: vacancy.company })}` }),
          exact: true,
        })
        .click();
      expect((await saved).status()).toBe(200);
      // Add two confirmed facts only when preparing this application; no full CV is required to browse.
      for (const name of ["JavaScript", "React"])
        expect(
          (
            await page.request.post("/api/v1/profile/facts", { headers: csrf, data: { kind: "skill", text: name, data: { name } } })
          ).status(),
        ).toBe(201);
      await page.goto(`/jobs/${vacancy.id}`);
      await expect(page.getByText(t("candidate.confidenceHelp"), { exact: true })).toBeVisible();
      await page.getByRole("button", { name: t("jobs.apply"), exact: true }).click();
      await page.getByRole("link", { name: t("jobs.openApplication"), exact: true }).click();
      await expect(page.getByRole("heading", { name: t("applications.before"), exact: true })).toBeVisible();
      await expect(page.getByRole("heading", { name: t("applications.sendYourself"), exact: true })).toBeVisible();
      await expect(page.getByRole("link", { name: t("applications.openChat"), exact: true })).toHaveAttribute(
        "href",
        "https://t.me/candidate_fixture",
      );
      const interview = await page.request.post("/api/v1/interviews", {
        headers: csrf,
        data: { title: "Generated interview", startsAt: new Date(Date.now() + 3600000).toISOString() },
      });
      expect(interview.status()).toBe(201);
      await page.goto("/today");
      const plan = page.getByRole("region", { name: t("candidate.planTitle"), exact: true });
      const budgetSaved = page.waitForResponse((r) => r.url().endsWith("/api/v1/daily-plan/settings") && r.request().method() === "PUT");
      await plan.getByLabel(t("candidate.budget"), { exact: true }).selectOption("5");
      expect((await budgetSaved).status()).toBe(200);
      await page.reload();
      await expect(plan.getByLabel(t("candidate.budget"), { exact: true })).toHaveValue("5");
      const dismiss = page.waitForResponse((r) => r.url().endsWith("/api/v1/daily-plan/choice") && r.request().method() === "POST");
      await plan
        .getByRole("button", { name: t("candidate.dismiss"), exact: true })
        .first()
        .click();
      expect((await dismiss).status()).toBe(200);
      await page.reload();
      await plan.locator("summary").click();
      await expect(plan.getByRole("button", { name: t("candidate.restore"), exact: true })).toBeVisible();
      await plan.getByRole("button", { name: t("candidate.restore"), exact: true }).click();
      await expect(plan.getByRole("button", { name: t("candidate.dismiss"), exact: true }).first()).toBeVisible();
      const after = await (await page.request.get("/api/v1/profile")).json();
      expect(after.preferences).toEqual(before.preferences);
      const exported = await (await page.request.get("/api/v1/auth/me/export")).json();
      expect(exported.savedSearches).toHaveLength(1);
      expect(exported.dailyPlan.settings.budget).toBe(5);
      expect(exported.applications).toHaveLength(1);
      expect(exported.applications[0]).toMatchObject({ status: "prepared", channel: "telegram", origin: "candidate" });
      expect(exported.connectedAccounts).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    } finally {
      expect((await page.request.delete("/api/v1/auth/me", { headers: csrf, data: { confirm: "DELETE", password } })).ok()).toBeTruthy();
    }
  });
}
