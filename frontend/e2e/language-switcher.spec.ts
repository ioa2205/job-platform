import { expect, test, type Page } from "@playwright/test";
import { createTranslator } from "../src/i18n/catalog";
import { localeInfo, type Locale } from "../src/i18n/locales";
import { candidateFixture } from "./helpers/candidate-fixture";

async function chooseLanguage(page: Page, current: Locale, next: Locale, mobile: boolean) {
  const t = createTranslator(current).t;
  const name = mobile
    ? t("account.menu", { name: "Aziza Karimova" })
    : `${localeInfo[current].short}, ${t("language.current", { name: localeInfo[current].endonym })}`;
  await page.getByRole("button", { name, exact: true }).click();
  await page.getByRole("menuitemradio", { name: localeInfo[next].endonym, exact: true }).click();
}

test("language stays responsive during slow saves and fits every header", async ({ page, isMobile }, info) => {
  test.setTimeout(90000);
  const state = await candidateFixture(page, "en");
  state.user.discoveryReady = true;
  state.user.onboardingStep = "done";
  const pending: Array<{ locale: "en" | "ru" | "uz"; release: () => void }> = [];
  await page.route("**/api/v1/auth/me", async (route) => {
    if (route.request().method() !== "PATCH") return route.fallback();
    const { locale } = route.request().postDataJSON() as { locale: "en" | "ru" | "uz" };
    expect(route.request().headers()["x-requested-with"]).toBe("fetch");
    await new Promise<void>((release) => pending.push({ locale, release }));
    state.user.locale = locale;
    await route.fulfill({ json: { user: { ...state.user } } });
  });
  if (isMobile) await page.setViewportSize({ width: 360, height: 844 });
  await page.goto("/jobs");
  await expect(page.getByRole("link", { name: /Frontend developer 1 / }).first()).toBeVisible();
  const feeds = () => state.requests.filter((request) => request.path === "/feed").length;
  const initialFeeds = feeds();
  let current: Locale = "en";
  let saves = 0;
  for (const next of ["uz-Latn", "uz-Cyrl", "ru", "en"] as const) {
    const changesAccount = localeInfo[current].short !== localeInfo[next].short && !(current.startsWith("uz") && next.startsWith("uz"));
    await chooseLanguage(page, current, next, isMobile);
    // The API response is deliberately held until after the translated page is checked.
    await expect(page.locator("html")).toHaveAttribute("lang", localeInfo[next].tag);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(createTranslator(next).t("nav.jobs"));
    await expect(page.getByRole("link", { name: /Frontend developer 1 / }).first()).toBeVisible();
    expect(feeds()).toBe(initialFeeds);
    if (changesAccount) {
      await expect.poll(() => pending.length).toBe(saves + 1);
      pending[saves++]!.release();
      await expect.poll(() => page.evaluate(() => localStorage.getItem("ui.locale.pending"))).toBeNull();
    }
    current = next;
    for (const width of isMobile ? [320, 360, 390] : [1024, 1280, 1440]) {
      await page.setViewportSize({ width, height: isMobile ? 844 : 900 });
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      if (!isMobile) {
        const trigger = page.getByRole("button", {
          name: `${localeInfo[next].short}, ${createTranslator(next).t("language.current", { name: localeInfo[next].endonym })}`,
          exact: true,
        });
        await expect(trigger).toBeVisible();
        const layout = await trigger.evaluate((element) => {
          const label = element.querySelector("span")!;
          const box = element.getBoundingClientRect();
          return {
            nowrap: getComputedStyle(label).whiteSpace,
            labelHeight: label.getBoundingClientRect().height,
            height: box.height,
            withinPage: box.left >= 0 && box.right <= innerWidth,
          };
        });
        expect(layout).toMatchObject({ nowrap: "nowrap", height: 44, withinPage: true });
        expect(layout.labelHeight).toBeLessThan(24);
      }
    }
    if (isMobile) await page.setViewportSize({ width: 360, height: 844 });
    await page.screenshot({ path: info.outputPath(`header-${next}.png`) });
  }
  expect(saves).toBe(3);
  expect(state.unexpected).toEqual([]);
});

test("public language controls fit landing, login and legal headers", async ({ page, isMobile }, info) => {
  test.setTimeout(90000);
  await candidateFixture(page, "uz-Latn");
  await page.route("**/api/v1/auth/me", (route) => route.fulfill({ status: 401, json: { error: { code: "unauthorized" } } }));
  await page.route("**/api/v1/auth/config", (route) =>
    route.fulfill({
      json: {
        emailEnabled: true,
        telegramEnabled: false,
        botUsername: null,
        aiEnabled: false,
        googleEnabled: false,
        phoneEnabled: false,
        employerEnabled: true,
        employerPublic: true,
      },
    }),
  );
  await page.route("**/api/v1/public/jobs", (route) => route.fulfill({ json: { items: [] } }));
  await page.route("**/api/v1/public/reach", (route) => route.fulfill({ json: { profiles: 120, vacanciesThisWeek: 1200 } }));
  for (const path of ["/", "/employers", "/login", "/privacy"]) {
    await page.goto(path);
    let current: Locale = "uz-Latn";
    for (const next of ["uz-Latn", "uz-Cyrl", "ru", "en"] as const) {
      await chooseLanguage(page, current, next, false);
      current = next;
      await expect(page.locator("html")).toHaveAttribute("lang", localeInfo[next].tag);
      for (const width of isMobile ? [320, 360] : [1024, 1440]) {
        await page.setViewportSize({ width, height: isMobile ? 844 : 900 });
        const trigger = page.getByRole("button", {
          name: `${localeInfo[next].short}, ${createTranslator(next).t("language.current", { name: localeInfo[next].endonym })}`,
          exact: true,
        });
        await expect(trigger).toBeVisible();
        expect(
          await trigger.evaluate((element) => {
            const box = element.getBoundingClientRect();
            const label = element.querySelector("span")!;
            return (
              box.left >= 0 &&
              box.right <= innerWidth &&
              getComputedStyle(label).whiteSpace === "nowrap" &&
              label.getBoundingClientRect().height < 24
            );
          }),
        ).toBe(true);
      }
      if (path === "/" && next === "uz-Latn") await page.screenshot({ path: info.outputPath("public-language-pill.png") });
    }
  }
});
