import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

/**
 * The fit check (HIRING_PLAN.md H3) against the real API of the employer harness
 * (`backend/src/scripts/employer-test-server.ts`) started with EMPLOYER_E2E_FAKE_AI=1: an in-process fake model reads
 * each applicant by plain word matching and returns the CV unchanged as the application. No real provider is called
 * and nothing leaves the machine. Before anyone applies the vacancy page shows an example row; after one candidate
 * applies, the row has its chip, the applicant's page lists every must-have with the CV's words, the employer records
 * their own check and reports a mistake, and the editor warns before changing the must-haves. Desktop and phone.
 */
test.skip(process.env.EMPLOYER_REAL_API !== "1", "Requires the employer API harness and playwright.employer.config.ts");

const password = "Fit-check-review-2026!";
const csrf = { "X-Requested-With": "fetch" };

const CONTENT = {
  title: "Buxgalter",
  description: "Oila Market do‘konlar tarmog‘iga tajribali buxgalter kerak. Birlamchi hujjatlar, 1C da hisob yuritish va oylik hisobotlar.",
  responsibilities: ["1C da hisob yuritish", "Oylik hisobotlarni tayyorlash"],
  mustHaves: ["1C va Excel", "Soliq hisobotlari"],
  niceToHaves: ["Ishonchli va vaqtga rioya qiladigan"],
  skills: ["1C", "Excel"],
  salaryMin: 7000000,
  salaryMax: 9000000,
  salaryCurrency: "UZS",
  salaryPeriod: "month",
  city: "Toshkent",
  workFormat: "office",
};

