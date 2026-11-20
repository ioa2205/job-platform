import { expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";

/**
 * Applications on the platform (EMPLOYER_ADMIN_PLAN.md → M5) against the real API harness
 * (backend/src/scripts/employer-test-server.ts: EMPLOYER_SIDE=on, no AI, its own emptied database, the matching,
 * preparation and sending consumers). Two candidates apply to an employer's vacancy, one through the web app and one
 * through the API; after the one-minute undo window the employer shortlists one and turns the other down, and each
 * candidate's tracker says what happened. M6 adds the interview invitation: the employer invites, the candidate accepts
 * on Today, and the interview is in their Interviews; the employer sees the answer and the next interview. Desktop and
 * phone.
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
const look = (page: Page, name: string, isMobile: boolean, folder = "employer-m5") =>
  page.screenshot({ path: `test-results/${folder}/${isMobile ? "phone" : "desktop"}-${name}.png`, fullPage: true });

async function noHorizontalOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

test("candidates apply on the platform, the employer answers, and each candidate sees the honest status", async ({
  page,
  browser,
  isMobile,
}) => {
  test.setTimeout(360_000);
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
    // H1: the old applicants address opens the vacancy page, with its numbers and pipeline strip.
    await page.goto(`/employer/vacancies/${postingId}/applicants`);
    await expect(page).toHaveURL(new RegExp(`/employer/vacancies/${postingId}(\\?|$)`));
    await expect(page.getByRole("heading", { name: "How it’s going" })).toBeVisible();
    const numbers = page.getByRole("region", { name: "How it’s going" });
    // Two people were suggested the vacancy: below 10, so the number is words.
    await expect(numbers.getByText("Under 10")).toBeVisible();
    const strip = page.getByRole("navigation", { name: "Applicants by stage" });
    await strip.getByRole("button", { name: /Not a fit/ }).click();
    await expect(strip.getByRole("button", { name: /Not a fit/ })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("link", { name: /Bekzod Aliyev/ })).toBeVisible();
    await expect(page.getByRole("link", { name: /Dilnoza Karimova/ })).toBeHidden();
    await noHorizontalOverflow(page);
    await look(page, "vacancy-page", isMobile);
    // The list puts this vacancy first and opens it from its row.
    await page.goto("/employer/vacancies");
    const row = page.getByRole("link", { name: /Buxgalter/ });
    await expect(row).toContainText("2 applicants");
    await noHorizontalOverflow(page);
    await row.click();
    await expect(page).toHaveURL(new RegExp(`/employer/vacancies/${postingId}(\\?|$)`));
  } finally {
    for (const c of [a, b]) {
      await deleteAccount(c.page.request);
      await c.context.close();
    }
    await deleteAccount(page.request);
  }
});

/** A company with one live vacancy (the harness reviews nothing, so it is published at once). */
async function liveVacancy(page: Page) {
  const companyName = `Oila Market ${Date.now().toString(36)}`;
  await register(page.request, "Malika Owner");
  const created = await page.request.post("/api/v1/employer/companies", { headers: csrf, data: { name: companyName, kind: "company" } });
  expect(created.status()).toBe(201);
  const companyId: string = (await created.json()).company.id;
  const draft = await page.request.post(`/api/v1/employer/companies/${companyId}/postings`, { headers: csrf, data: { content: CONTENT } });
  const postingId: string = (await draft.json()).posting.id;
  const published = await page.request.post(`/api/v1/employer/companies/${companyId}/postings/${postingId}/publish`, { headers: csrf });
  expect((await published.json()).outcome).toBe("published");
  return { companyName, companyId, vacancyId: (await published.json()).posting.vacancyId as string };
}

const dateInput = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

test("the employer invites to an interview, the candidate accepts on Today, and it is in their Interviews", async ({
  page,
  browser,
  isMobile,
}) => {
  test.setTimeout(240_000);
  const settings = await (await page.request.get("/api/v1/auth/config")).json();
  test.skip(!settings.employerEnabled, "Start backend/src/scripts/employer-test-server.ts first");
  await page.addInitScript(() => window.localStorage.getItem("ui.locale") || window.localStorage.setItem("ui.locale", "en"));
  if (isMobile) await page.setViewportSize({ width: 360, height: 780 });

  const { companyName, companyId, vacancyId } = await liveVacancy(page);
  const a = await candidate(browser, isMobile, "Dilnoza Karimova");
  try {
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

    // The employer invites from the applicant page with the interview form's fields.
    await page.goto(`/employer/applicants/${submissionId}`);
    await page.getByRole("button", { name: "Invite to interview" }).click();
    const day = new Date(Date.now() + 3 * 86_400_000);
    await page.getByLabel("Date", { exact: true }).fill(dateInput(day));
    await page.getByLabel("Time", { exact: true }).fill("14:00");
    await page.getByLabel("Meeting link").fill("https://meet.example.com/abc-defg-hij");
    await page.getByLabel("A note for them (optional)").fill("Ask for Malika at the reception.");
    await page.getByRole("button", { name: "Send the invitation" }).click();
    await expect(page.getByText("Waiting for their answer")).toBeVisible();
    await noHorizontalOverflow(page);
    await look(page, "applicant-invited", isMobile, "employer-m6");

    // The candidate answers on Today in one tap and finds the interview with its calendar file.
    await a.page.goto("/today");
    const card = a.page.getByRole("heading", { name: `${companyName} invites you to an interview` });
    await expect(card).toBeVisible();
    await expect(a.page.getByText("Ask for Malika at the reception.")).toBeVisible();
    await noHorizontalOverflow(a.page);
    await look(a.page, "today-invite", isMobile, "employer-m6");
    await a.page.getByRole("button", { name: "Accept" }).click();
    await expect(a.page.getByText(/Interview accepted. It is in your Interviews/)).toBeVisible();
    await a.page.getByRole("link", { name: "Open the interview" }).click();
    await expect(a.page.getByRole("link", { name: "Add to calendar" })).toBeVisible();
    await expect(a.page.getByText(`Interview with ${companyName}`).first()).toBeVisible();
    await noHorizontalOverflow(a.page);
    await look(a.page, "interview", isMobile, "employer-m6");
    await a.page.goto(`/applications/${applicationId}`);
    await expect(a.page.getByRole("link", { name: "Open the interview" })).toBeVisible();
    await noHorizontalOverflow(a.page);
    await look(a.page, "candidate-application", isMobile, "employer-m6");

    // The employer sees the answer on the applicant, in the inbox and on the overview's horizon band.
    await page.goto(`/employer/applicants/${submissionId}`);
    await expect(page.getByText("Accepted. It is in their calendar.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Cancel the interview" })).toBeVisible();
    await page.goto("/employer/notifications");
    await expect(page.getByText(/accepted the interview/).first()).toBeVisible();
    // H5: what this member hears in Telegram, saved and still chosen after a reload.
    await expect(page.getByRole("heading", { name: "In Telegram" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Connect it" })).toBeVisible();
    await expect(page.getByRole("radio", { name: /Every new applicant/ })).toBeChecked();
    await page.getByRole("radio", { name: /Only the morning brief/ }).check();
    await page.getByLabel("Brief time").selectOption("08:00");
    await page.getByRole("button", { name: "Save" }).click();
    // In the page, not the live region that also announces it.
    await expect(page.locator("#main").getByText("Saved.", { exact: true })).toBeVisible();
    await noHorizontalOverflow(page);
    await look(page, "inbox-telegram", isMobile, "employer-h5");
    await page.reload();
    await expect(page.getByRole("radio", { name: /Only the morning brief/ })).toBeChecked();
    await expect(page.getByLabel("Brief time")).toHaveValue("08:00");
    await page.goto("/employer");
    await expect(page.getByText("with Dilnoza Karimova")).toBeVisible();
    await noHorizontalOverflow(page);
    await look(page, "overview", isMobile, "employer-m6");
  } finally {
    await deleteAccount(a.page.request);
    await a.context.close();
    await deleteAccount(page.request);
  }
});
