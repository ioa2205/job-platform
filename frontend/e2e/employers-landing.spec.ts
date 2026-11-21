import { expect, test, type Page } from "@playwright/test";
import { createTranslator } from "../src/i18n/catalog";
import type { Locale } from "../src/i18n/locales";

/**
 * The employers page (HIRING_PLAN.md H14), with a mocked API: the example applicant in the hero, the four steps,
 * what the assistant never does, Telegram, questions and the footer's own links.
 */
async function setup(page: Page, { reach = true, locale = "en" }: { reach?: boolean; locale?: Locale } = {}) {
  await page.addInitScript((loc) => window.localStorage.setItem("ui.locale", loc), locale);
  await page.route("**/api/v1/**", async (route) => {
    const url = route.request().url();
    if (url.includes("/auth/config")) {
      return route.fulfill({
        json: {
          emailEnabled: true,
          googleEnabled: false,
          telegramEnabled: false,
          botUsername: null,
          employerEnabled: true,
          employerPublic: true,
        },
      });
    }
    if (url.includes("/public/reach")) {
      return reach
        ? route.fulfill({ json: { profiles: 120, vacanciesThisWeek: 1200 } })
        : route.fulfill({ status: 503, json: { error: { code: "unavailable", message: "Unavailable" } } });
    }
    if (url.includes("/public/jobs")) {
      return route.fulfill({ json: { items: [] } });
    }
    return route.fulfill({ status: 401, json: { error: { code: "unauthorized", message: "Sign in" } } });
  });
}

test("the employers page shows what the assistant does, and its limits", async ({ page }) => {
  await setup(page);
  await page.goto("/employers");

  await expect(page.getByRole("heading", { level: 1 })).toHaveText("See who fits your vacancy first.");
  // The example applicant: the product's own chip and labels, marked as an example.
  await expect(page.getByText("Shows 4 of 5 must-haves")).toBeVisible();
  await expect(page.getByText("Accountant, retail chain, 2022 – now")).toBeVisible();
  await expect(page.getByText("Ask in the interview")).toBeVisible();

  const steps = page.getByRole("region", { name: "How it works" }).getByRole("listitem");
  await expect(steps).toHaveCount(4);
  await expect(steps.nth(1)).toContainText("no scores");

  await expect(page.getByRole("heading", { name: "What the assistant never does" })).toBeVisible();
  await expect(page.getByText("It never sees the candidate’s name, contacts, age, or photo.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Hire from Telegram" })).toBeVisible();
  await expect(page.getByText("120+ job seekers with a ready profile")).toBeVisible();
  await expect(
    page.getByText("Their vacancies go live at once. A person reads the others first, and any text with warning signs."),
  ).toBeVisible();

  // Questions open one at a time.
  await page.getByText("Can I ask applicants questions?").click();
  await expect(page.getByText(/up to three short questions/)).toBeVisible();
  await expect(page.getByText(/Companies, recruiting agencies/)).toBeHidden();

  // The footer leads to this page's sections and to the job seekers' page.
  const footer = page.getByRole("navigation", { name: "Product" });
  await expect(footer.getByRole("link", { name: "How it works" })).toHaveAttribute("href", "#how");
  await expect(footer.getByRole("link", { name: "Questions" })).toHaveAttribute("href", "#questions");
  await footer.getByRole("link", { name: "Job seekers" }).click();
  await expect(page).toHaveURL(/\/$/);
});

test("without the counts, who you reach shows only its lead", async ({ page }) => {
  await setup(page, { reach: false });
  await page.goto("/employers");
  const reach = page.getByRole("region", { name: "Who you reach" });
  await expect(reach.getByText(/Vacancies reach fitting candidates/)).toBeVisible();
  await expect(reach.getByText(/job seekers with a ready profile|We are in a pilot/)).toHaveCount(0);
});

test("landing and employers headers stay single-line without overflow across all 4 locales", async ({ page, isMobile }) => {
  test.setTimeout(90_000);
  await setup(page, { locale: "uz-Latn" });

  for (const locale of ["uz-Latn", "uz-Cyrl", "ru", "en"] as const) {
    const t = createTranslator(locale).t;
    for (const path of ["/", "/employers"] as const) {
      await page.addInitScript((loc) => window.localStorage.setItem("ui.locale", loc), locale);
      for (const viewport of isMobile
        ? [{ width: 360, height: 844 }]
        : [
            { width: 1280, height: 800 },
            { width: 1440, height: 900 },
          ]) {
        await page.setViewportSize(viewport);
        await page.goto(path);
        await page.evaluate((loc) => window.localStorage.setItem("ui.locale", loc), locale);
        await page.reload();
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

        const headerItems = await page.locator("header a:visible, header button:visible").evaluateAll((els) =>
          els.map((el) => {
            const r = el.getBoundingClientRect();
            return { text: el.textContent?.trim(), height: r.height, left: r.left, right: r.right, innerWidth: window.innerWidth };
          }),
        );
        for (const item of headerItems) {
          expect(item.height, `${path} ${locale} ${viewport.width}px "${item.text}" wrapped`).toBeLessThanOrEqual(48);
          expect(item.left, `${path} ${locale} ${viewport.width}px "${item.text}" clipped left`).toBeGreaterThanOrEqual(0);
          expect(item.right, `${path} ${locale} ${viewport.width}px "${item.text}" clipped right`).toBeLessThanOrEqual(item.innerWidth);
        }

        const switchNav = page.getByRole("navigation", { name: t("employer.doors.switchLabel") });
        await expect(switchNav).toBeVisible();
        const switchLinks = await switchNav.locator("a:visible").evaluateAll((els) =>
          els.map((el) => {
            const r = el.getBoundingClientRect();
            return { text: el.textContent?.trim(), height: r.height, left: r.left, right: r.right, innerWidth: window.innerWidth };
          }),
        );
        for (const item of switchLinks) {
          expect(item.height, `${path} ${locale} ${viewport.width}px switch "${item.text}" wrapped`).toBeLessThanOrEqual(44);
          expect(item.left).toBeGreaterThanOrEqual(0);
          expect(item.right).toBeLessThanOrEqual(item.innerWidth);
        }
      }
    }
  }
});
