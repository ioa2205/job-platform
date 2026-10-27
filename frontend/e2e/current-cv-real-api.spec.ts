import { expect, test } from "@playwright/test";
import { createTranslator } from "../src/i18n/catalog";
import { csrf, password } from "./helpers/setup";

test.skip(process.env.CANDIDATE_REAL_API !== "1", "Requires the isolated generated-data API harness");
test("current profile exports and past-application CV refresh with the real API", async ({ page, isMobile }, info) => {
  test.setTimeout(120000);
  const t = createTranslator("en").t;
  await page.addInitScript(() => localStorage.setItem("ui.locale", "en"));
  if (isMobile) await page.setViewportSize({ width: 360, height: 844 });
  expect(
    (
      await page.request.post("/api/v1/auth/register", {
        headers: csrf,
        data: {
          email: `current-cv-${Date.now()}@example.com`,
          password,
          displayName: "Generated CV candidate",
          locale: "en",
        },
      })
    ).status(),
  ).toBe(201);
  try {
    expect(
      (await page.request.post("/api/v1/discovery/setup", { headers: csrf, data: { targetRole: "Frontend developer" } })).ok(),
    ).toBeTruthy();
    for (const skill of ["JavaScript", "React"])
      expect(
        (
          await page.request.post("/api/v1/profile/facts", { headers: csrf, data: { kind: "skill", text: skill, data: { name: skill } } })
        ).status(),
      ).toBe(201);
    const summary = await page.request.post("/api/v1/profile/facts", {
      headers: csrf,
      data: { kind: "summary", text: "Original confirmed introduction." },
    });
    const factId = (await summary.json()).fact.id;
    const feed = await (await page.request.get("/api/v1/feed?tab=explore&limit=1")).json();
    const start = await page.request.post(`/api/v1/matches/${feed.items[0].match.id}/applications`, { headers: csrf, data: {} });
    expect(start.status()).toBe(202);
    const id = (await start.json()).application.id;
    await page.goto(`/applications/${id}`);
    await expect(page.getByRole("heading", { name: t("applications.before"), exact: true })).toBeVisible();
    expect(
      (
        await page.request.patch(`/api/v1/profile/facts/${factId}`, {
          headers: csrf,
          data: { text: "Latest confirmed introduction after profile update." },
        })
      ).status(),
    ).toBe(200);
    await page.reload();
    await expect(page.getByRole("heading", { name: t("cvExports.staleTitle") })).toBeVisible();
    await page.getByRole("button", { name: t("cvExports.refresh"), exact: true }).click();
    await expect(page.getByRole("heading", { name: t("cvExports.staleTitle") })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: t("applications.before"), exact: true })).toBeVisible();
    const updated = (await (await page.request.get(`/api/v1/applications/${id}`)).json()).application;
    expect(updated.materials.cv.summary.text).toBe("Latest confirmed introduction after profile update.");
    expect(updated.profileChanged).toBe(false);
    // Marking sent here records test candidate-confirmed history; this harness has no sender workers.
    expect((await page.request.post(`/api/v1/applications/${id}/sent`, { headers: csrf })).status()).toBe(200);
    const original = (await (await page.request.get(`/api/v1/applications/${id}`)).json()).application;
    expect(
      (
        await page.request.patch(`/api/v1/profile/facts/${factId}`, {
          headers: csrf,
          data: { text: "Current profile for a future conversation with this employer." },
        })
      ).status(),
    ).toBe(200);
    await page.goto("/profile/cv");
    for (const template of ["ats", "modern", "classic"] as const) {
      await page.getByRole("radio", { name: new RegExp(`^${t(`cvExports.${template}`)}`) }).check();
      const download = page.waitForEvent("download");
      await page.getByRole("link", { name: t("cvExports.download", { design: t(`cvExports.${template}`) }), exact: true }).click();
      const file = await download;
      expect(file.suggestedFilename()).toBe(`CV_${template}.pdf`);
      await file.saveAs(info.outputPath(`profile-${template}.pdf`));
      expect(await file.failure()).toBeNull();
    }
    await page.goto(`/applications/${id}`);
    await page.getByRole("button", { name: t("cvExports.prepare"), exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: t("cvExports.ready") })).toBeVisible();
    await page.getByRole("radio", { name: /^Classic/ }).check();
    const download = page.waitForEvent("download");
    await page.getByRole("link", { name: t("cvExports.download", { design: "Classic" }), exact: true }).click();
    const file = await download;
    await file.saveAs(info.outputPath("current-tailored-classic.pdf"));
    expect(await file.failure()).toBeNull();
    const final = (await (await page.request.get(`/api/v1/applications/${id}`)).json()).application;
    expect(final.materials.currentCv.cv.summary.text).toBe("Current profile for a future conversation with this employer.");
    expect(final.materials.cv).toEqual(original.materials.cv);
    expect(final.status).toBe("submitted");
    expect(final.evidence).toEqual(original.evidence);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath("real-current-cv.png"), fullPage: true });
  } finally {
    expect((await page.request.delete("/api/v1/auth/me", { headers: csrf, data: { confirm: "DELETE", password } })).status()).toBe(204);
  }
});
