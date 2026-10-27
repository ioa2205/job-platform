import { expect, test } from "@playwright/test";
import type { Application, TailoredCv } from "../src/api/types";
import { createTranslator } from "../src/i18n/catalog";
import { candidateFixture } from "./helpers/candidate-fixture";

const stamp = "2026-10-27T09:00:00Z";
const id = "55555555-5555-4555-8555-555555555555";
const cv: TailoredCv = {
  fullName: "Aziza Ғуломова",
  headline: "Software engineer",
  location: "Tashkent",
  contacts: [{ type: "email", value: "aziza@example.com" }],
  summary: { text: "Current confirmed summary.", factIds: ["summary"] },
  experience: [
    {
      factId: "job",
      title: "Software engineer",
      company: "Meridian",
      period: "2024-02 – present",
      bullets: [{ text: "Built accessible interfaces.", factIds: ["job"] }],
    },
  ],
  education: [],
  projects: [
    {
      factId: "project",
      title: "Community Planner",
      company: null,
      period: "2025-01 – 2026-10",
      url: "https://github.com/aziza/planner?ref=cv#readme",
      bullets: [{ text: "Helped volunteers coordinate their work.", factIds: ["project"] }],
    },
  ],
  skills: [{ text: "TypeScript", factIds: ["skill"] }],
  languages: [],
  certificates: [],
};
for (const locale of ["en", "uz-Latn", "uz-Cyrl"] as const)
  test(`current CV designs and application refresh in ${locale}`, async ({ page, isMobile }, info) => {
    test.setTimeout(120000);
    const t = createTranslator(locale).t;
    const state = await candidateFixture(page, locale);
    state.user.onboardingStep = "done";
    state.user.discoveryReady = true;
    state.profile.facts = [
      { id, kind: "summary", text: "Current confirmed summary.", data: {}, source: "candidate", status: "confirmed", createdAt: stamp },
    ];
    const browserErrors: string[] = [];
    page.on("pageerror", (error) => browserErrors.push(error.message));
    if (isMobile) await page.setViewportSize({ width: 360, height: 844 });
    await page.route("**/api/v1/profile/review", (route) => route.fulfill({ json: { score: 80, items: [] } }));
    await page.route("**/api/v1/profile/answers", (route) => route.fulfill({ json: { answers: [], suggested: [] } }));
    await page.route("**/api/v1/insights/skill-gaps", (route) => route.fulfill({ json: { jobsConsidered: 0, items: [] } }));
    await page.route("**/api/v1/profile/cv-preview", (route) => route.fulfill({ json: { cv, language: locale === "en" ? "en" : "uz" } }));
    const application: Application = {
      id,
      vacancyId: state.rows[0]!.vacancy.id,
      matchId: state.rows[0]!.match.id,
      channel: "telegram",
      target: "recruiter_fixture",
      status: "prepared",
      language: "en",
      materials: {
        cv: { ...cv, summary: { text: "Original summary.", factIds: ["summary"] } },
        message: { subject: null, body: "My carefully edited message." },
        answers: [],
        editedByCandidate: true,
        profileRevision: "old",
      },
      check: null,
      generatedBy: "fixture",
      evidence: null,
      error: null,
      origin: "candidate",
      sendAt: null,
      submittedAt: null,
      statusChangedAt: stamp,
      createdAt: stamp,
      instructions: { channel: "telegram", target: "recruiter_fixture", link: "https://t.me/recruiter_fixture" },
      allowedStatuses: ["withdrawn"],
      automatic: { available: false, reason: "account_safety" },
      needsCandidate: [],
      changes: null,
      profileChanged: true,
      currentCvChanged: false,
    };
    let preparing = 0,
      currentPreparing = 0,
      firstRefreshFails = true;
    const mutations: string[] = [];
    await page.route("**/api/v1/applications", (route) =>
      route.fulfill({ json: { items: [{ ...application, vacancy: state.rows[0]!.vacancy }], counts: {} } }),
    );
    await page.route("**/api/v1/applications/**", async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (route.request().method() === "POST") {
        mutations.push(path);
        expect(route.request().headers()["x-requested-with"]).toBe("fetch");
        if (path.endsWith("/regenerate")) {
          application.status = "preparing";
          preparing = 1;
        } else if (path.endsWith("/refresh-cv")) {
          if (firstRefreshFails) {
            firstRefreshFails = false;
            return route.fulfill({ status: 503, json: { error: { code: "unknown" } } });
          }
          application.materials!.currentCv = {
            requestId: id,
            profileRevision: "new",
            status: "preparing",
            requestedAt: new Date().toISOString(),
          };
          currentPreparing = 1;
        } else throw new Error(`Unexpected mutation ${path}`);
        return route.fulfill({ status: 202, json: { application } });
      }
      if (preparing++ === 2 && application.status === "preparing") {
        application.status = "prepared";
        application.profileChanged = false;
        application.materials = { ...application.materials!, cv, editedByCandidate: false, profileRevision: "new" };
      }
      if (currentPreparing++ === 2 && application.materials?.currentCv?.status === "preparing") {
        application.materials.currentCv = {
          ...application.materials.currentCv,
          status: "ready",
          cv,
          completedAt: new Date().toISOString(),
        };
      }
      return route.fulfill({ json: { application } });
    });
    await page.goto("/profile");
    const entry = page.getByRole("region", { name: t("cvExports.cardTitle"), exact: true });
    const quickDownload = entry.getByRole("link", { name: t("cv.download"), exact: true });
    await expect(quickDownload).toBeInViewport();
    await expect(quickDownload).toHaveAttribute("href", "/api/v1/profile/cv.pdf?template=ats");
    const quickBox = await quickDownload.boundingBox();
    expect(quickBox!.y + quickBox!.height).toBeLessThan(isMobile ? 844 - 80 : 900);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath("profile-cv-entry.png"), fullPage: false });
    const tools = page.getByRole("navigation", { name: t("cvExports.toolsTitle"), exact: true });
    await expect(tools.getByRole("link")).toHaveCount(4);
    await expect(tools.locator('a[href="/applications"]')).toContainText(t("cvExports.toolsApplications"));
    await expect(tools.locator('a[href="/profile/answers"]')).toContainText(t("profile.links.answers"));
    await expect(tools.locator('a[href="/profile/preferences"]')).toContainText(t("cvExports.toolsPreferences"));
    await expect(tools.locator('a[href="/settings/account"]')).toContainText(t("settings.account.title"));
    expect((await tools.boundingBox())!.y).toBeLessThan((await page.locator("#profile-facts").boundingBox())!.y);
    await tools.screenshot({ path: info.outputPath("profile-tools.png") });
    await entry.getByRole("link", { name: t("cvExports.cardPreview", { design: t("cvExports.classic") }), exact: true }).click();
    await expect(page).toHaveURL(/\/profile\/cv\?template=classic$/);
    await expect(page.locator(".cv-document-classic")).toContainText("Current confirmed summary.");
    await page.reload();
    await expect(page.getByRole("radio", { name: new RegExp(`^${t("cvExports.classic")}`) })).toBeChecked();
    await expect(page.getByRole("group", { name: t("cvExports.choose"), exact: true })).toBeVisible();
    for (const template of ["ats", "modern", "classic"] as const) {
      const radio = page.getByRole("radio", { name: new RegExp(`^${t(`cvExports.${template}`)}`) });
      await radio.check();
      await expect(radio).toBeChecked();
      await expect(page.locator(`.cv-document-${template}`)).toContainText("Current confirmed summary.");
      await expect(
        page.getByRole("link", { name: t("cvExports.download", { design: t(`cvExports.${template}`) }), exact: true }),
      ).toHaveAttribute("href", `/api/v1/profile/cv.pdf?template=${template}`);
      await expect(page.locator(".cv-document").getByRole("link", { name: "Community Planner", exact: true })).toHaveAttribute(
        "href",
        "https://github.com/aziza/planner?ref=cv#readme",
      );
      await page.screenshot({ path: info.outputPath(`profile-${template}.png`), fullPage: true });
    }
    await page.locator(".cv-document").scrollIntoViewIfNeeded();
    const downloadToolbar = page.getByRole("region", { name: t("cvExports.toolbar"), exact: true });
    await expect(
      downloadToolbar.getByRole("link", { name: t("cvExports.download", { design: t("cvExports.classic") }), exact: true }),
    ).toBeInViewport();
    expect((await downloadToolbar.boundingBox())!.y).toBeLessThan(30);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.goto(`/applications/${id}`);
    await expect(page.getByRole("heading", { name: t("cvExports.staleTitle") })).toBeVisible();
    await expect(page.locator("[data-send-footer] button")).toBeDisabled();
    await expect(page.locator(`a[href="/api/v1/applications/${id}/cv.pdf"]`)).toHaveCount(0);
    await page.getByRole("button", { name: t("cvExports.refresh"), exact: true }).click();
    await expect(page.getByRole("alertdialog")).toBeVisible();
    expect(mutations).toHaveLength(0);
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: t("applications.writeAgain"), exact: true })
      .click();
    await expect(page.getByRole("heading", { name: t("cvExports.staleTitle") })).toHaveCount(0);
    await expect(page.getByRole("link", { name: t("applications.openChat"), exact: true })).toBeVisible();
    application.status = "submitted";
    application.submittedAt = stamp;
    application.evidence = { kind: "candidate_confirmed", at: stamp };
    application.profileChanged = true;
    await page.reload();
    await page.getByRole("button", { name: t("cvExports.prepare"), exact: true }).click();
    await expect(page.getByRole("alert").filter({ hasText: t("errors.unknown") })).toBeVisible();
    await page.getByRole("button", { name: t("cvExports.prepare"), exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: t("cvExports.ready") })).toBeVisible();
    for (const template of ["ats", "modern", "classic"] as const) {
      await page.getByRole("radio", { name: new RegExp(`^${t(`cvExports.${template}`)}`) }).check();
      await expect(
        page.getByRole("link", { name: t("cvExports.download", { design: t(`cvExports.${template}`) }), exact: true }),
      ).toHaveAttribute("href", `/api/v1/applications/${id}/cv.pdf?version=current&template=${template}`);
    }
    await page.getByRole("button", { name: t("cvExports.preview"), exact: true }).click();
    await expect(page.getByRole("dialog").locator(".cv-document-classic")).toContainText("Current confirmed summary.");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: t("applications.cancel"), exact: true })
      .click();
    await page.screenshot({ path: info.outputPath("application-current-cv.png"), fullPage: true });
    expect(application.status).toBe("submitted");
    expect(application.evidence).toEqual({ kind: "candidate_confirmed", at: stamp });
    expect(mutations).toEqual([
      `/api/v1/applications/${id}/regenerate`,
      `/api/v1/applications/${id}/refresh-cv`,
      `/api/v1/applications/${id}/refresh-cv`,
    ]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(state.unexpected).toEqual([]);
    expect(browserErrors).toEqual([]);
  });
