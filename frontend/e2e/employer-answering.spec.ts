import { expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";

/**
 * Answering everyone (HIRING_PLAN.md H4) against the real API of the employer harness
 * (`backend/src/scripts/employer-test-server.ts`) started with EMPLOYER_E2E_UNDO_SECONDS=5, so three applicants
 * arrive within seconds of approving instead of after each candidate's 1-minute undo window. No AI is installed:
 * the ready message comes from its template. The employer selects everyone, is warned that nobody opened them and
 * reviews them first in review mode (S, L and Not a fit), moves the rest on in one step, uses the board on desktop
 * (phones keep the list), writes a message and closes the vacancy, telling the person still waiting.
 */
test.skip(process.env.EMPLOYER_REAL_API !== "1", "Requires the employer API harness and playwright.employer.config.ts");

const password = "Answer-everyone-2026!";
const csrf = { "X-Requested-With": "fetch" };
const NAMES = ["Dilnoza Karimova", "Aziz Rahimov", "Sevara Tosheva"] as const;

const CONTENT = {
  title: "Buxgalter",
  description: "Oila Market do‘konlar tarmog‘iga tajribali buxgalter kerak. Birlamchi hujjatlar, 1C da hisob yuritish va oylik hisobotlar.",
  responsibilities: ["1C da hisob yuritish", "Oylik hisobotlarni tayyorlash"],
  mustHaves: ["1C va Excel"],
  niceToHaves: [],
  skills: ["1C", "Excel"],
  salaryMin: 7000000,
  salaryMax: 9000000,
  salaryCurrency: "UZS",
  salaryPeriod: "month",
  city: "Toshkent",
  workFormat: "office",
};

async function register(request: APIRequestContext, name: string) {
  const email = `e2e-answer-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  const response = await request.post("/api/v1/auth/register", {
    headers: csrf,
    data: { email, password, displayName: name, locale: "en" },
  });
  expect(response.status()).toBe(201);
}

const deleteAccount = (request: APIRequestContext) =>
  request.delete("/api/v1/auth/me", { headers: csrf, data: { confirm: "DELETE", password } });

/** An accountant who applies to the vacancy on the platform and is delivered a few seconds after approving. */
async function apply(request: APIRequestContext, name: string, telegram: string, vacancyId: string) {
  await register(request, name);
  for (const [kind, text, data] of [
    ["experience", "Buxgalter — Korzinka", { title: "Buxgalter", company: "Korzinka", start: "2020-01", current: true }],
    ["skill", "1C", { name: "1C" }],
    ["skill", "Excel", { name: "Excel" }],
    ["contact", "+998901112233", { type: "phone", value: "+998901112233" }],
    ["contact", `@${telegram}`, { type: "telegram", value: `@${telegram}` }],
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
  let matchId = "";
  await expect
    .poll(
      async () => {
        const feed = await (await request.get("/api/v1/feed?tab=explore&limit=50")).json();
        matchId = feed.items.find((i: { vacancy: { id: string } }) => i.vacancy.id === vacancyId)?.match.id ?? "";
        return matchId;
      },
      { timeout: 60_000 },
    )
    .not.toBe("");
  const started = await request.post(`/api/v1/matches/${matchId}/applications`, { headers: csrf, data: {} });
  const applicationId: string = (await started.json()).application.id;
  const status = async () => (await (await request.get(`/api/v1/applications/${applicationId}`)).json()).application?.status;
  await expect.poll(status, { timeout: 60_000 }).toBe("prepared");
  expect((await request.post(`/api/v1/applications/${applicationId}/approve`, { headers: csrf })).status()).toBe(202);
  await expect.poll(status, { timeout: 60_000, intervals: [1000] }).toBe("submitted");
  return applicationId;
}

const look = (page: Page, name: string, isMobile: boolean) =>
  page.screenshot({ path: `test-results/employer-h4/${isMobile ? "phone" : "desktop"}-${name}.png`, fullPage: true });

async function noHorizontalOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

async function seekers(browser: Browser) {
  return Promise.all(NAMES.map(() => browser.newContext()));
}

test("an employer answers three applicants without opening three pages, then closes the vacancy telling the rest", async ({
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
  const contexts = await seekers(browser);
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

    // Three candidates apply at once and arrive a few seconds after approving.
    const applications = await Promise.all(
      contexts.map((context, n) => apply(context.request, NAMES[n]!, `e2e_seeker_${n}_${Date.now().toString(36)}`, vacancyId)),
    );

    // Everyone is new and unopened: selecting all and choosing Not a fit warns, and offers to review them first.
    await page.goto(`/employer/vacancies/${postingId}`);
    for (const name of NAMES) await expect(page.getByRole("link", { name: new RegExp(name) })).toBeVisible();
    await page.getByLabel("Select all on this page").check();
    await expect(page.getByText("3 selected").first()).toBeVisible();
    await noHorizontalOverflow(page);
    await look(page, "selected", isMobile);
    await page.getByRole("button", { name: "Not a fit…" }).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog.getByText("3 people will be told: position filled. This can’t be undone.")).toBeVisible();
    await expect(dialog.getByText("3 of them haven’t been opened yet. The checklist can miss things.")).toBeVisible();
    await look(page, "bulk-dialog", isMobile);
    await dialog.getByRole("button", { name: "Review them first" }).click();

    // Review mode: one at a time; the keys work while the card has focus.
    await expect(page).toHaveURL(/\/review\?only=/);
    await expect(page.getByText("1 of 3")).toBeVisible();
    await expect(page.getByText(/S shortlist · N not a fit · L later · Enter open/)).toBeVisible();
    const card = page.getByRole("region", { name: "Applicant 1 of 3" });
    await expect(card).toBeFocused();
    await noHorizontalOverflow(page);
    await look(page, "review", isMobile);
    await page.keyboard.press("s");
    await expect(page.getByText("2 of 3")).toBeVisible();
    await expect(page.getByRole("region", { name: "Applicant 2 of 3" })).toBeFocused();
    await page.keyboard.press("l");
    await expect(page.getByText("3 of 3")).toBeVisible();
    await page.getByRole("button", { name: "Not a fit", exact: true }).click();
    const reject = page.getByRole("alertdialog");
    await reject.getByLabel("We couldn’t reach them").check();
    await reject.getByRole("button", { name: "Tell them" }).click();
    await expect(page.getByText("Everyone new has an answer, or is saved for later.")).toBeVisible();
    await look(page, "review-done", isMobile);

    // Back on the vacancy: the two still open move on together.
    await page.getByRole("link", { name: "Back to the vacancy" }).click();
    await page.getByLabel("Select all on this page").check();
    await expect(page.getByText("2 selected").first()).toBeVisible();
    await page.getByLabel("Move to…").selectOption("contacted");
    await page.getByRole("button", { name: "Move", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "2 applicants updated." })).toBeVisible();

    // The board on desktop; phones keep the list.
    if (isMobile) {
      await expect(page.getByRole("button", { name: "Board" })).toHaveCount(0);
    } else {
      await page.getByRole("button", { name: "Board" }).click();
      const contacted = page.getByRole("region", { name: /^Contacted/ });
      await expect(contacted.getByRole("listitem")).toHaveCount(2);
      await look(page, "board", isMobile);
      await contacted.getByRole("listitem").first().getByRole("combobox").selectOption("interview");
      await expect(page.getByRole("region", { name: /^Interview/ }).getByRole("listitem")).toHaveCount(1);
      await expect(contacted.getByRole("listitem")).toHaveCount(1);
      await page.getByText("Not a fit and closed").click();
      await expect(page.getByRole("button", { name: /Not a fit\s*1/ })).toBeVisible();
      await page.getByRole("button", { name: "List" }).click();
    }

    // A ready message on an applicant's page, from the template without AI; Copy asks about contact.
    await page.getByRole("link", { name: /Dilnoza Karimova/ }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Dilnoza Karimova" })).toBeVisible();
    const message = page.getByRole("region", { name: "Write a message" });
    await message.getByRole("button", { name: "When can they start" }).click();
    const box = message.getByRole("textbox", { name: "Your message" });
    await expect(box).toHaveValue(/Dilnoza Karimova/);
    await expect(message.getByText("Written from a template. Check it before sending.")).toBeVisible();
    await expect(message.getByRole("link", { name: "Open Telegram" })).toHaveAttribute("href", /^https:\/\/t\.me\/e2e_seeker_/);
    await page
      .context()
      .grantPermissions(["clipboard-read", "clipboard-write"])
      .catch(() => undefined);
    await message.getByRole("button", { name: "Copy" }).click();
    await expect(message.getByText("Did you contact them?")).toBeHidden(); // already contacted: nothing to mark
    await noHorizontalOverflow(page);
    await look(page, "message", isMobile);

    // Closing tells whoever still waits; interview and offer are listed, never changed.
    await page.goto(`/employer/vacancies/${postingId}`);
    await page.getByRole("button", { name: "Close", exact: true }).click();
    await page.getByLabel("Why").selectOption("filled");
    await expect(page.getByText(/Tell the \d+ (person|people) still waiting/)).toBeVisible();
    await expect(page.getByText("They’ll hear “not selected: position filled”.")).toBeVisible();
    await noHorizontalOverflow(page);
    await look(page, "close", isMobile);
    await page.getByRole("button", { name: "Close the vacancy" }).click();
    await expect(page.getByText(/^Closed/).first()).toBeVisible();

    // The candidates' side: everyone has an answer.
    const statuses = await Promise.all(
      contexts.map(async (context, n) => {
        const body = await (await context.request.get(`/api/v1/applications/${applications[n]}`)).json();
        return body.application?.employer?.stage as string | undefined;
      }),
    );
    expect(statuses.filter((s) => s === "rejected").length).toBeGreaterThanOrEqual(2);
    expect(statuses).not.toContain("new");
    expect(statuses).not.toContain("viewed");
  } finally {
    for (const context of contexts) {
      await deleteAccount(context.request);
      await context.close();
    }
    await deleteAccount(page.request);
  }
});
