import { expect, test, type Page } from "@playwright/test";
import { csrf, finishOnboarding, password, register } from "./helpers/setup";

test.beforeEach(async ({ page }) => {
  test.setTimeout(240_000);
  await register(page, "journey");
  await finishOnboarding(page);
  for (const fact of [
    {
      kind: "experience",
      text: "Product designer — Bozor",
      data: { title: "Product designer", company: "Bozor", start: "2022-01", current: true },
    },
    { kind: "skill", text: "Figma" },
  ]) {
    expect((await page.request.post("/api/v1/profile/facts", { headers: csrf, data: fact })).ok()).toBeTruthy();
  }
});

test.afterEach(async ({ page }) => {
  expect((await page.request.delete("/api/v1/auth/me", { headers: csrf, data: { confirm: "DELETE", password } })).ok()).toBeTruthy();
});

async function phoneCheck(page: Page) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const width of [390, 360]) {
    await page.setViewportSize({ width, height: 844 });
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.locator("main").focus();
    // The page's first controls are reachable in DOM order, with visible focus and no tab-bar overlap.
    for (let n = 0; n < 5; n++) {
      await page.keyboard.press("Tab");
      await expect
        .poll(
          () =>
            page.evaluate(() => {
              const el = document.activeElement;
              if (!(el instanceof HTMLElement)) return { visible: false, element: "missing" };
              // Hidden native radios/file inputs expose their focus through the visible label.
              const target = el instanceof HTMLInputElement && el.classList.contains("sr-only") ? (el.labels?.[0] ?? el) : el;
              const rect = target.getBoundingClientRect();
              const style = getComputedStyle(target);
              const hit = document.elementFromPoint(
                Math.min(innerWidth - 1, rect.x + rect.width / 2),
                Math.min(innerHeight - 1, rect.y + rect.height / 2),
              );
              return {
                visible:
                  el.matches(":focus-visible") &&
                  (style.outlineStyle !== "none" || style.boxShadow !== "none") &&
                  !!hit &&
                  (target.contains(hit) || hit.contains(target)),
                element: el.outerHTML.slice(0, 300),
                hit: hit?.outerHTML.slice(0, 150),
                y: rect.y,
                outline: style.outlineStyle,
                focus: el.matches(":focus-visible"),
              };
            }),
          { message: `Keyboard target at ${page.url()}, ${width}px, tab ${n + 1}` },
        )
        .toMatchObject({ visible: true });
    }
  }
}

test("the main candidate journey across screens", async ({ page }, info) => {
  let telegramScripts = 0;
  page.on("request", (request) => {
    if (request.url().startsWith("https://telegram.org/js/")) telegramScripts++;
  });
  const job = await page.request.post("/api/v1/vacancies/manual", {
    headers: csrf,
    timeout: 60_000,
    data: {
      text: `Product Designer — Meridian Journey ${Date.now()} (Toshkent, gibrid)\nMeridian Journey jamoasiga Product Designer kerak. Talablar: e-commerce sohasida 2+ yil tajriba, Figma, prototiplash. Ish haqi: 14–18 mln so‘m oyiga. Rezyume: hr@meridian-journey.uz`,
    },
  });
  expect(job.ok()).toBeTruthy();
  const { vacancyId } = await job.json();
  await page.goto("/today");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  if (info.project.name === "phone") await phoneCheck(page);
  await page.getByRole("link", { name: "Jobs", exact: true }).click();
  await expect(page).toHaveURL(/\/jobs(?:\?|$)/);
  if (info.project.name === "phone") await phoneCheck(page);
  // The feed can contain collected vacancies; use the API-created vacancy's real link.
  const jobLink = page.locator(`a[href="/jobs/${vacancyId}"]`).first();
  if (!(await jobLink.count())) await page.goto(`/jobs/${vacancyId}`);
  else await jobLink.click();
  await expect(page.getByRole("heading", { level: 1, name: /Product Designer/i })).toBeVisible();
  if (info.project.name === "phone") await phoneCheck(page);
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(page.getByText(/ready to review/i).first()).toBeVisible({ timeout: 90_000 });
  await page.getByRole("link", { name: "Open application" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /Here’s what/ })).toBeVisible();
  const applicationPath = new URL(page.url()).pathname;
  if (info.project.name === "phone") await phoneCheck(page);
  await page.getByRole("button", { name: "I sent it" }).click();
  await expect(page.getByText("Sent", { exact: true }).first()).toBeVisible();
  await page.getByRole("navigation", { name: "Main", exact: true }).getByRole("link", { name: "Applications", exact: true }).click();
  const waiting = page.getByRole("heading", { name: "Waiting for employers" }).locator("xpath=following-sibling::div");
  await expect(waiting.locator(`a[href="${applicationPath}"]`)).toBeVisible();
  if (info.project.name === "phone") await phoneCheck(page);
  await waiting.locator(`a[href="${applicationPath}"]`).click();
  await page.getByRole("button", { name: "They invited me to an interview" }).click();
  await page.getByRole("link", { name: "Add the date" }).click();
  const date = new Date();
  date.setDate(date.getDate() + 2);
  await page
    .getByLabel("Date", { exact: true })
    .fill(`${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`);
  await page.getByLabel("Time", { exact: true }).fill("14:00");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("heading", { name: /Interview with Meridian/ })).toBeVisible();
  if (info.project.name === "phone") await phoneCheck(page);
  await page.getByRole("link", { name: "Profile", exact: true }).click();
  await expect(page.getByRole("heading", { name: "What I know about you" })).toBeVisible();
  await expect(page.getByText("Product designer", { exact: true })).toBeVisible();
  if (info.project.name === "phone") {
    await phoneCheck(page);
    await page.context().setOffline(true);
    await expect(page.getByText(/You’re offline/)).toBeVisible();
    await expect(page.getByText("Product designer", { exact: true })).toBeVisible();
    await page.context().setOffline(false);
  }
  await page.goto("/settings/assistant");
  await page.getByRole("button", { name: "Pause everything" }).click();
  await expect(page.getByRole("group", { name: /Assistant is paused/ })).toBeVisible();
  await page.getByRole("button", { name: "Resume", exact: true }).first().click();
  await expect(page.getByRole("group", { name: /Assistant is paused/ })).toHaveCount(0);
  if (info.project.name === "phone") {
    await phoneCheck(page);
    for (const path of ["/interviews", "/profile/cv", "/profile/answers", "/profile/preferences", "/settings/account", "/notifications"]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await phoneCheck(page);
    }
    // Real long content in each supported script; verify wrapping without changing the catalog.
    for (const text of [
      "Электроэнергетикаинфраструктурасиспецмутахассиси".repeat(3),
      "Muvofiqlashtirilayotganmutaxassisliklar".repeat(3),
    ]) {
      expect((await page.request.post("/api/v1/profile/facts", { headers: csrf, data: { kind: "skill", text } })).ok()).toBeTruthy();
      await page.goto("/profile");
      await expect(page.getByText(text, { exact: true })).toBeVisible();
      await phoneCheck(page);
    }
  }
  await page.getByRole("link", { name: /Notifications/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "What I told you" })).toBeVisible();
  expect(telegramScripts).toBe(0);
});
