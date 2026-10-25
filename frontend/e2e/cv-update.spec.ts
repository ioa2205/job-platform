import { expect, test } from "@playwright/test";
import type { Fact } from "../src/api/types";
import { createTranslator } from "../src/i18n/catalog";
import { candidateFixture } from "./helpers/candidate-fixture";

for (const locale of ["en", "uz-Cyrl"] as const)
  test(`review and apply a newer CV in ${locale}`, async ({ page, isMobile }, info) => {
    test.setTimeout(90000);
    const t = createTranslator(locale).t;
    const state = await candidateFixture(page, locale);
    state.user.onboardingStep = "done";
    state.user.discoveryReady = true;
    if (isMobile) await page.setViewportSize({ width: 360, height: 844 });
    const fact = (n: number, kind: Fact["kind"], text: string, source: Fact["source"] = "cv"): Fact => ({
      id: `33333333-3333-4333-8333-${String(n).padStart(12, "0")}`,
      kind,
      text,
      source,
      status: "confirmed",
      data: {},
      createdAt: "2026-10-01T08:00:00Z",
    });
    const old = fact(1, "headline", "Frontend developer");
    const manual = fact(2, "summary", "My manually written introduction.", "candidate");
    const skill = { ...fact(3, "skill", "TypeScript"), data: { name: "TypeScript" } };
    const retained = fact(4, "achievement", "Organized a community workshop.");
    state.profile.facts = [old, manual, skill, retained];
    const incoming = [
      { ...old, id: fact(11, "headline", "").id, text: "Senior frontend developer", status: "suggested" as const },
      {
        ...manual,
        id: fact(12, "summary", "").id,
        text: "Introduction from the new CV.",
        source: "cv" as const,
        status: "suggested" as const,
      },
      { ...skill, id: fact(13, "skill", "").id, status: "suggested" as const },
      {
        ...fact(14, "project", "Community planner\nBuilt an accessible planning tool."),
        status: "suggested" as const,
        data: { title: "Community planner", url: "https://github.com/aziza/planner" },
      },
    ];
    const cvDocument = {
      id: "44444444-4444-4444-8444-444444444444",
      filename: "new-cv.pdf",
      mimeType: "application/pdf",
      status: "uploaded" as "uploaded" | "processed",
      error: null,
      questions: [],
      factCount: 4,
      createdAt: "2026-10-25T09:00:00Z",
    };
    let applied: { added: number; updated: number; skipped: number; unchanged: number; appliedAt: string } | null = null;
    let failApply = true;
    let stale = false;
    let revision = "a".repeat(64);
    let polling = 0;
    const submissions: unknown[] = [];
    const review = () => ({
      document: { ...cvDocument, status: "processed" },
      revision,
      applied,
      retained: [retained],
      changes: [
        { incoming: incoming[0]!, current: old, change: "update", selected: true, ambiguous: false },
        { incoming: incoming[1]!, current: manual, change: "update", selected: false, ambiguous: false },
        { incoming: incoming[2]!, current: skill, change: "unchanged", selected: false, ambiguous: false },
        { incoming: incoming[3]!, current: null, change: "add", selected: true, ambiguous: false },
      ],
    });
    await page.route("**/api/v1/profile/review", (route) => route.fulfill({ json: { score: 80, items: [] } }));
    await page.route("**/api/v1/profile/answers", (route) => route.fulfill({ json: { answers: [], suggested: [] } }));
    await page.route("**/api/v1/insights/skill-gaps", (route) => route.fulfill({ json: { jobsConsidered: 0, items: [] } }));
    await page.route("**/api/v1/profile/cv-preview", (route) =>
      route.fulfill({
        json: {
          cv: {
            fullName: "Aziza Karimova",
            headline: old.text,
            summary: null,
            contacts: [],
            experience: [],
            education: [],
            projects: [],
            skills: [],
            languages: [],
            certificates: [],
          },
          language: "en",
        },
      }),
    );
    await page.route("**/api/v1/profile/cv", async (route) => {
      expect(route.request().method()).toBe("POST");
      expect(route.request().headers()["x-requested-with"]).toBe("fetch");
      expect(route.request().postDataBuffer()!.toString()).toContain("new-cv.pdf");
      state.profile.documents = [cvDocument];
      state.profile.facts.push(...incoming);
      await route.fulfill({ status: 202, json: { document: cvDocument } });
    });
    await page.route(`**/api/v1/profile/documents/${cvDocument.id}`, (route) => {
      polling++;
      if (polling > 1) cvDocument.status = "processed";
      return route.fulfill({ json: { document: cvDocument } });
    });
    await page.route(`**/api/v1/profile/documents/${cvDocument.id}/changes`, async (route) => {
      if (route.request().method() === "GET") {
        if (stale) revision = "b".repeat(64);
        stale = false;
        return route.fulfill({ json: review() });
      }
      const body = route.request().postDataJSON() as { acceptedIds: string[] };
      submissions.push(body);
      if (failApply) {
        failApply = false;
        stale = true;
        return route.fulfill({ status: 409, json: { error: { code: "cv_update_stale", message: "Profile changed" } } });
      }
      expect(stale).toBe(false);
      expect(body.acceptedIds.sort()).toEqual([incoming[0]!.id, incoming[3]!.id].sort());
      old.text = incoming[0]!.text;
      state.profile.facts = [old, manual, skill, retained, { ...incoming[3]!, status: "confirmed" }];
      applied = { added: 1, updated: 1, skipped: 1, unchanged: 1, appliedAt: "2026-10-25T10:00:00Z" };
      await route.fulfill({ json: applied });
    });
    await page.goto("/profile");
    await expect(page.getByRole("heading", { name: t("profile.title"), exact: true })).toBeVisible();
    await page
      .getByRole("link", { name: t("cvUpdate.action"), exact: true })
      .first()
      .click();
    await expect(page.getByRole("heading", { name: t("cvUpdate.title"), exact: true })).toBeVisible();
    await page
      .locator('input[type="file"]')
      .first()
      .setInputFiles({ name: "bad.exe", mimeType: "application/octet-stream", buffer: Buffer.from("unreadable") });
    await expect(page.getByRole("alert")).toContainText(t("onboarding.cv.wrongType", { mb: 10 }));
    await page
      .locator('input[type="file"]')
      .first()
      .setInputFiles({ name: "new-cv.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7\nfixture CV") });
    await expect(page).toHaveURL(/document=/);
    await expect(page.getByRole("heading", { name: t("cvUpdate.reviewTitle"), exact: true })).toBeVisible();
    expect(old.text).toBe("Frontend developer");
    const manualChoice = page.getByRole("checkbox", { name: `${t("cvUpdate.useChange")}: ${incoming[1]!.text}`, exact: true });
    await expect(manualChoice).not.toBeChecked();
    await expect(page.getByText(t("cvUpdate.manual"), { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("heading", { name: t("cvUpdate.reviewTitle"), exact: true })).toBeVisible();
    await page.getByRole("button", { name: t("cvUpdate.apply"), exact: true }).click();
    await expect(page.getByRole("alert")).toContainText(t("cvUpdate.stale"));
    expect(old.text).toBe("Frontend developer");
    await page.getByRole("button", { name: t("states.retry"), exact: true }).click();
    await expect(page.getByRole("button", { name: t("cvUpdate.apply"), exact: true })).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(page.getByRole("link", { name: "github.com/aziza/planner", exact: true })).toHaveAttribute(
      "href",
      "https://github.com/aziza/planner",
    );
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: info.outputPath("cv-update-review.png"), fullPage: true });
    for (const width of isMobile ? [320, 360] : [1440]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
    await page.getByRole("button", { name: t("cvUpdate.apply"), exact: true }).click();
    await expect(page.getByRole("heading", { name: t("cvUpdate.doneTitle"), exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("heading", { name: t("cvUpdate.doneTitle"), exact: true })).toBeVisible();
    await page
      .getByRole("link", { name: t("cvUpdate.back"), exact: true })
      .last()
      .click();
    await expect(page.getByText("Senior frontend developer", { exact: true }).last()).toBeVisible();
    await expect(page.getByText(manual.text, { exact: true })).toBeVisible();
    await expect(page.getByText(retained.text, { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Community planner", exact: true })).toBeVisible();
    expect(submissions).toHaveLength(2);
    expect(state.requests.filter((request) => /send|approve|regenerate/.test(request.path))).toEqual([]);
    expect(state.unexpected).toEqual([]);
  });
