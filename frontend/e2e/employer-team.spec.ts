import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { docx, DOCX_TYPE } from "./helpers/docx";

/**
 * Working as a team (HIRING_PLAN.md H12) against the real API of the employer harness
 * (`backend/src/scripts/employer-test-server.ts`) started with EMPLOYER_E2E_FAKE_AI=1, so added CVs are read by the
 * in-process fake model. No real provider is called and nothing leaves the machine. The owner invites an interviewer,
 * adds two applicants, gives one to the interviewer and mentions them in a note. The interviewer's workspace has only
 * Applicants and Interviews, lists only their applicant, shows the CV without contacts and no decisions, lets them
 * reply in the notes, and the other applicant is not found. Desktop and phone.
 */
test.skip(process.env.EMPLOYER_REAL_API !== "1", "Requires the employer API harness and playwright.employer.config.ts");

const password = "Team-interviewer-2026!";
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
  const email = `e2e-team-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  const response = await request.post("/api/v1/auth/register", {
    headers: csrf,
    data: { email, password, displayName: name, locale: "en" },
  });
  expect(response.status()).toBe(201);
}

const look = (page: Page, name: string, isMobile: boolean) =>
  page.screenshot({ path: `test-results/employer-h12/${isMobile ? "phone" : "desktop"}-${name}.png`, fullPage: true });

async function noHorizontalOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

test("an interviewer sees only the applicant given to them, without contacts, and answers a mention", async ({
  page,
  browser,
  isMobile,
}) => {
  test.setTimeout(240_000);
  const settings = await (await page.request.get("/api/v1/auth/config")).json();
  test.skip(!settings.employerEnabled, "Start backend/src/scripts/employer-test-server.ts first");
  const english = () => window.localStorage.getItem("ui.locale") || window.localStorage.setItem("ui.locale", "en");
  await page.addInitScript(english);
  if (isMobile) await page.setViewportSize({ width: 360, height: 780 });

  // The owner: a company, a live vacancy and two added applicants (read by the fake model).
  await register(page.request, "Malika Owner");
  const created = await page.request.post("/api/v1/employer/companies", {
    headers: csrf,
    data: { name: `Oila Market ${Date.now().toString(36)}`, kind: "company" },
  });
  const companyId: string = (await created.json()).company.id;
  const base = `/api/v1/employer/companies/${companyId}`;
  const draft = await page.request.post(`${base}/postings`, { headers: csrf, data: { content: CONTENT } });
  const postingId: string = (await draft.json()).posting.id;
  expect((await (await page.request.post(`${base}/postings/${postingId}/publish`, { headers: csrf })).json()).outcome).toBe("published");
  const added = await page.request.post(`${base}/postings/${postingId}/applicants`, {
    headers: csrf,
    multipart: {
      confirm: "true",
      files: {
        name: "aziz.docx",
        mimeType: DOCX_TYPE,
        buffer: docx(["Aziz Karimov", "Buxgalter", "1C va Excel bilan 5 yil ishlaganman.", "Telefon: +998 90 123 45 67"]),
      },
    },
  });
  expect(added.status(), await added.text()).toBeLessThan(300);
  const second = await page.request.post(`${base}/postings/${postingId}/applicants`, {
    headers: csrf,
    multipart: {
      confirm: "true",
      files: {
        name: "zarina.docx",
        mimeType: DOCX_TYPE,
        buffer: docx(["Zarina Rustamova", "Hisobchi", "Soliq hisobotlari.", "+998901112233"]),
      },
    },
  });
  expect(second.status()).toBeLessThan(300);
  type Row = { id: string; fullName: string | null; added: { read: string | null } | null };
  let rows: Row[] = [];
  await expect
    .poll(
      async () => {
        rows = (await (await page.request.get(`${base}/postings/${postingId}/submissions`)).json()).items;
        return rows.filter((r) => r.added?.read === "read").length;
      },
      { timeout: 60_000 },
    )
    .toBe(2);
  const aziz = rows.find((r) => r.fullName === "Aziz Karimov")!;
  const zarina = rows.find((r) => r.fullName === "Zarina Rustamova")!;

  // The interviewer joins with an Interviewer link.
  const context = await browser.newContext(isMobile ? { viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true } : {});
  const other = await context.newPage();
  await other.addInitScript(english);
  try {
    await page.goto("/employer/company");
    await page.getByRole("radio", { name: "Interviewer" }).check({ force: true });
    await expect(page.getByText("Only the applicants given to them").first()).toBeVisible();
    await page.getByRole("button", { name: "Create a link" }).click();
    await expect(page.getByText("An invite link for: Interviewer")).toBeVisible();
    const link = await page.getByLabel("Invite link").inputValue();
    await register(other.request, "Bekzod Interviewer");
    const code = new URL(link).searchParams.get("code")!;
    expect((await other.request.post("/api/v1/employer/invites/accept", { headers: csrf, data: { code } })).status()).toBe(200);

    // The owner gives Aziz to Bekzod and mentions him in a note.
    await page.goto(`/employer/applicants/${aziz.id}`);
    await page.getByLabel("Who looks after this applicant").selectOption({ label: "Bekzod Interviewer · Interviewer" });
    await expect(page.getByText("Bekzod Interviewer now looks after this applicant.")).toBeAttached();
    const note = page.getByRole("combobox", { name: "New note" });
    await note.click();
    await note.pressSequentially("Please check 1C @Bek");
    await expect(
      page.getByRole("listbox", { name: "Colleagues to mention" }).getByRole("option", { name: /Bekzod Interviewer/ }),
    ).toBeVisible();
    await note.press("Enter");
    await note.pressSequentially("in the interview.");
    await page.getByRole("button", { name: "Add note" }).click();
    await expect(page.getByText("Please check 1C @Bekzod Interviewer in the interview.")).toBeVisible();
    await expect(page.getByText("Mentioned: Bekzod Interviewer")).toBeVisible();
    await noHorizontalOverflow(page);
    await look(page, "owner-applicant", isMobile);

    // The interviewer: Applicants and Interviews only, their applicant only, no contacts and no decisions.
    await other.goto("/employer");
    await expect(other).toHaveURL(/\/employer\/applicants/);
    const nav = other.getByRole("navigation", { name: "Hiring" }).last();
    await expect(nav.getByRole("link")).toHaveCount(2);
    await expect(nav.getByRole("link", { name: "Applicants" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Interviews" })).toBeVisible();
    await expect(other.getByText("These are the applicants given to you")).toBeVisible();
    await expect(other.getByRole("link", { name: /Aziz Karimov/ })).toBeVisible();
    await expect(other.getByRole("link", { name: /Zarina Rustamova/ })).toHaveCount(0);
    await expect(other.getByRole("button", { name: "Add applicants" })).toHaveCount(0);
    await noHorizontalOverflow(other);
    await look(other, "interviewer-list", isMobile);

    await other.getByRole("link", { name: /Aziz Karimov/ }).click();
    await expect(other.getByRole("heading", { level: 1, name: "Aziz Karimov" })).toBeVisible();
    await expect(other.getByText("Please check 1C @Bekzod Interviewer in the interview.")).toBeVisible();
    await expect(other.getByText(/123 45 67|\+998/)).toHaveCount(0);
    await expect(other.getByRole("heading", { name: "Contact them" })).toHaveCount(0);
    await expect(other.getByRole("button", { name: /Shortlist/ })).toHaveCount(0);
    await expect(other.getByRole("link", { name: /Download/ })).toHaveCount(0);
    await other.getByRole("combobox", { name: "New note" }).fill("Done, strong on 1C.");
    await other.getByRole("button", { name: "Add note" }).click();
    await expect(other.getByText("Done, strong on 1C.")).toBeVisible();
    await noHorizontalOverflow(other);
    await look(other, "interviewer-applicant", isMobile);

    // Someone else's applicant is not found, in the page and in the API.
    expect((await other.request.get(`${base}/submissions/${zarina.id}`)).status()).toBe(404);
    expect((await other.request.get(`${base}/overview`)).status()).toBe(403);
    await other.goto(`/employer/applicants/${zarina.id}`);
    await expect(other.getByRole("heading", { level: 1, name: "Zarina Rustamova" })).toHaveCount(0);
    await expect(other.getByRole("alert")).toBeVisible();

    // The owner reads the reply and the vacancy's team and activity.
    await page.goto(`/employer/vacancies/${postingId}`);
    await expect(page.getByRole("heading", { name: "Owner and team" })).toBeVisible();
    await expect(page.getByText("Malika Owner").first()).toBeVisible();
    await expect(page.getByText(/added a note about Aziz Karimov/).first()).toBeVisible();
    await noHorizontalOverflow(page);
    await look(page, "owner-vacancy", isMobile);
  } finally {
    await context.close();
  }
});
