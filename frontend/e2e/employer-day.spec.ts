import { expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";

/**
 * The hiring day (HIRING_PLAN.md H8) against the real API harness (`backend/src/scripts/employer-test-server.ts`,
 * started with EMPLOYER_E2E_FAKE_AI=1, EMPLOYER_E2E_UNDO_SECONDS so the application is sent at once, and
 * EMPLOYER_E2E_WEEKLY_REPORTS=1 so this week's report is made, once, after someone is hired, by the same code as the
 * Monday job). A new company sees its setup steps first; after a candidate applies, the Overview's line and first card
 * are about the new applicant and open review mode; after the hire, the weekly report arrives in the inbox once and
 * its numbers match the vacancy page. Desktop and phone.
 */
test.skip(process.env.EMPLOYER_REAL_API !== "1", "Requires the employer API harness and playwright.employer.config.ts");

const password = "Hiring-day-2026!";
const csrf = { "X-Requested-With": "fetch" };

const CONTENT = {
  title: "Buxgalter",
  description: "Oila Market do‘konlar tarmog‘iga tajribali buxgalter kerak. Birlamchi hujjatlar, 1C da hisob yuritish va oylik hisobotlar.",
  responsibilities: ["1C da hisob yuritish", "Oylik hisobotlarni tayyorlash"],
  mustHaves: ["1C va Excel", "Soliq hisobotlari"],
  skills: ["1C", "Excel"],
  salaryMin: 7000000,
  salaryMax: 9000000,
  salaryCurrency: "UZS",
  salaryPeriod: "month",
  city: "Toshkent",
  workFormat: "office",
};

async function register(request: APIRequestContext, name: string) {
  const email = `e2e-h8-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  const response = await request.post("/api/v1/auth/register", {
    headers: csrf,
    data: { email, password, displayName: name, locale: "en" },
  });
  expect(response.status()).toBe(201);
}

const deleteAccount = (request: APIRequestContext) =>
  request.delete("/api/v1/auth/me", { headers: csrf, data: { confirm: "DELETE", password } });

/** An accountant who has finished setup and lets the assistant send after the undo window. */
async function candidate(browser: Browser, isMobile: boolean, name: string) {
  const context = await browser.newContext(isMobile ? { viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true } : {});
  const page = await context.newPage();
  await page.addInitScript(() => window.localStorage.getItem("ui.locale") || window.localStorage.setItem("ui.locale", "en"));
  await register(page.request, name);
  for (const [kind, text, data] of [
    ["experience", "Buxgalter — Korzinka", { title: "Buxgalter", company: "Korzinka", start: "2020-01", current: true }],
    ["skill", "1C", { name: "1C" }],
    ["skill", "Excel", { name: "Excel" }],
    ["contact", "+998901112233", { type: "phone", value: "+998901112233" }],
  ] as const) {
    expect((await page.request.post("/api/v1/profile/facts", { headers: csrf, data: { kind, text, data } })).status()).toBe(201);
  }
  const preferences = await page.request.put("/api/v1/profile/preferences", {
    headers: csrf,
    data: {
      targetRoles: ["Buxgalter"],
      salaryMin: null,
      salaryCurrency: "UZS",
      salaryPeriod: "month",
      locations: [],
      workFormats: [],
      schedules: [],
      dealBreakers: [],
      blockedCompanies: [],
      alertMinScore: 75,
      instantAlerts: false,
      digestHour: 9,
    },
  });
  expect(preferences.ok()).toBeTruthy();
  expect((await page.request.put("/api/v1/assistant", { headers: csrf, data: { undoMinutes: 1 } })).ok()).toBeTruthy();
  return { context, page };
}

async function matchFor(page: Page, vacancyId: string): Promise<string> {
  let matchId = "";
  await expect
    .poll(
      async () => {
        const feed = await (await page.request.get("/api/v1/feed?tab=explore&limit=50")).json();
        matchId = feed.items.find((i: { vacancy: { id: string } }) => i.vacancy.id === vacancyId)?.match.id ?? "";
        return matchId;
      },
      { timeout: 60_000 },
    )
    .not.toBe("");
  return matchId;
}

async function applicationFor(page: Page, vacancyId: string) {
  const list = await (await page.request.get("/api/v1/applications?group=all")).json();
  return list.items.find((i: { vacancy: { id: string } }) => i.vacancy.id === vacancyId) as { id: string; status: string } | undefined;
}

const look = (page: Page, name: string, isMobile: boolean) =>
  page.screenshot({ path: `test-results/employer-h8/${isMobile ? "phone" : "desktop"}-${name}.png`, fullPage: true });

async function noHorizontalOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

test("setup first, then the line and the first card follow the day, and the weekly report matches the vacancy page", async ({
  page,
  browser,
  isMobile,
}) => {
  test.setTimeout(300_000);
  const settings = await (await page.request.get("/api/v1/auth/config")).json();
  test.skip(!settings.employerEnabled, "Start backend/src/scripts/employer-test-server.ts first");
  await page.addInitScript(() => window.localStorage.getItem("ui.locale") || window.localStorage.setItem("ui.locale", "en"));
  if (isMobile) await page.setViewportSize({ width: 360, height: 780 });

  const companyName = `Oila Market ${Date.now().toString(36)}`;
  await register(page.request, "Malika Owner");
  const a = await candidate(browser, isMobile, "Dilnoza Karimova");
  try {
    const created = await page.request.post("/api/v1/employer/companies", { headers: csrf, data: { name: companyName, kind: "company" } });
    expect(created.status()).toBe(201);
    const companyId: string = (await created.json()).company.id;

    // A new company: its setup steps come first, with the greeting and the date.
    await page.goto("/employer");
    await expect(page.getByText(/^Good (morning|afternoon|evening) · /)).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: "Let’s get your first vacancy out." })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Your first steps" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Post a vacancy" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Needs you" })).toHaveCount(0);
    await noHorizontalOverflow(page);
    await look(page, "overview-setup", isMobile);

    // Publish and let a candidate apply.
    const draft = await page.request.post(`/api/v1/employer/companies/${companyId}/postings`, {
      headers: csrf,
      data: { content: CONTENT },
    });
    const postingId: string = (await draft.json()).posting.id;
    const published = await page.request.post(`/api/v1/employer/companies/${companyId}/postings/${postingId}/publish`, { headers: csrf });
    const publishedBody = await published.json();
    expect(publishedBody.outcome).toBe("published");
    const vacancyId: string = publishedBody.posting.vacancyId;
    const match = await matchFor(a.page, vacancyId);
    const started = await a.page.request.post(`/api/v1/matches/${match}/applications`, { headers: csrf, data: {} });
    const applicationId: string = (await started.json()).application.id;
    await expect.poll(async () => (await applicationFor(a.page, vacancyId))?.status, { timeout: 60_000 }).toBe("prepared");
    expect((await a.page.request.post(`/api/v1/applications/${applicationId}/approve`, { headers: csrf })).status()).toBe(202);
    await expect
      .poll(async () => (await applicationFor(a.page, vacancyId))?.status, { timeout: 120_000, intervals: [3000] })
      .toBe("submitted");
    const inbox = await (await page.request.get(`/api/v1/employer/companies/${companyId}/submissions`)).json();
    const submissionId: string = inbox.items[0].id;

    // The line is about the new applicant (or, if the reading shows every must-have, that they are waiting), and the
    // first card under "Needs you" reviews them.
    await page.goto("/employer");
    await expect(
      page.getByRole("heading", { level: 1, name: /^(1 new applicant\.|1 applicant shows every must-have and is waiting\.)$/ }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { name: "Needs you" })).toBeVisible();
    const cards = page.locator("#needs-title + div > article");
    await expect(cards.first().getByRole("heading", { name: "New applicants" })).toBeVisible();
    await expect(cards.first().getByRole("link", { name: "Dilnoza Karimova" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Live vacancies" })).toBeVisible();
    await expect(page.getByRole("link", { name: /Buxgalter.*1 applicant/ })).toBeVisible();
    await expect(page.getByText("Your first steps")).toHaveCount(0);
    await noHorizontalOverflow(page);
    await look(page, "overview-new", isMobile);
    await cards.first().getByRole("link", { name: "Review 1 new" }).click();
    await expect(page).toHaveURL(new RegExp(`/employer/vacancies/${postingId}/review$`));

    // Hired: this week's report is made once and told in the inbox.
    expect(
      (
        await page.request.post(`/api/v1/employer/companies/${companyId}/submissions/${submissionId}/stage`, {
          headers: csrf,
          data: { stage: "hired" },
        })
      ).status(),
    ).toBe(200);
    await expect
      .poll(async () => (await (await page.request.get(`/api/v1/employer/companies/${companyId}/reports`)).json()).items.length, {
        timeout: 30_000,
      })
      .toBe(1);
    await page.goto("/employer/notifications");
    const told = page.getByRole("link", { name: `Your weekly report for ${companyName} is ready.` });
    await expect(told).toHaveCount(1);
    await told.click();
    await expect(page).toHaveURL(/\/employer\/reports\/\d{4}-\d{2}-\d{2}$/);
    await expect(page.getByRole("heading", { level: 1, name: "Weekly report" })).toBeVisible();

    // Its numbers are the vacancy page's.
    const vacancyPage = await (await page.request.get(`/api/v1/employer/companies/${companyId}/postings/${postingId}`)).json();
    const section = page.getByRole("region", { name: "Buxgalter" });
    const number = (label: string) => section.locator(`dt:text-is("${label}") + dd`);
    await expect(number("Applied")).toHaveText(String(vacancyPage.counts.applicants));
    await expect(number("Hired")).toHaveText(String(vacancyPage.counts.byStage.hired));
    await expect(number("Opened")).toHaveText(String(vacancyPage.counts.openedBy));
    await expect(page.getByText("Dilnoza")).toHaveCount(0);
    await noHorizontalOverflow(page);
    await look(page, "weekly-report", isMobile);

    // Still once, and the Overview's week now counts the hire.
    await page.waitForTimeout(4000);
    expect((await (await page.request.get(`/api/v1/employer/companies/${companyId}/reports`)).json()).items).toHaveLength(1);
    await page.goto("/employer/notifications");
    await expect(page.getByRole("link", { name: `Your weekly report for ${companyName} is ready.` })).toHaveCount(1);
    await page.goto("/employer");
    await expect(page.getByRole("heading", { level: 1, name: "Nothing needs you right now." })).toBeVisible();
    await expect(page.locator('dt:text-is("Hired") + dd')).toHaveText("1");
    await page.getByRole("link", { name: "Weekly report" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Weekly report" })).toBeVisible();
    await noHorizontalOverflow(page);
    await look(page, "overview-after", isMobile);
  } finally {
    await deleteAccount(a.page.request);
    await a.context.close();
    await deleteAccount(page.request);
  }
});
