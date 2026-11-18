import { expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";

/**
 * Applications on the platform (EMPLOYER_ADMIN_PLAN.md → M5) against the real API harness
 * (backend/src/scripts/employer-test-server.ts: EMPLOYER_SIDE=on, no AI, its own emptied database, the matching,
 * preparation and sending consumers). Two candidates apply to an employer's vacancy, one through the web app and one
 * through the API; after the one-minute undo window the employer shortlists one and turns the other down, and each
 * candidate's tracker says what happened. Desktop and phone.
 */
test.skip(process.env.EMPLOYER_REAL_API !== "1", "Requires the employer API harness and playwright.employer.config.ts");

const password = "Platform-applications-2026!";
const csrf = { "X-Requested-With": "fetch" };

const CONTENT = {
  title: "Buxgalter",
  description: "Oila Market do‘konlar tarmog‘iga tajribali buxgalter kerak. Birlamchi hujjatlar, 1C da hisob yuritish va oylik hisobotlar.",
  responsibilities: ["1C da hisob yuritish", "Oylik hisobotlarni tayyorlash"],
  requirements: ["2 yil tajriba", "1C va Excel"],
  skills: ["1C", "Excel", "Power BI"],
  salaryMin: 7000000,
  salaryMax: 9000000,
  salaryCurrency: "UZS",
  salaryPeriod: "month",
  city: "Toshkent",
  workFormat: "office",
};

async function register(request: APIRequestContext, name: string) {
  const email = `e2e-platform-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  const response = await request.post("/api/v1/auth/register", {
    headers: csrf,
    data: { email, password, displayName: name, locale: "en" },
  });
  expect(response.status()).toBe(201);
}

const deleteAccount = (request: APIRequestContext) =>
  request.delete("/api/v1/auth/me", { headers: csrf, data: { confirm: "DELETE", password } });

/** An accountant who has finished setup and lets the assistant send after a one-minute undo window. */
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

/** One look at each new page per project (desktop and phone), kept with the test results. */
const look = (page: Page, name: string, isMobile: boolean) =>
  page.screenshot({ path: `test-results/employer-m5/${isMobile ? "phone" : "desktop"}-${name}.png`, fullPage: true });

async function noHorizontalOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

test("candidates apply on the platform, the employer answers, and each candidate sees the honest status", async ({
  page,
  browser,
  isMobile,
}) => {
  test.setTimeout(240_000);
  const settings = await (await page.request.get("/api/v1/auth/config")).json();
  test.skip(!settings.employerEnabled, "Start backend/src/scripts/employer-test-server.ts first");
  await page.addInitScript(() => window.localStorage.getItem("ui.locale") || window.localStorage.setItem("ui.locale", "en"));
  if (isMobile) await page.setViewportSize({ width: 360, height: 780 });

  const companyName = `Oila Market ${Date.now().toString(36)}`;
  await register(page.request, "Malika Owner");
  const created = await page.request.post("/api/v1/employer/companies", { headers: csrf, data: { name: companyName, kind: "company" } });
  expect(created.status()).toBe(201);
  const companyId: string = (await created.json()).company.id;

  const a = await candidate(browser, isMobile, "Dilnoza Karimova");
  const b = await candidate(browser, isMobile, "Bekzod Aliyev");
  try {
    // The employer publishes; the harness reviews nothing, so it is live at once and matched to both candidates.
    const draft = await page.request.post(`/api/v1/employer/companies/${companyId}/postings`, {
      headers: csrf,
      data: { content: CONTENT },
    });
    const postingId: string = (await draft.json()).posting.id;
    const published = await page.request.post(`/api/v1/employer/companies/${companyId}/postings/${postingId}/publish`, { headers: csrf });
    expect((await published.json()).outcome).toBe("published");
    const vacancyId: string = (await published.json()).posting.vacancyId;

    // Candidate A applies in the web app and taps Send; the page says exactly what the employer receives.
    await matchFor(a.page, vacancyId);
    await a.page.goto(`/jobs/${vacancyId}`);
    await a.page.getByRole("button", { name: "Apply" }).first().click();
    await expect.poll(async () => (await applicationFor(a.page, vacancyId))?.status, { timeout: 60_000 }).toBe("prepared");
    const first = (await applicationFor(a.page, vacancyId))!;
    await a.page.goto(`/applications/${first.id}`);
    await expect(a.page.getByText(`${companyName} receives this CV and message in their inbox`)).toBeVisible();
    await noHorizontalOverflow(a.page);
    await a.page
      .getByRole("button", { name: `Send to ${companyName}` })
      .filter({ visible: true })
      .first()
      .click();
    await expect.poll(async () => (await applicationFor(a.page, vacancyId))?.status).toBe("approved");

    // Candidate B applies through the API, the way a mobile client would.
    const matchB = await matchFor(b.page, vacancyId);
    const startedB = await b.page.request.post(`/api/v1/matches/${matchB}/applications`, { headers: csrf, data: {} });
    const second: string = (await startedB.json()).application.id;
    expect((await startedB.json()).application.channel).toBe("platform");
    await expect.poll(async () => (await applicationFor(b.page, vacancyId))?.status, { timeout: 60_000 }).toBe("prepared");
    expect((await b.page.request.post(`/api/v1/applications/${second}/approve`, { headers: csrf })).status()).toBe(202);

    // After the undo window both are delivered to the employer's inbox.
    for (const c of [a, b])
      await expect
        .poll(async () => (await applicationFor(c.page, vacancyId))?.status, { timeout: 120_000, intervals: [3000] })
        .toBe("submitted");
    await a.page.goto(`/applications/${first.id}`);
    await expect(a.page.getByText(/Sent · delivered on/)).toBeVisible();

    // The employer's overview states the day; the applicants list has both.
    await page.goto("/employer");
    await expect(page.getByRole("heading", { level: 1, name: /2 new applicants/ })).toBeVisible();
    await noHorizontalOverflow(page);
    await look(page, "overview", isMobile);
    await page.goto("/employer/applicants");
    await expect(page.getByRole("link", { name: /Dilnoza Karimova/ })).toBeVisible();
    await expect(page.getByRole("link", { name: /Bekzod Aliyev/ })).toBeVisible();
    await noHorizontalOverflow(page);
    await look(page, "applicants", isMobile);

    // Shortlist A from the applicant page: the CV as sent and what it mentions are there.
    await page.getByRole("link", { name: /Dilnoza Karimova/ }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Dilnoza Karimova" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "What the CV mentions" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Call +998901112233" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Download CV (PDF)" })).toBeVisible();
    await noHorizontalOverflow(page);
    await look(page, "applicant", isMobile);
    await page.getByRole("button", { name: "Shortlist" }).click();
    await expect(page.getByText("Shortlisted").first()).toBeVisible();

    // Turn B down with a reason; the dialog says they will be told and that it is final.
    await page.goto("/employer/applicants");
    await page.getByRole("link", { name: /Bekzod Aliyev/ }).click();
    await page.getByRole("button", { name: "Not a fit" }).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog.getByText("Bekzod Aliyev will be told, with the reason you choose. This cannot be undone.")).toBeVisible();
    await dialog.getByRole("radio", { name: "The position is filled" }).check();
    await dialog.getByRole("button", { name: "Tell them" }).click();
    await expect(page.getByText("This outcome is final.")).toBeVisible();

    // Each candidate sees exactly what the employer did.
    await a.page.goto("/applications");
    await expect(a.page.getByText("Viewed by the employer").first()).toBeVisible();
    await b.page.goto(`/applications/${second}`);
    await expect(b.page.getByText("Not selected — position filled")).toBeVisible();
    await noHorizontalOverflow(b.page);
    await look(b.page, "candidate-application", isMobile);
    await page.goto(`/employer/vacancies/${postingId}/applicants`);
    await expect(page.getByRole("button", { name: /Not a fit/ })).toBeVisible();
    await noHorizontalOverflow(page);
    await look(page, "vacancy-applicants", isMobile);
  } finally {
    for (const c of [a, b]) {
      await deleteAccount(c.page.request);
      await c.context.close();
    }
    await deleteAccount(page.request);
  }
});
