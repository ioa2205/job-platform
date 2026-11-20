import { expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";

/**
 * Reach and diagnostics (HIRING_PLAN.md → H10) against the real API harness (backend/src/scripts/employer-test-server.ts
 * started with EMPLOYER_E2E_FAKE_AI=1 so live vacancies are translated by the fake model — "RU: …" —,
 * EMPLOYER_E2E_UNDO_SECONDS so an application is sent at once, and EMPLOYER_E2E_DIAGNOSTICS=1 so the daily diagnostics
 * run as if four days had passed). A candidate applies to the company's first vacancy. The employer writes a second
 * one, sees who it reaches in the editor's preview, publishes it, sees two diagnostic cards whose action opens the
 * editor at the pay, edits the Russian version (the label goes from "Machine translation" to "Edited by you"), and
 * invites the past applicant after seeing what they will receive. The candidate opens the invitation, stops the
 * company, sees it in the account setting, and reads the vacancy in Russian with "Show original" on the job page and
 * the public page. Desktop and phone.
 */
test.skip(process.env.EMPLOYER_REAL_API !== "1", "Requires the employer API harness and playwright.employer.config.ts");

const password = "Reach-diagnostics-2026!";
const csrf = { "X-Requested-With": "fetch" };

const FIRST = {
  title: "Buxgalter",
  description: "Oila Market do‘konlar tarmog‘iga tajribali buxgalter kerak. Birlamchi hujjatlar, 1C da hisob yuritish va oylik hisobotlar.",
  responsibilities: ["1C da hisob yuritish", "Oylik hisobotlar"],
  mustHaves: ["1C va Excel"],
  skills: ["1C", "Excel"],
  salaryMin: 7000000,
  salaryMax: 9000000,
  salaryCurrency: "UZS",
  salaryPeriod: "month",
  city: "Toshkent",
  workFormat: "office",
};
// No pay and seven must-haves: "No pay shown" and "Many must-haves".
const SECOND = {
  ...FIRST,
  title: "Bosh buxgalter",
  salaryMin: null,
  salaryMax: null,
  salaryNegotiable: true,
  mustHaves: ["1C va Excel", "5 yil tajriba", "Soliq hisobotlari", "MSFO", "Rus tili", "Oliy ma’lumot", "Jamoani boshqarish"],
};

async function register(request: APIRequestContext, name: string) {
  const email = `e2e-reach-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  const response = await request.post("/api/v1/auth/register", {
    headers: csrf,
    data: { email, password, displayName: name, locale: "en" },
  });
  expect(response.status()).toBe(201);
}

const deleteAccount = (request: APIRequestContext) =>
  request.delete("/api/v1/auth/me", { headers: csrf, data: { confirm: "DELETE", password } });

/** An accountant who has finished setup. */
async function candidate(browser: Browser, isMobile: boolean, name: string) {
  const context = await browser.newContext(isMobile ? { viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true } : {});
  const page = await context.newPage();
  await page.addInitScript(() => window.localStorage.getItem("ui.locale") || window.localStorage.setItem("ui.locale", "en"));
  await register(page.request, name);
  for (const [kind, text, data] of [
    ["experience", "Buxgalter — Korzinka", { title: "Buxgalter", company: "Korzinka", start: "2020-01", current: true }],
    ["skill", "1C", { name: "1C" }],
    ["skill", "Excel", { name: "Excel" }],
    ["contact", "+998901112255", { type: "phone", value: "+998901112255" }],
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
  page.screenshot({ path: `test-results/employer-h10/${isMobile ? "phone" : "desktop"}-${name}.png`, fullPage: true });

async function noHorizontalOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

test("the employer sees reach and diagnostics, edits the second language and invites a past applicant; the candidate reads it in Russian", async ({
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
  const a = await candidate(browser, isMobile, "Dilnoza Karimova");
  try {
    const created = await page.request.post("/api/v1/employer/companies", { headers: csrf, data: { name: companyName, kind: "company" } });
    expect(created.status()).toBe(201);
    const companyId: string = (await created.json()).company.id;
    const base = `/api/v1/employer/companies/${companyId}/postings`;

    // The first vacancy, and an application to it on the platform.
    const first = await (await page.request.post(base, { headers: csrf, data: { content: FIRST } })).json();
    const firstPublished = await (await page.request.post(`${base}/${first.posting.id}/publish`, { headers: csrf })).json();
    expect(firstPublished.outcome).toBe("published");
    const firstVacancy: string = firstPublished.posting.vacancyId;
    const match = await matchFor(a.page, firstVacancy);
    const started = await a.page.request.post(`/api/v1/matches/${match}/applications`, { headers: csrf, data: {} });
    const applicationId: string = (await started.json()).application.id;
    await expect.poll(async () => (await applicationFor(a.page, firstVacancy))?.status, { timeout: 60_000 }).toBe("prepared");
    expect((await a.page.request.post(`/api/v1/applications/${applicationId}/approve`, { headers: csrf })).status()).toBe(202);
    await expect
      .poll(async () => (await applicationFor(a.page, firstVacancy))?.status, { timeout: 120_000, intervals: [3000] })
      .toBe("submitted");

    // The second vacancy: the editor's preview says who it reaches (the harness has too few profiles for numbers).
    const second = await (await page.request.post(base, { headers: csrf, data: { content: SECOND } })).json();
    const postingId: string = second.posting.id;
    await page.goto(`/employer/vacancies/${postingId}/edit`);
    const preview = page.getByRole("region", { name: "What candidates will see" });
    await expect(preview.getByTestId("reach-line")).toContainText("Reach shows once more candidates have joined.");
    await noHorizontalOverflow(page);
    await look(page, "editor-reach", isMobile);

    const published = await (await page.request.post(`${base}/${postingId}/publish`, { headers: csrf })).json();
    expect(published.outcome).toBe("published");
    const vacancyId: string = published.posting.vacancyId;

    // Live: up to two diagnostic cards, each with its action.
    await expect
      .poll(async () => ((await (await page.request.get(`${base}/${postingId}`)).json()).diagnostics?.items ?? []).length, {
        timeout: 60_000,
      })
      .toBeGreaterThan(0);
    await page.goto(`/employer/vacancies/${postingId}`);
    const cards = page.getByTestId("diagnostic");
    await expect(cards).toHaveCount(2);
    await expect(cards.nth(0)).toContainText("No pay shown");
    await expect(cards.nth(1)).toContainText("Many must-haves");
    await expect(page.getByTestId("reach-line").first()).toBeVisible();
    await noHorizontalOverflow(page);
    await look(page, "vacancy-diagnostics", isMobile);

    // Past applicants: the earlier applicant, the notification preview, and the invitation.
    const past = page.getByTestId("past-applicants");
    await expect(past.getByRole("heading", { name: "Past applicants who may fit" })).toBeVisible();
    await expect(past).toContainText("Dilnoza Karimova");
    await expect(past).toContainText("Applied for Buxgalter");
    await expect(past).toContainText(`${companyName}, where you applied before, invites you to apply: Bosh buxgalter.`);
    await expect(past.getByRole("button", { name: /^Invite/ })).toBeDisabled();
    await past.getByLabel("Select Dilnoza Karimova").check();
    await past.getByRole("button", { name: "Invite 1 person" }).click();
    await expect(past.getByRole("status")).toHaveText("Invited 1 person.");
    await expect(past).not.toContainText("Dilnoza Karimova");
    await look(page, "vacancy-invited", isMobile);

    // The pay card opens the editor at the pay section.
    await cards.nth(0).getByRole("link", { name: "Add pay" }).click();
    await expect(page).toHaveURL(new RegExp(`/employer/vacancies/${postingId}/edit#posting-pay$`));
    await expect(page.locator("#posting-pay")).toBeFocused();

    // The Russian version: machine translation, then the employer's own title.
    await expect
      .poll(async () => ((await (await page.request.get(`${base}/${postingId}/translation`)).json()).entries ?? []).length, {
        timeout: 60_000,
      })
      .toBe(1);
    await page.reload();
    await page.getByRole("tab", { name: "Русский" }).click();
    const version = page.getByRole("region", { name: "Русский" });
    await expect(version.getByText("Machine translation", { exact: true })).toBeVisible();
    await expect(version.getByLabel("Title", { exact: true })).toHaveValue("RU: Bosh buxgalter");
    await version.getByLabel("Title", { exact: true }).fill("Главный бухгалтер");
    await version.getByRole("button", { name: "Save translation" }).click();
    await expect(version.getByText("Edited by you", { exact: true })).toBeVisible();
    await noHorizontalOverflow(page);
    await look(page, "editor-translation", isMobile);

    // The candidate: the invitation with Open and "Don't invite me again", then the setting.
    await a.page.goto("/notifications");
    const invitation = a.page.getByText(`${companyName}, where you applied before, invites you to apply: Bosh buxgalter.`);
    await expect(invitation).toBeVisible();
    await expect(a.page.getByRole("link", { name: "Open", exact: true })).toBeVisible();
    await a.page.getByRole("button", { name: "Don’t invite me again (this company)" }).click();
    await expect(a.page.getByRole("status").filter({ hasText: "This company won’t invite you again." })).toBeVisible();
    await noHorizontalOverflow(a.page);
    await look(a.page, "invitation", isMobile);
    await a.page.goto("/settings/account");
    const setting = a.page.getByRole("switch", { name: "Employers I applied to may invite me to new vacancies" });
    await expect(setting).toHaveAttribute("aria-checked", "true");
    await expect(a.page.getByText(`Not inviting you: ${companyName}`)).toBeVisible();
    await a.page.getByRole("button", { name: `Allow ${companyName} again` }).click();
    await expect(a.page.getByText(`Not inviting you: ${companyName}`)).toHaveCount(0);
    await setting.click();
    await expect(setting).toHaveAttribute("aria-checked", "false");
    await noHorizontalOverflow(a.page);

    // In Russian: the employer's translation with "Show original", on the job page and the public page.
    // Signed in, the account's language is the source of truth.
    expect((await a.page.request.patch("/api/v1/auth/me", { headers: csrf, data: { locale: "ru" } })).ok()).toBeTruthy();
    await a.page.evaluate(() => window.localStorage.setItem("ui.locale", "ru"));
    await a.page.goto(`/jobs/${vacancyId}`);
    await expect(a.page.getByRole("heading", { level: 1, name: "Главный бухгалтер" })).toBeVisible();
    await expect(a.page.getByText("Перевод работодателя.")).toBeVisible();
    await expect(a.page.getByText(/^RU: Oila Market do‘konlar/)).toBeVisible();
    await a.page.getByRole("button", { name: "Показать оригинал" }).click();
    await expect(a.page.getByRole("heading", { level: 1, name: "Bosh buxgalter" })).toBeVisible();
    await noHorizontalOverflow(a.page);
    await look(a.page, "job-russian", isMobile);
    await a.page.goto(`/v/${vacancyId}`);
    await expect(a.page.getByRole("heading", { level: 1, name: "Главный бухгалтер" })).toBeVisible();
    await a.page.getByRole("button", { name: "Показать оригинал" }).click();
    await expect(a.page.getByRole("heading", { level: 1, name: "Bosh buxgalter" })).toBeVisible();
    await expect(a.page.getByRole("button", { name: "Показать перевод" })).toBeVisible();
    await noHorizontalOverflow(a.page);
    await look(a.page, "public-russian", isMobile);
  } finally {
    await deleteAccount(a.page.request);
    await a.context.close();
    await deleteAccount(page.request);
  }
});
