import { execSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";

/**
 * Trust and reach (EMPLOYER_ADMIN_PLAN.md → M7) against the real API, started with EMPLOYER_SIDE=on and
 * AI_PROVIDER=none (TELEGRAM_JOBS_CHANNEL empty, so nothing is posted anywhere). An admin verifies the company, the
 * employer shares a live vacancy, a signed-out visitor reads it from the link and reaches it in Jobs after logging in.
 * Every account is deleted at the end.
 */
const password = "Trust-and-reach-2026!";
const csrf = { "X-Requested-With": "fetch" };
const backend = fileURLToPath(new URL("../../backend", import.meta.url));
const phone = "+998 71 200 00 00";

async function register(request: APIRequestContext, name: string): Promise<string> {
  const email = `e2e-trust-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  const response = await request.post("/api/v1/auth/register", {
    headers: csrf,
    data: { email, password, displayName: name, locale: "en" },
  });
  expect(response.status()).toBe(201);
  return email;
}

const deleteAccount = (request: APIRequestContext) =>
  request.delete("/api/v1/auth/me", { headers: csrf, data: { confirm: "DELETE", password } });

async function noHorizontalOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

async function newPage(browser: Browser, isMobile: boolean) {
  const context = await browser.newContext(isMobile ? { viewport: { width: 360, height: 780 }, isMobile: true } : {});
  const page = await context.newPage();
  await page.addInitScript(() => window.localStorage.getItem("ui.locale") || window.localStorage.setItem("ui.locale", "en"));
  return { context, page };
}

test("a shared link shows a verified vacancy signed out and leads to it after logging in", async ({ page, browser, isMobile }) => {
  test.setTimeout(180_000);
  const config = await (await page.request.get("/api/v1/auth/config")).json();
  test.skip(!config.employerEnabled, "Start the backend with EMPLOYER_SIDE=on");
  await page.addInitScript(() => window.localStorage.getItem("ui.locale") || window.localStorage.setItem("ui.locale", "en"));
  if (isMobile) await page.setViewportSize({ width: 360, height: 780 });

  const company = `Oila Market ${Date.now().toString(36)}`;
  await register(page.request, "Malika Owner");
  const created = await page.request.post("/api/v1/employer/companies", {
    headers: csrf,
    data: { name: company, kind: "company", city: "Toshkent" },
  });
  expect(created.status()).toBe(201);
  const companyId: string = (await created.json()).company.id;
  const base = `/api/v1/employer/companies/${companyId}`;
  expect(
    (
      await page.request.patch(base, {
        headers: csrf,
        data: {
          about: "A family supermarket chain in Tashkent.",
          size: "51-200",
          website: "https://oilamarket.uz",
          telegram: "@oilamarket",
          phone,
        },
      })
    ).status(),
  ).toBe(200);

  const admin = await newPage(browser, isMobile);
  const visitor = await newPage(browser, isMobile);
  try {
    // An admin verifies the company; the verified mark depends on this decision only.
    const adminEmail = await register(admin.page.request, "Dilnoza Admin");
    // `pnpm` is a .cmd script on Windows, so it runs through a shell; the address is generated above and checked here.
    expect(adminEmail).toMatch(/^[\w-]+@example\.com$/);
    execSync(`pnpm admin:grant ${adminEmail}`, { cwd: backend, stdio: "pipe" });
    const verified = await admin.page.request.post(`/api/v1/admin/companies/${companyId}/verification`, {
      headers: csrf,
      data: { decision: "verified" },
    });
    expect(verified.status()).toBe(200);

    // A verified company's posting goes live at once.
    const draft = await page.request.post(`${base}/postings`, {
      headers: csrf,
      data: {
        content: {
          title: "Buxgalter",
          description:
            "We keep the books of a family supermarket chain: primary documents, VAT reports and payroll in 1C. Friendly team, official employment.",
          responsibilities: ["Keep primary documents"],
          requirements: ["2 years of experience"],
          salaryMin: 7_000_000,
          salaryMax: 9_000_000,
          salaryCurrency: "UZS",
          salaryPeriod: "month",
          city: "Toshkent",
          workFormat: "office",
          extraContacts: [{ type: "phone", value: "+998901234567" }],
        },
      },
    });
    expect(draft.status()).toBe(201);
    const postingId: string = (await draft.json()).posting.id;
    const published = await page.request.post(`${base}/postings/${postingId}/publish`, { headers: csrf });
    expect(published.status()).toBe(200);
    const vacancyId: string = (await published.json()).posting.vacancyId;
    expect(vacancyId).toBeTruthy();

    // The employer finds the public link next to the live posting.
    await page.goto(`/employer/vacancies/${postingId}/edit`);
    const share = page.getByRole("region", { name: "Share this vacancy" });
    await expect(share.getByLabel("Public link")).toHaveValue(new RegExp(`/v/${vacancyId}$`));
    await expect(share.getByRole("link", { name: "Share in Telegram" })).toHaveAttribute("href", /^https:\/\/t\.me\/share\/url\?/);
    await noHorizontalOverflow(page);

    // A signed-out visitor opens the link: the vacancy, the company and its mark, and no contacts.
    await visitor.page.goto(`/v/${vacancyId}`);
    await expect(visitor.page.getByRole("heading", { level: 1, name: "Buxgalter" })).toBeVisible();
    await expect(visitor.page.getByText(company).first()).toBeVisible();
    await expect(visitor.page.getByText("Verified employer").first()).toBeVisible();
    await expect(visitor.page.getByRole("heading", { name: "About the employer" })).toBeVisible();
    await expect(visitor.page.getByRole("link", { name: /Apply with/ })).toBeVisible();
    const text = await visitor.page.locator("body").innerText();
    expect(text).not.toContain(phone);
    expect(text).not.toContain("+998901234567");
    await noHorizontalOverflow(visitor.page);

    // They already have an account: log in and land on the vacancy in Jobs, with the same company card.
    const email = await register(visitor.page.request, "Aziz Candidate");
    await visitor.page.request.post("/api/v1/auth/logout", { headers: csrf });
    await visitor.context.clearCookies();
    await visitor.page.reload();
    await visitor.page.getByRole("link", { name: "I already have an account" }).click();
    await expect(visitor.page).toHaveURL(new RegExp(`/login\\?next=%2Fjobs%2F${vacancyId}$`));
    await visitor.page.getByRole("link", { name: "Can’t get in?" }).click();
    await visitor.page.getByRole("link", { name: /I signed up with email/ }).click();
    await visitor.page.getByLabel("Email").fill(email);
    await visitor.page.getByLabel("Password").fill(password);
    await visitor.page.getByRole("button", { name: "Log in" }).click();
    await expect(visitor.page).toHaveURL(new RegExp(`/jobs/${vacancyId}$`));
    await expect(visitor.page.getByRole("heading", { level: 1, name: /Buxgalter/ })).toBeVisible();
    await expect(visitor.page.getByRole("heading", { name: "About the employer" })).toBeVisible();
    await noHorizontalOverflow(visitor.page);

    // Once closed, the link says so; an unknown link says it is not available.
    expect((await page.request.post(`${base}/postings/${postingId}/close`, { headers: csrf, data: { reason: "filled" } })).status()).toBe(
      200,
    );
    const anonymous = await newPage(browser, isMobile);
    try {
      await anonymous.page.goto(`/v/${vacancyId}`);
      await expect(anonymous.page.getByRole("heading", { name: "This vacancy is closed" })).toBeVisible();
      await noHorizontalOverflow(anonymous.page);
      await anonymous.page.goto(`/v/${randomUUID()}`);
      await expect(anonymous.page.getByRole("heading", { name: "This vacancy is not available" })).toBeVisible();
      await expect(anonymous.page.getByRole("link", { name: "See other vacancies" })).toBeVisible();
      await noHorizontalOverflow(anonymous.page);
    } finally {
      await anonymous.context.close();
    }
  } finally {
    await deleteAccount(visitor.page.request);
    await deleteAccount(admin.page.request);
    await visitor.context.close();
    await admin.context.close();
    await deleteAccount(page.request);
  }
});
