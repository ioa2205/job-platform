import { expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";

/**
 * Interviews and offers (HIRING_PLAN.md H7) against the real API harness (`backend/src/scripts/employer-test-server.ts`,
 * started with EMPLOYER_E2E_FAKE_AI=1 and EMPLOYER_E2E_UNDO_SECONDS so the application is sent at once). A candidate
 * applies; the employer offers three times; the candidate picks the second on Today; the employer sees the chosen
 * time, the interview on the Interviews page and the calendar file, prepares the kit (template questions: the fake
 * model has no kit answer), and sends an offer; the candidate accepts it on Today; the employer sees the answer, marks
 * them hired and keeps the vacancy open. Feedback and "How did it go?" need an interview that has started, which the
 * harness can't make; component and API tests cover them. Desktop and phone.
 */
test.skip(process.env.EMPLOYER_REAL_API !== "1", "Requires the employer API harness and playwright.employer.config.ts");

const password = "Interviews-offers-2026!";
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
  const email = `e2e-h7-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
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
  page.screenshot({ path: `test-results/employer-h7/${isMobile ? "phone" : "desktop"}-${name}.png`, fullPage: true });

async function noHorizontalOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

const dateInput = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

test("three offered times, the candidate picks one, the team prepares, and an offer comes back accepted", async ({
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

    // The employer offers three times, an hour apart.
    await page.goto(`/employer/applicants/${submissionId}`);
    await page.getByRole("button", { name: "Invite to interview" }).click();
    const day = dateInput(new Date(Date.now() + 3 * 86_400_000));
    await page.getByRole("button", { name: "Add another time" }).click();
    await page.getByRole("button", { name: "Add another time" }).click();
    await expect(page.getByRole("button", { name: "Add another time" })).toHaveCount(0);
    for (const [index, time] of ["10:00", "11:00", "12:00"].entries()) {
      await page.getByLabel("Date", { exact: true }).nth(index).fill(day);
      await page.getByLabel("Time", { exact: true }).nth(index).fill(time);
    }
    await page.getByRole("button", { name: "Send the invitation" }).click();
    await expect(page.getByText("Offered times")).toBeVisible();
    await expect(page.getByText("Waiting for their answer")).toBeVisible();
    await noHorizontalOverflow(page);
    await look(page, "applicant-offered-times", isMobile);

    // The candidate picks the second time on Today and accepts.
    await a.page.goto("/today");
    await expect(a.page.getByRole("heading", { name: `${companyName} invites you to an interview` })).toBeVisible();
    const times = a.page.getByRole("group", { name: "Choose a time" }).getByRole("button");
    await expect(times).toHaveCount(3);
    await expect(a.page.getByRole("button", { name: "Accept" })).toBeDisabled();
    await times.nth(1).click();
    await expect(times.nth(1)).toHaveAttribute("aria-pressed", "true");
    await noHorizontalOverflow(a.page);
    await look(a.page, "today-pick-time", isMobile);
    await a.page.getByRole("button", { name: "Accept" }).click();
    await expect(a.page.getByText(/Interview accepted. It is in your Interviews/)).toBeVisible();

    // The employer sees the chosen time and the calendar file, and prepares the kit.
    await page.goto(`/employer/applicants/${submissionId}`);
    await expect(page.getByText(/^They chose .*11/)).toBeVisible();
    await expect(page.getByRole("link", { name: "Add to calendar (.ics)" })).toBeVisible();
    const ics = await page.request.get(
      `/api/v1/employer/companies/${companyId}/interviews/${(await (await page.request.get(`/api/v1/employer/companies/${companyId}/submissions/${submissionId}`)).json()).submission.invites[0].id}/calendar.ics`,
    );
    expect(ics.headers()["content-type"]).toContain("text/calendar");
    expect(await ics.text()).toContain("BEGIN:VEVENT");
    await page.getByRole("button", { name: "Prepare the kit" }).click();
    await expect(page.getByRole("heading", { name: "For the role" })).toBeVisible();
    await expect(page.getByText("Ready-made questions: the assistant was not available.")).toBeVisible();
    await expect(page.getByText("Feedback opens once an interview is agreed.")).toHaveCount(0);
    await noHorizontalOverflow(page);
    await look(page, "applicant-kit", isMobile);

    // The Interviews page lists it under This week or Later, with Open; Interviews is in the navigation.
    await page.getByRole("link", { name: "Interviews" }).first().click();
    await expect(page.getByRole("heading", { name: "Interviews", level: 1 })).toBeVisible();
    await expect(page.getByText("Dilnoza Karimova")).toBeVisible();
    await expect(page.getByText("Agreed", { exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Calendar file" })).toBeVisible();
    await noHorizontalOverflow(page);
    await look(page, "interviews", isMobile);
    await page.getByRole("link", { name: "Open" }).click();
    await expect(page).toHaveURL(new RegExp(`/employer/applicants/${submissionId}`));

    // The offer: the pay and a note; the answer-by date defaults to a week ahead.
    await page.getByRole("button", { name: "Make an offer" }).click();
    await page.getByLabel("Pay").fill("9000000");
    await page.getByLabel("A note for them (optional)").fill("We would be glad to have you.");
    await page.getByRole("button", { name: "Send the offer" }).click();
    await expect(page.getByText(/^Waiting for their answer by/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Withdraw the offer" })).toBeVisible();
    await noHorizontalOverflow(page);
    await look(page, "applicant-offer-sent", isMobile);

    // The candidate finds it on Today and on the application, and accepts.
    await a.page.goto("/today");
    const offerHeading = a.page.getByRole("heading", { name: `${companyName} offers you the job` });
    await expect(offerHeading).toBeVisible();
    await expect(a.page.getByText("We would be glad to have you.")).toBeVisible();
    await expect(a.page.getByText(/Declining withdraws your application/)).toBeVisible();
    await noHorizontalOverflow(a.page);
    await look(a.page, "today-offer", isMobile);
    await a.page.goto(`/applications/${applicationId}`);
    await expect(offerHeading).toBeVisible();
    await a.page.getByRole("button", { name: "Accept" }).click();
    await expect(a.page.getByText(`You accepted. ${companyName} was told.`)).toBeVisible();
    await noHorizontalOverflow(a.page);
    await look(a.page, "application-offer-accepted", isMobile);

    // The answer comes back: the offer's state, the inbox, and Hired with the choice to keep the vacancy open.
    await page.goto(`/employer/applicants/${submissionId}`);
    await expect(page.getByText("Accepted", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Mark as hired" }).click();
    await expect(page.getByRole("heading", { name: "Close the vacancy?" })).toBeVisible();
    await noHorizontalOverflow(page);
    await look(page, "applicant-hired", isMobile);
    await page.getByRole("button", { name: "Keep it open (hiring more people)" }).click();
    await expect(page.getByRole("heading", { name: "Close the vacancy?" })).toHaveCount(0);
    await page.goto("/employer/notifications");
    await expect(page.getByText(/accepted your offer/).first()).toBeVisible();
  } finally {
    await deleteAccount(a.page.request);
    await a.context.close();
    await deleteAccount(page.request);
  }
});