async function register(request: APIRequestContext, name: string) {
  const email = `e2e-review-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  const response = await request.post("/api/v1/auth/register", {
    headers: csrf,
    data: { email, password, displayName: name, locale: "en" },
  });
  expect(response.status()).toBe(201);
}

const deleteAccount = (request: APIRequestContext) =>
  request.delete("/api/v1/auth/me", { headers: csrf, data: { confirm: "DELETE", password } });

/** An accountant whose CV shows Excel but not tax reports, who lets the assistant send after one minute. */
async function candidate(request: APIRequestContext) {
  await register(request, "Dilnoza Karimova");
  for (const [kind, text, data] of [
    ["experience", "Buxgalter — Korzinka", { title: "Buxgalter", company: "Korzinka", start: "2020-01", current: true }],
    ["skill", "1C", { name: "1C" }],
    ["skill", "Excel", { name: "Excel" }],
    ["contact", "+998901112233", { type: "phone", value: "+998901112233" }],
  ] as const) {
    expect((await request.post("/api/v1/profile/facts", { headers: csrf, data: { kind, text, data } })).status()).toBe(201);
  }
  const preferences = await request.put("/api/v1/profile/preferences", {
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
  expect((await request.put("/api/v1/assistant", { headers: csrf, data: { undoMinutes: 1 } })).ok()).toBeTruthy();
}

const look = (page: Page, name: string, isMobile: boolean) =>
  page.screenshot({ path: `test-results/employer-h3/${isMobile ? "phone" : "desktop"}-${name}.png`, fullPage: true });

async function noHorizontalOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

test("an employer sees what each CV shows against the must-haves, checks a line and reports a mistake", async ({
  page,
  browser,
  isMobile,
}) => {
  test.setTimeout(300_000);
  const config = await (await page.request.get("/api/v1/auth/config")).json();
  test.skip(!config.employerEnabled, "Start backend/src/scripts/employer-test-server.ts first");
  await page.addInitScript(() => window.localStorage.getItem("ui.locale") || window.localStorage.setItem("ui.locale", "en"));
  if (isMobile) await page.setViewportSize({ width: 360, height: 780 });

  await register(page.request, "Malika Owner");
  const seeker = await browser.newContext();
  try {
    const created = await page.request.post("/api/v1/employer/companies", {
      headers: csrf,
      data: { name: `Oila Market ${Date.now().toString(36)}`, kind: "company" },
    });
    expect(created.status()).toBe(201);
    const companyId: string = (await created.json()).company.id;
    const draft = await page.request.post(`/api/v1/employer/companies/${companyId}/postings`, {
      headers: csrf,
      data: { content: CONTENT },
    });
    expect(draft.status()).toBe(201);
    const postingId: string = (await draft.json()).posting.id;
    const published = await page.request.post(`/api/v1/employer/companies/${companyId}/postings/${postingId}/publish`, { headers: csrf });
    expect((await published.json()).outcome).toBe("published");
    const vacancyId: string = (await published.json()).posting.vacancyId;

    // Before anyone applies: an example row shows what each applicant will look like.
    await page.goto(`/employer/vacancies/${postingId}`);
    const example = page.getByTestId("example-applicant");
    await expect(example).toBeVisible();
    await expect(example.getByText("Example", { exact: true })).toBeVisible();
    await noHorizontalOverflow(page);
    await look(page, "example", isMobile);

    // One candidate applies on the platform through the API and is delivered after the undo window.
    await candidate(seeker.request);
    let matchId = "";
    await expect
      .poll(
        async () => {
          const feed = await (await seeker.request.get("/api/v1/feed?tab=explore&limit=50")).json();
          matchId = feed.items.find((i: { vacancy: { id: string } }) => i.vacancy.id === vacancyId)?.match.id ?? "";
          return matchId;
        },
        { timeout: 60_000 },
      )
      .not.toBe("");
    const started = await seeker.request.post(`/api/v1/matches/${matchId}/applications`, { headers: csrf, data: {} });
    const applicationId: string = (await started.json()).application.id;
    const status = async () => (await (await seeker.request.get(`/api/v1/applications/${applicationId}`)).json()).application?.status;
    await expect.poll(status, { timeout: 60_000 }).toBe("prepared");
    expect((await seeker.request.post(`/api/v1/applications/${applicationId}/approve`, { headers: csrf })).status()).toBe(202);
    await expect.poll(status, { timeout: 150_000, intervals: [3000] }).toBe("submitted");

    // The assistant reads the applicant (the fake answers at once).
    const list = `/api/v1/employer/companies/${companyId}/postings/${postingId}/submissions`;
    await expect
      .poll(async () => (await (await page.request.get(list)).json()).items?.[0]?.review?.status, { timeout: 60_000 })
      .toBe("ready");
    expect((await (await page.request.get(list)).json()).sort).toBe("fit");

    // The row: the chip, the short summary, the order by fit.
    await page.goto(`/employer/vacancies/${postingId}`);
    const row = page.getByRole("link", { name: /Dilnoza Karimova/ });
    await expect(row).toBeVisible();
    await expect(page.getByText("Shows 1 of 2 must-haves").first()).toBeVisible();
    await expect(page.getByRole("combobox").first()).toBeVisible();
    await noHorizontalOverflow(page);
    await look(page, "inbox", isMobile);

    // The applicant's page: every line with its result, the CV's words, the blind line.
    await row.click();
    await expect(page.getByRole("heading", { level: 1, name: "Dilnoza Karimova" })).toBeVisible();
    const review = page.getByRole("region", { name: "What the CV shows" });
    await expect(review).toBeVisible();
    await expect(review.getByText("1C va Excel")).toBeVisible();
    await expect(review.getByText("Soliq hisobotlari")).toBeVisible();
    await expect(review.getByText("Ask in the interview", { exact: false }).first()).toBeVisible();
    await expect(review.getByText(/without the name, contacts, age or photo/)).toBeVisible();
    await review.getByRole("button", { name: "Where in the CV" }).first().click();
    await expect(review.getByText("“Excel”")).toBeVisible();
    await noHorizontalOverflow(page);
    await look(page, "applicant", isMobile);

    // The employer's own check counts; the assistant's answer stays visible.
    const tax = review.getByRole("listitem").filter({ hasText: "Soliq hisobotlari" });
    await tax.getByRole("button", { name: "Wrong?" }).click();
    await tax.getByRole("button", { name: "I checked: has it" }).click();
    await expect(tax.getByText("Checked by Malika Owner")).toBeVisible();
    await expect(tax.getByText("The assistant said: Not in the CV")).toBeVisible();
    await expect(review.getByText("Shows all 2 must-haves")).toBeVisible();

    // "Report a mistake" sends only the line.
    const excel = review.getByRole("listitem").filter({ hasText: "1C va Excel" });
    await excel.getByRole("button", { name: "Wrong?" }).click();
    await excel.getByRole("button", { name: "Report a mistake" }).click();
    await expect(excel.getByText("Thank you. The platform team will look at it.")).toBeVisible();
    await noHorizontalOverflow(page);
    await look(page, "applicant-checked", isMobile);

    // Changing the must-haves warns that open applicants will be read again; nothing is saved here.
    await page.goto(`/employer/vacancies/${postingId}/edit`);
    const second = page.getByRole("textbox", { name: "Must-haves, line 2" });
    await second.fill("Soliq hisobotlari va 1C");
    await expect(page.getByText(/check the 1 open applicant again/)).toBeVisible();
    await noHorizontalOverflow(page);
    await page.getByRole("button", { name: "Discard changes" }).click();
    await expect(page.getByText(/check the 1 open applicant again/)).toBeHidden();
  } finally {
    await deleteAccount(seeker.request);
    await seeker.close();
    await deleteAccount(page.request);
  }
});
