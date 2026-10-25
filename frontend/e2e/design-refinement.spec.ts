import { expect, test } from "@playwright/test";
import type { Fact } from "../src/api/types";
import { createTranslator } from "../src/i18n/catalog";
import { candidateFixture } from "./helpers/candidate-fixture";

for (const locale of ["en", "uz-Cyrl"] as const)
  test(`jobs and profile refinement in ${locale}`, async ({ page, isMobile }, info) => {
    test.setTimeout(60000);
    const t = createTranslator(locale).t;
    const state = await candidateFixture(page, locale);
    state.user.discoveryReady = true;
    state.user.onboardingStep = "done";
    if (isMobile) await page.setViewportSize({ width: 360, height: 844 });
    await page.goto("/jobs");
    const filters = page.getByRole("button", { name: t("refinement.filters"), exact: true });
    await expect(filters).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByLabel(t("candidate.minimum"), { exact: true })).toBeHidden();
    await expect(
      page.getByRole("link", { name: `Frontend developer 1 ${t("jobs.at", { company: "Company 1" })}`, exact: true }),
    ).toBeVisible();
    const search = page.getByRole("search");
    expect(await search.locator('input[type="search"]').evaluate((element) => getComputedStyle(element).borderTopWidth)).toBe("0px");
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: info.outputPath("jobs.png"), fullPage: false });
    await filters.focus();
    await filters.press("Enter");
    await expect(page.getByLabel(t("candidate.minimum"), { exact: true })).toBeVisible();
    await page.getByLabel(t("candidate.location"), { exact: true }).fill("Tashkent");
    await page.getByLabel(t("candidate.minimum"), { exact: true }).fill("5000000");
    await page.getByRole("button", { name: t("refinement.apply"), exact: true }).click();
    await expect(page).toHaveURL(/salaryMin=5000000/);
    await expect(filters).toHaveAttribute("aria-expanded", "false");
    await page.reload();
    await expect(page.getByLabel(t("refinement.activeFilters"))).toContainText("Tashkent");
    await page.getByRole("link", { name: t("refinement.removeFilter", { name: "Tashkent" }), exact: true }).click();
    await expect(page).not.toHaveURL(/location=/);
    await expect(page).toHaveURL(/salaryMin=5000000/);
    await page.getByRole("link", { name: t("candidate.reset"), exact: true }).click();
    await expect(page).not.toHaveURL(/salaryMin=/);

    const fact = (n: number, kind: Fact["kind"], text: string, data: Record<string, unknown> = {}): Fact => ({
      id: `22222222-2222-4222-8222-${String(n).padStart(12, "0")}`,
      kind,
      text,
      data,
      source: "candidate",
      status: "confirmed",
      createdAt: "2026-10-25T08:00:00Z",
    });
    const facts = [
      fact(1, "headline", "Frontend developer"),
      fact(2, "summary", "I build accessible interfaces for everyday tasks."),
      fact(3, "project", "Community Planner\nBuilt a calendar and planning workspace.", {
        title: "Community Planner",
        description: "Built a calendar and planning workspace.",
        start: "2026-10",
        end: "2026-12",
      }),
      fact(4, "contact", "https://github.com/aziza/community-planner?tab=readme#setup", {
        type: "github",
        value: "https://github.com/aziza/community-planner?tab=readme#setup",
      }),
      fact(5, "contact", "https://github.com/aziza", { type: "github", value: "https://github.com/aziza" }),
      fact(6, "experience", "Frontend developer — Atlas", {
        title: "Frontend developer",
        company: "Atlas",
        start: "2024-10",
        current: true,
      }),
      fact(7, "skill", "TypeScript"),
      fact(8, "contact", "https://work.example.com/unassigned", {
        type: "website",
        value: "https://work.example.com/unassigned",
        label: "More work",
      }),
    ];
    const preferences = {
      targetRoles: ["Frontend developer"],
      salaryMin: null,
      salaryCurrency: "UZS",
      salaryPeriod: "month",
      salaryGross: null,
      hardRules: {},
      locations: ["Tashkent"],
      workFormats: [],
      schedules: [],
      dealBreakers: [],
      blockedCompanies: [],
      alertMinScore: 75,
      instantAlerts: false,
      digestHour: null,
    };
    await page.route("**/api/v1/profile", (route) => route.fulfill({ json: { facts, preferences, documents: [] } }));
    await page.route("**/api/v1/profile/review", (route) => route.fulfill({ json: { score: 100, items: [] } }));
    await page.route("**/api/v1/profile/answers", (route) => route.fulfill({ json: { answers: [], suggested: [] } }));
    await page.route("**/api/v1/insights/skill-gaps", (route) => route.fulfill({ json: { jobsConsidered: 0, items: [] } }));
    await page.route("**/api/v1/profile/facts/**", async (route) => {
      const entry = facts.find((item) => item.id === route.request().url().split("/").pop())!;
      Object.assign(entry, route.request().postDataJSON());
      await route.fulfill({ json: { fact: entry } });
    });
    await page.goto("/profile");
    const projects = page.getByRole("region", { name: t("refinement.portfolio"), exact: true });
    await expect(projects.getByRole("heading", { name: "Community Planner", exact: true })).toBeVisible();
    await expect(projects.getByRole("link", { name: /github.com\/aziza\/community-planner/ })).toHaveAttribute("href", facts[3]!.text);
    await expect(page.locator("#contacts-section").getByRole("link", { name: "GitHub", exact: true })).toHaveAttribute(
      "href",
      "https://github.com/aziza",
    );
    await expect(page.locator("#contacts-section").getByRole("link", { name: /community-planner/ })).toHaveCount(0);
    await expect(page.locator("#contacts-section").getByRole("link", { name: "More work", exact: true })).toBeVisible();
    expect(
      await page
        .locator("#projects-section")
        .evaluate(
          (element) => element.compareDocumentPosition(document.getElementById("experience-section")!) & Node.DOCUMENT_POSITION_FOLLOWING,
        ),
    ).toBeTruthy();
    await expect(projects).toContainText(locale === "en" ? "Oct 2026" : "октябр 2026");
    expect(await page.locator("body").innerText()).not.toMatch(/\bM\d{1,2}\b/);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: info.outputPath("profile.png"), fullPage: true });
    await projects.getByRole("button", { name: t("refinement.editProject", { name: "Community Planner" }), exact: true }).click();
    await projects.getByLabel(t("refinement.projectLink"), { exact: true }).fill("javascript:alert(1)");
    await projects.getByRole("button", { name: t("onboarding.facts.save"), exact: true }).click();
    await expect(projects.getByRole("alert")).toHaveText(t("cv.invalidLink"));
    await projects.getByLabel(t("refinement.projectLink"), { exact: true }).fill("https://work.example.com/planner?from=profile#demo");
    await projects
      .getByLabel(t("refinement.projectDescription"), { exact: true })
      .fill("Built an accessible calendar and planning workspace.");
    await projects.getByRole("button", { name: t("onboarding.facts.save"), exact: true }).click();
    await expect(projects.getByRole("link", { name: /work.example.com\/planner/ })).toHaveAttribute(
      "href",
      "https://work.example.com/planner?from=profile#demo",
    );
    await page.reload();
    await expect(projects).toContainText("Built an accessible calendar and planning workspace.");
    for (const width of isMobile ? [320, 360] : [1440]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
    expect(state.requests.filter((request) => /send|approve|regenerate/.test(request.path))).toEqual([]);
    expect(state.unexpected).toEqual([]);
  });
