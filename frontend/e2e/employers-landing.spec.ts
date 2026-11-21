import { expect, test, type Page } from "@playwright/test";

/**
 * The employers page (HIRING_PLAN.md H14), with a mocked API: the example applicant in the hero, the four steps,
 * what the assistant never does, Telegram, questions and the footer's own links.
 */
async function setup(page: Page, { reach = true }: { reach?: boolean } = {}) {
  await page.addInitScript(() => window.localStorage.setItem("ui.locale", "en"));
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
    return route.fulfill({ status: 401, json: { error: { code: "unauthorized", message: "Sign in" } } });
  });
}

test("the employers page shows what the assistant does, and its limits", async ({ page }) => {
  await setup(page);
  await page.goto("/employers");

  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Hire with an assistant that reads every CV.");
  // The example applicant: the product's own chip and labels, marked as an example.
  await expect(page.getByText("Shows 4 of 5 must-haves")).toBeVisible();
  await expect(page.getByText("Accountant, retail chain, 2022 – now")).toBeVisible();
  await expect(page.getByText("Ask in the interview")).toBeVisible();

  const steps = page.getByRole("region", { name: "How it works" }).getByRole("listitem");
  await expect(steps).toHaveCount(4);
  await expect(steps.nth(1)).toContainText("never by a score");

  await expect(page.getByRole("heading", { name: "The assistant prepares. You decide." })).toBeVisible();
  await expect(page.getByText("It reads the CV without the name, contacts, age or photo.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Hire from Telegram" })).toBeVisible();
  await expect(page.getByText("120+ job seekers with a ready profile")).toBeVisible();
  await expect(page.getByText("A person reads the others first, and any text with warning signs.")).toBeVisible();

  // Questions open one at a time.
  await page.getByText("Can I ask applicants questions?").click();
  await expect(page.getByText(/up to three short ones/)).toBeVisible();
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
  await expect(reach.getByText(/Your vacancy goes to the people it fits/)).toBeVisible();
  await expect(reach.getByText(/job seekers with a ready profile|We are in a pilot/)).toHaveCount(0);
});
