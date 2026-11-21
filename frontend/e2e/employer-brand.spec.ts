import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";

/**
 * Sharing, brand and trust (HIRING_PLAN.md → H11) against the real API (backend/src/scripts/employer-test-server.ts,
 * EMPLOYER_SIDE=on, AI_PROVIDER=none, no Telegram, ADMIN_SECOND_STEP=false because it acts as an admin; with
 * EMPLOYER_E2E_FAKE_AI=1 the ready post uses the template). An admin verifies the company, which gives it a public address;
 * the owner adds a logo and a photo and writes the ready Telegram post for a live vacancy; a signed-out visitor opens
 * the company page, its vacancy, and the company card's link back to the page. Every account is deleted at the end.
 */
const password = "Brand-and-share-2026!";
const csrf = { "X-Requested-With": "fetch" };
const backend = fileURLToPath(new URL("../../backend", import.meta.url));
const picture = readFileSync(fileURLToPath(new URL("../public/og-image.png", import.meta.url)));
const phone = "+998 71 200 00 00";

async function register(request: APIRequestContext, name: string): Promise<string> {
  const email = `e2e-brand-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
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

test("a verified company has a public page with its logo, and its vacancies lead back to it", async ({ page, browser, isMobile }) => {
  test.setTimeout(180_000);
  const config = await (await page.request.get("/api/v1/auth/config")).json();
  test.skip(!config.employerPublic, "Start the backend with EMPLOYER_SIDE=on");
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
        data: { about: "A family supermarket chain in Tashkent.", size: "51-200", website: "https://oilamarket.uz", phone },
      })
    ).status(),
  ).toBe(200);

  // Before verification the Company page says the public page opens later, and offers no channel.
  await page.goto("/employer/company");
  await expect(page.getByTestId("public-page-panel")).toContainText("opens once the company is verified");
  await expect(page.getByTestId("channel-panel")).toContainText("Available once the company is verified.");

  const admin = await newPage(browser, isMobile);
  const visitor = await newPage(browser, isMobile);
  try {
    const adminEmail = await register(admin.page.request, "Dilnoza Admin");
    // `pnpm` is a .cmd script on Windows, so it runs through a shell; the address is generated above and checked here.
    expect(adminEmail).toMatch(/^[\w-]+@example\.com$/);
    execSync(`pnpm admin:grant ${adminEmail}`, { cwd: backend, stdio: "pipe" });
    const verified = await admin.page.request.post(`/api/v1/admin/companies/${companyId}/verification`, {
      headers: csrf,
      data: { decision: "verified" },
    });
    expect(verified.status()).toBe(200);

    // The owner adds the logo in the workspace and a photo; both show in the panel.
    await page.reload();
    const images = page.getByTestId("images-panel");
    await images.getByTestId("logo-input").setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: picture });
    await expect(images.getByRole("img", { name: `${company} logo` })).toBeVisible();
    await images.getByTestId("photo-input").setInputFiles({ name: "team.png", mimeType: "image/png", buffer: picture });
    await expect(images.getByRole("img", { name: `Photo 1 of ${company}` })).toBeVisible();
    const publicPanel = page.getByTestId("public-page-panel");
    const address = await publicPanel.getByLabel("Public page address").inputValue();
    expect(address).toMatch(/\/c\/oila-market-[a-z0-9]+$/);
    const slug = address.split("/c/")[1]!;
    await expect(publicPanel.getByRole("link", { name: "Open page" })).toHaveAttribute("href", `/c/${slug}`);
    await expect(page.getByTestId("channel-panel").getByLabel("Channel address")).toBeVisible();
    await noHorizontalOverflow(page);

    // A live vacancy, and its ready Telegram post (the template: AI is off in the harness).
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

    await page.goto(`/employer/vacancies/${postingId}/edit`);
    const share = page.getByRole("region", { name: "Share this vacancy" });
    await expect(share.getByText(/Telegram and other apps show a card/)).toBeVisible();
    await share.getByRole("button", { name: "Write the post" }).click();
    const post = share.getByRole("textbox", { name: "Telegram post" });
    await expect(post).toHaveValue(new RegExp(`/v/${vacancyId}`));
    await expect(post).toHaveValue(/Buxgalter/);
    expect(await post.inputValue()).not.toContain("+998901234567");
    await share.getByRole("radio", { name: "Full" }).click();
    await expect(post).toHaveValue(/Keep primary documents/);
    await noHorizontalOverflow(page);

    // A signed-out visitor opens the company page: logo, name, verified mark, the vacancy, the photo, no contacts.
    await visitor.page.goto(`/c/${slug}`);
    await expect(visitor.page.getByRole("heading", { level: 1, name: company })).toBeVisible();
    const logo = visitor.page.getByTestId("company-headline").getByRole("img", { name: `${company} logo` });
    await expect(logo).toBeVisible();
    expect(await logo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(512);
    await expect(visitor.page.getByText(/Verified employer since/)).toBeVisible();
    await expect(visitor.page.getByRole("img", { name: `Photo 1 of ${company}` })).toBeVisible();
    const text = await visitor.page.locator("body").innerText();
    expect(text).not.toContain(phone);
    expect(text).not.toContain("+998901234567");
    await noHorizontalOverflow(visitor.page);

    // Its vacancy opens, and the company card there shows the logo and links back to the page.
    await visitor.page
      .getByTestId("company-vacancies")
      .getByRole("link", { name: /Buxgalter/ })
      .click();
    await expect(visitor.page).toHaveURL(new RegExp(`/v/${vacancyId}$`));
    const card = visitor.page.getByRole("region", { name: "About the employer" });
    await expect(card.getByRole("img", { name: `${company} logo` })).toBeVisible();
    await card.getByRole("link", { name: "Company page" }).click();
    await expect(visitor.page).toHaveURL(new RegExp(`/c/${slug}$`));
    await expect(visitor.page.getByRole("heading", { level: 1, name: company })).toBeVisible();

    // A crawler's preview of the same link carries the company's tags (served by the API; nginx routes crawlers there).
    const preview = await visitor.page.request.get(`/api/v1/public/share/c/${slug}`);
    expect(preview.status()).toBe(200);
    expect(await preview.text()).toContain(`<meta property="og:title" content="${company}">`);

    // An unknown address says the page is not available.
    await visitor.page.goto("/c/nobody-here-at-all");
    await expect(visitor.page.getByRole("heading", { name: "This company page is not available" })).toBeVisible();
    await noHorizontalOverflow(visitor.page);
  } finally {
    await deleteAccount(visitor.page.request);
    await deleteAccount(admin.page.request);
    await visitor.context.close();
    await admin.context.close();
    await deleteAccount(page.request);
  }
});
