import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { docx, DOCX_TYPE } from "./helpers/docx";

/**
 * One inbox: applicants the employer adds (HIRING_PLAN.md H6) against the real API of the employer harness
 * (`backend/src/scripts/employer-test-server.ts`) started with EMPLOYER_E2E_FAKE_AI=1: the fake model structures each
 * added CV (first line the name, second the headline) and reads it against the must-haves. No real provider is called
 * and nothing leaves the machine. The owner adds two CVs that share a phone number from the vacancy page; both are read
 * and checked; the page offers the original file, says we don't message them, shows "Seen before" and no invitation;
 * deleting one removes its file. Desktop and phone.
 */
test.skip(process.env.EMPLOYER_REAL_API !== "1", "Requires the employer API harness and playwright.employer.config.ts");

const password = "Added-applicants-2026!";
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
  const email = `e2e-added-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  const response = await request.post("/api/v1/auth/register", {
    headers: csrf,
    data: { email, password, displayName: name, locale: "en" },
  });
  expect(response.status()).toBe(201);
}

const deleteAccount = (request: APIRequestContext) =>
  request.delete("/api/v1/auth/me", { headers: csrf, data: { confirm: "DELETE", password } });

const look = (page: Page, name: string, isMobile: boolean) =>
  page.screenshot({ path: `test-results/employer-h6/${isMobile ? "phone" : "desktop"}-${name}.png`, fullPage: true });

async function noHorizontalOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

test("an employer adds CVs from elsewhere, sees them read and checked, and deletes one with its file", async ({ page, isMobile }) => {
  test.setTimeout(240_000);
  const config = await (await page.request.get("/api/v1/auth/config")).json();
  test.skip(!config.employerEnabled, "Start backend/src/scripts/employer-test-server.ts first");
  await page.addInitScript(() => window.localStorage.getItem("ui.locale") || window.localStorage.setItem("ui.locale", "en"));
  if (isMobile) await page.setViewportSize({ width: 360, height: 780 });

  await register(page.request, "Malika Owner");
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

    // Without the confirmation the API refuses, whatever the client does.
    const unconfirmed = await page.request.post(`/api/v1/employer/companies/${companyId}/postings/${postingId}/applicants`, {
      headers: csrf,
      multipart: { files: { name: "x.docx", mimeType: DOCX_TYPE, buffer: docx(["Aziz Karimov"]) } },
    });
    expect(unconfirmed.status()).toBe(400);
    expect((await unconfirmed.json()).error.code).toBe("confirm_required");

    // The vacancy page: "Add applicants", two files, the confirmation, one progress line each.
    await page.goto(`/employer/vacancies/${postingId}`);
    await page.getByRole("button", { name: "Add applicants" }).click();
    const dialog = page.getByRole("dialog", { name: "Add applicants" });
    await expect(dialog).toBeVisible();
    await dialog.getByLabel("Choose files").setInputFiles([
      {
        name: "aziz.docx",
        mimeType: DOCX_TYPE,
        buffer: docx(["Aziz Karimov", "Buxgalter", "1C va Excel bilan 5 yil ishlaganman.", "Telefon: +998 90 123 45 67"]),
      },
      {
        name: "aziz-2024.docx",
        mimeType: DOCX_TYPE,
        buffer: docx(["Aziz K.", "Hisobchi", "Soliq hisobotlari.", "+998901234567"]),
      },
    ]);
    await expect(dialog.getByRole("listitem")).toHaveCount(2);
    const add = dialog.getByRole("button", { name: "Add 2 applicants" });
    await expect(add).toBeDisabled();
    await dialog.getByLabel("These people sent me their CVs for this vacancy.").check();
    await noHorizontalOverflow(page);
    await look(page, "add-dialog", isMobile);
    await add.click();
    await expect(dialog.getByRole("status")).toHaveText(/2 applicants added/);
    await expect(dialog.getByText("Added", { exact: true })).toHaveCount(2);
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(dialog).toBeHidden();

    // Both are read and checked in the background (the fake answers at once).
    const list = `/api/v1/employer/companies/${companyId}/postings/${postingId}/submissions`;
    await expect
      .poll(
        async () => {
          const items: Array<{ added: { read: string | null } | null; review: { status: string } | null }> = (
            await (await page.request.get(list)).json()
          ).items;
          return items.filter((i) => i.added?.read === "read" && i.review?.status === "ready").length;
        },
        { timeout: 60_000 },
      )
      .toBe(2);

    // Rows say who added them and how.
    await page.reload();
    const row = page.getByRole("link", { name: /Aziz Karimov/ });
    await expect(row).toBeVisible();
    await expect(row.getByText("Added by Malika Owner · upload")).toBeVisible();
    await noHorizontalOverflow(page);
    await look(page, "inbox", isMobile);

    // The applicant's page: the original file, the CV as read with the review, "Seen before", no invitation.
    await row.click();
    await expect(page.getByRole("heading", { level: 1, name: "Aziz Karimov" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Download the original" })).toBeVisible();
    await expect(page.getByRole("region", { name: "What the CV shows" })).toBeVisible();
    const seen = page.getByRole("region", { name: "Seen before" });
    await expect(seen).toBeVisible();
    await expect(seen.getByText(/Buxgalter · /)).toBeVisible();
    await expect(page.getByText("We don’t message people you add. Tell them yourself:")).toBeVisible();
    await expect(page.getByRole("button", { name: "Invite to interview" })).toHaveCount(0);
    await noHorizontalOverflow(page);
    await look(page, "applicant", isMobile);

    // The original is an attachment that is never cached.
    const submissionId = new URL(page.url()).pathname.split("/").pop()!;
    const original = await page.request.get(`/api/v1/employer/companies/${companyId}/submissions/${submissionId}/original`);
    expect(original.status()).toBe(200);
    expect(original.headers()["cache-control"]).toContain("no-store");
    expect(original.headers()["content-disposition"]).toMatch(/^attachment/);

    // Deleting removes the row and its file, and goes back to the vacancy.
    await page.getByRole("button", { name: "Delete this applicant" }).click();
    const confirm = page.getByRole("alertdialog", { name: "Delete Aziz Karimov?" });
    await expect(confirm).toBeVisible();
    await confirm.getByRole("button", { name: "Delete" }).click();
    await expect(page).toHaveURL(new RegExp(`/employer/vacancies/${postingId}`));
    await expect(page.getByRole("link", { name: /Aziz Karimov/ })).toHaveCount(0);
    await expect(page.getByRole("link", { name: /Aziz K\./ })).toBeVisible();
    const gone = await page.request.get(`/api/v1/employer/companies/${companyId}/submissions/${submissionId}/original`);
    expect(gone.status()).toBe(404);
  } finally {
    await deleteAccount(page.request);
  }
});
