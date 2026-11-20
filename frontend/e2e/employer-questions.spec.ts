import { expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";

/**
 * Screening questions (HIRING_PLAN.md → H9) against the real API harness (backend/src/scripts/employer-test-server.ts:
 * EMPLOYER_SIDE=on, no AI, its own emptied database, the matching, preparation and sending consumers). The employer adds
 * a common question and their own yes/no question where only a yes fits in the editor; the job page and the public page
 * list them. One candidate's saved answer fills the first one in, Send waits until they answer the second, and they
 * send from the web app; another answers no through the API, after the approve was refused without it. The employer
 * sees the answers on the rows and the applicant page, filters by the no, and selects everyone who answered no.
 * Desktop and phone.
 */
test.skip(process.env.EMPLOYER_REAL_API !== "1", "Requires the employer API harness and playwright.employer.config.ts");

const password = "Screening-questions-2026!";
const csrf = { "X-Requested-With": "fetch" };
const LICENCE = "Do you have a category B driving licence?";

const CONTENT = {
  title: "Ekspeditor",
  description: "Oila Market do‘konlariga mahsulot yetkazib beruvchi ekspeditor kerak. Hujjatlar, yuk qabul qilish va topshirish.",
  responsibilities: ["Mahsulotni do‘konlarga yetkazish", "Yuk hujjatlarini tekshirish"],
  requirements: ["1 yil tajriba"],
  skills: ["Logistika", "Excel"],
  salaryMin: 6000000,
  salaryMax: 8000000,
  salaryCurrency: "UZS",
  salaryPeriod: "month",
  city: "Toshkent",
  workFormat: "office",
};

async function register(request: APIRequestContext, name: string) {
  const email = `e2e-questions-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  const response = await request.post("/api/v1/auth/register", {
    headers: csrf,
    data: { email, password, displayName: name, locale: "en" },
  });
  expect(response.status()).toBe(201);
}

const deleteAccount = (request: APIRequestContext) =>
  request.delete("/api/v1/auth/me", { headers: csrf, data: { confirm: "DELETE", password } });

/** A forwarder who has finished setup and lets the assistant send after a one-minute undo window. */
async function candidate(browser: Browser, isMobile: boolean, name: string) {
  const context = await browser.newContext(isMobile ? { viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true } : {});
  const page = await context.newPage();
  await page.addInitScript(() => window.localStorage.getItem("ui.locale") || window.localStorage.setItem("ui.locale", "en"));
  await register(page.request, name);
  for (const [kind, text, data] of [
    ["experience", "Ekspeditor — Korzinka", { title: "Ekspeditor", company: "Korzinka", start: "2021-01", current: true }],
    ["skill", "Logistika", { name: "Logistika" }],
    ["skill", "Excel", { name: "Excel" }],
    ["contact", "+998901112244", { type: "phone", value: "+998901112244" }],
  ] as const) {
    expect((await page.request.post("/api/v1/profile/facts", { headers: csrf, data: { kind, text, data } })).status()).toBe(201);
  }
  const preferences = await page.request.put("/api/v1/profile/preferences", {
    headers: csrf,
    data: {
      targetRoles: ["Ekspeditor"],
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
  page.screenshot({ path: `test-results/employer-h9/${isMobile ? "phone" : "desktop"}-${name}.png`, fullPage: true });

async function noHorizontalOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

test("the employer asks questions, every applicant answers them before sending, and the employer filters by the answers", async ({
  page,
  browser,
  isMobile,
}) => {
  test.setTimeout(420_000);
  const settings = await (await page.request.get("/api/v1/auth/config")).json();
  test.skip(!settings.employerEnabled, "Start backend/src/scripts/employer-test-server.ts first");
  await page.addInitScript(() => window.localStorage.getItem("ui.locale") || window.localStorage.setItem("ui.locale", "en"));
  if (isMobile) await page.setViewportSize({ width: 360, height: 780 });

  const companyName = `Oila Market ${Date.now().toString(36)}`;
  await register(page.request, "Malika Owner");
  const created = await page.request.post("/api/v1/employer/companies", { headers: csrf, data: { name: companyName, kind: "company" } });
  expect(created.status()).toBe(201);
  const companyId: string = (await created.json()).company.id;
  const draft = await page.request.post(`/api/v1/employer/companies/${companyId}/postings`, { headers: csrf, data: { content: CONTENT } });
  const postingId: string = (await draft.json()).posting.id;

  const a = await candidate(browser, isMobile, "Dilnoza Karimova");
  const b = await candidate(browser, isMobile, "Bekzod Aliyev");
  try {
    // The editor: a common question as a chip, then the employer's own yes/no question where only a yes fits.
    await page.goto(`/employer/vacancies/${postingId}/edit`);
    const editor = page.getByTestId("questions-editor");
    await expect(editor.getByRole("heading", { name: "Questions (optional)" })).toBeVisible();
    await editor.getByRole("button", { name: "When can you start?" }).click();
    await editor.getByRole("button", { name: "Add a yes or no question" }).click();
    await editor.getByLabel("Question 2", { exact: true }).fill(LICENCE);
    await editor.getByLabel("Only a yes fits").check();
    await expect(editor.getByText("2 of 3")).toBeVisible();
    const preview = editor.getByTestId("screening-questions");
    await expect(preview).toContainText("What candidates see");
    await expect(preview).toContainText(LICENCE);
    await noHorizontalOverflow(page);
    await look(page, "editor", isMobile);
    // The draft saves itself.
    await expect(page.getByText("Saved", { exact: true })).toBeVisible({ timeout: 15_000 });
    const saved = await (await page.request.get(`/api/v1/employer/companies/${companyId}/postings/${postingId}`)).json();
    const questions: { id: string; type: string; key?: string; text?: string; mustBeYes?: boolean }[] = saved.posting.content.questions;
    expect(questions).toMatchObject([
      { type: "standard", key: "start_date" },
      { type: "yes_no", text: LICENCE, mustBeYes: true },
    ]);
    const licenceId = questions[1]!.id;

    const published = await page.request.post(`/api/v1/employer/companies/${companyId}/postings/${postingId}/publish`, { headers: csrf });
    expect((await published.json()).outcome).toBe("published");
    const vacancyId: string = (await published.json()).posting.vacancyId;

    // The public page lists the questions, with no answers or anything private.
    await page.goto(`/v/${vacancyId}`);
    const listed = page.getByTestId("screening-questions");
    await expect(listed.getByRole("heading", { name: "The employer asks" })).toBeVisible();
    await expect(listed).toContainText("When can you start?");
    await expect(listed).toContainText(LICENCE);
    await noHorizontalOverflow(page);

    // Candidate A answered the start date before: it fills in. The job page lists both questions.
    expect(
      (await a.page.request.put("/api/v1/profile/answers/start_date", { headers: csrf, data: { answer: "In two weeks" } })).ok(),
    ).toBeTruthy();
    await matchFor(a.page, vacancyId);
    await a.page.goto(`/jobs/${vacancyId}`);
    await expect(a.page.getByTestId("screening-questions")).toContainText(LICENCE);
    await a.page.getByRole("button", { name: "Apply" }).first().click();
    await expect.poll(async () => (await applicationFor(a.page, vacancyId))?.status, { timeout: 60_000 }).toBe("prepared");
    const first = (await applicationFor(a.page, vacancyId))!;
    await a.page.goto(`/applications/${first.id}`);
    const panel = a.page.getByTestId("employer-questions");
    await expect(panel.getByRole("heading", { name: "The employer’s questions" })).toBeVisible();
    await expect(panel.getByText("In two weeks")).toBeVisible();
    await expect(panel.getByText("From your saved answers")).toBeVisible();
    await expect(panel.getByText("Answer 1 question to send.")).toBeVisible();
    const send = a.page
      .getByRole("button", { name: `Send to ${companyName}` })
      .filter({ visible: true })
      .first();
    await expect(send).toBeDisabled();
    await noHorizontalOverflow(a.page);
    await look(a.page, "review-and-send", isMobile);
    await panel.getByText("Yes", { exact: true }).click();
    await expect(panel.getByText("Every question is answered.")).toBeVisible();
    await expect(send).toBeEnabled();
    await send.click();
    await expect.poll(async () => (await applicationFor(a.page, vacancyId))?.status).toBe("approved");

    // Candidate B through the API: approve is refused without the answers; answering no is enough to send.
    const matchB = await matchFor(b.page, vacancyId);
    const startedB = await b.page.request.post(`/api/v1/matches/${matchB}/applications`, { headers: csrf, data: {} });
    const second: string = (await startedB.json()).application.id;
    await expect.poll(async () => (await applicationFor(b.page, vacancyId))?.status, { timeout: 60_000 }).toBe("prepared");
    const refused = await b.page.request.post(`/api/v1/applications/${second}/approve`, { headers: csrf });
    expect(refused.status()).toBe(409);
    expect((await refused.json()).error.code).toBe("answers_missing");
    const detailB = await (await b.page.request.get(`/api/v1/applications/${second}`)).json();
    const startId = detailB.application.materials.questions.find((q: { key: string | null }) => q.key === "start_date").id;
    const answered = await b.page.request.put(`/api/v1/applications/${second}/answers`, {
      headers: csrf,
      data: {
        answers: [
          { id: startId, answer: "From December" },
          { id: licenceId, answer: "no" },
        ],
      },
    });
    expect(answered.ok()).toBeTruthy();
    expect((await b.page.request.post(`/api/v1/applications/${second}/approve`, { headers: csrf })).status()).toBe(202);

    for (const c of [a, b])
      await expect
        .poll(async () => (await applicationFor(c.page, vacancyId))?.status, { timeout: 120_000, intervals: [3000] })
        .toBe("submitted");

    // The rows show each answer in short form; the filter keeps the no; select everyone who answered no.
    await page.goto(`/employer/vacancies/${postingId}`);
    const rowA = page.getByRole("link", { name: /Dilnoza Karimova/ });
    const rowB = page.getByRole("link", { name: /Bekzod Aliyev/ });
    await expect(rowA).toContainText("When can you start?: In two weeks");
    await expect(rowA).toContainText(`${LICENCE}: Yes`);
    await expect(rowB).toContainText(`${LICENCE}: No`);
    await noHorizontalOverflow(page);
    await look(page, "rows", isMobile);
    await page.getByLabel("Answers", { exact: true }).selectOption("no");
    await expect(page).toHaveURL(/answer=no/);
    await expect(rowB).toBeVisible();
    await expect(rowA).toBeHidden();
    await page.getByRole("button", { name: "Select everyone who answered no" }).click();
    await expect(page.getByRole("checkbox", { name: /Bekzod Aliyev/ })).toBeChecked();
    await page.getByLabel("Answers", { exact: true }).selectOption(`${licenceId}:yes`);
    await expect(rowA).toBeVisible();
    await expect(rowB).toBeHidden();

    // The applicant's page: every answer in full.
    await rowA.click();
    const answers = page.getByTestId("screening-answers");
    await expect(answers.getByRole("heading", { name: "Answers to your questions" })).toBeVisible();
    await expect(answers).toContainText("In two weeks");
    await expect(answers).toContainText(LICENCE);
    await noHorizontalOverflow(page);
    await look(page, "applicant", isMobile);
  } finally {
    for (const c of [a, b]) {
      await deleteAccount(c.page.request);
      await c.context.close();
    }
    await deleteAccount(page.request);
  }
});
