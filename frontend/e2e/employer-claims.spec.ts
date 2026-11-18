import { execFileSync, execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";

/**
 * Claiming vacancies we collected (EMPLOYER_ADMIN_PLAN.md → M8) against the real API harness
 * (backend/src/scripts/employer-test-server.ts: EMPLOYER_SIDE=on, no AI, its own emptied database, the matching,
 * preparation and sending consumers). A Telegram channel post names the owner's Telegram username; an admin verifies
 * the company; the owner sees the lime note on Vacancies and claims it; a candidate's next application arrives in the
 * company's Applicants. A rival verified company can neither see nor claim it. The admin then sees the claim on the
 * company and undoes it. Desktop and phone.
 */
test.skip(process.env.EMPLOYER_REAL_API !== "1", "Requires the employer API harness and playwright.employer.config.ts");

const password = "Platform-claims-2026!";
const csrf = { "X-Requested-With": "fetch" };
const backend = fileURLToPath(new URL("../../backend", import.meta.url));
// The harness database; the seed script refuses any other.
const harnessEnv = {
  ...process.env,
  NODE_ENV: "test",
  AI_PROVIDER: "none",
  DATABASE_URL: "postgres://jobassistant:jobassistant@localhost:5433/jobassistant_employer_e2e",
};

async function register(request: APIRequestContext, name: string): Promise<string> {
  const email = `e2e-claims-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  const response = await request.post("/api/v1/auth/register", {
    headers: csrf,
    data: { email, password, displayName: name, locale: "en" },
  });
  expect(response.status()).toBe(201);
  return email;
}

const deleteAccount = (request: APIRequestContext) =>
  request.delete("/api/v1/auth/me", { headers: csrf, data: { confirm: "DELETE", password } });

async function newPage(browser: Browser, isMobile: boolean) {
  const context = await browser.newContext(isMobile ? { viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true } : {});
  const page = await context.newPage();
  await page.addInitScript(() => window.localStorage.getItem("ui.locale") || window.localStorage.setItem("ui.locale", "en"));
  return { context, page };
}

/** An accountant who has finished setup and lets the assistant send after a one-minute undo window. */
async function prepareCandidate(page: Page) {
  await register(page.request, "Dilnoza Karimova");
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
}

async function company(request: APIRequestContext, name: string): Promise<string> {
  const created = await request.post("/api/v1/employer/companies", { headers: csrf, data: { name, kind: "company", city: "Toshkent" } });
  expect(created.status()).toBe(201);
  return (await created.json()).company.id;
}

async function applicationFor(page: Page, vacancyId: string) {
  const list = await (await page.request.get("/api/v1/applications?group=all")).json();
  return list.items.find((i: { vacancy: { id: string } }) => i.vacancy.id === vacancyId) as { id: string; status: string } | undefined;
}

/** One look at each new page per project (desktop and phone), kept with the test results. */
const look = (page: Page, name: string, isMobile: boolean) =>
  page.screenshot({ path: `test-results/employer-m8/${isMobile ? "phone" : "desktop"}-${name}.png`, fullPage: true });

async function noHorizontalOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

test("a verified company claims its collected vacancy, applications reach its inbox, and an admin can undo it", async ({
  page,
  browser,
  isMobile,
}) => {
  test.setTimeout(300_000);
  const settings = await (await page.request.get("/api/v1/auth/config")).json();
  test.skip(!settings.employerEnabled, "Start backend/src/scripts/employer-test-server.ts first");
  await page.addInitScript(() => window.localStorage.getItem("ui.locale") || window.localStorage.setItem("ui.locale", "en"));
  if (isMobile) await page.setViewportSize({ width: 360, height: 780 });

  const suffix = Date.now().toString(36);
  const handle = `oila_hr_${suffix}`;
  const companyName = `Oila Market ${suffix}`;
  const ownerEmail = await register(page.request, "Malika Owner");
  const companyId = await company(page.request, companyName);

  const admin = await newPage(browser, isMobile);
  const rival = await newPage(browser, isMobile);
  const candidate = await newPage(browser, isMobile);
  try {
    // An admin verifies both companies; only a verified company may claim.
    const adminEmail = await register(admin.page.request, "Dilnoza Admin");
    // `pnpm` is a .cmd script on Windows, so it runs through a shell; the address is generated above and checked here.
    expect(adminEmail).toMatch(/^[\w-]+@example\.com$/);
    execSync(`pnpm admin:grant ${adminEmail}`, { cwd: backend, stdio: "pipe", env: harnessEnv });
    await register(rival.page.request, "Rustam Rival");
    const rivalId = await company(rival.page.request, `Rival Market ${suffix}`);
    for (const id of [companyId, rivalId]) {
      const verified = await admin.page.request.post(`/api/v1/admin/companies/${id}/verification`, {
        headers: csrf,
        data: { decision: "verified" },
      });
      expect(verified.status()).toBe(200);
    }

    // The owner signed in with Telegram; a channel post with their username is collected and matched to a candidate.
    await prepareCandidate(candidate.page);
    const vacancyId = execFileSync(
      process.execPath,
      ["--import", "tsx", "src/scripts/employer-claim-seed.ts", ownerEmail, handle, "Buxgalter", companyName],
      { cwd: backend, env: harnessEnv, encoding: "utf8" },
    )
      .trim()
      .split("\n")
      .at(-1)!;
    expect(vacancyId).toMatch(/^[0-9a-f-]{36}$/);

    // The rival company is verified too, but nothing proves the post is theirs: no note, and a claim is refused.
    const rivalBase = `/api/v1/employer/companies/${rivalId}`;
    expect((await (await rival.page.request.get(`${rivalBase}/claimable`)).json()).items).toEqual([]);
    expect((await rival.page.request.post(`${rivalBase}/claims`, { headers: csrf, data: { vacancyId } })).status()).toBe(404);

    // The owner sees the lime note on Vacancies and claims it.
    await page.goto("/employer/vacancies");
    const note = page.getByRole("region", { name: "I found 1 of your vacancies in Telegram channels" });
    await expect(note).toBeVisible();
    await noHorizontalOverflow(page);
    await note.getByRole("button", { name: "Show them" }).click();
    await expect(note.getByText("Your Telegram username is in the post")).toBeVisible();
    await expect(note.getByText(new RegExp(`^${companyName} · Toshkent, office · .+ · Telegram channel · Collected `))).toBeVisible();
    // The question takes the focus from the button it replaces, and gives it back on Cancel.
    await note.getByRole("button", { name: "Claim" }).click();
    await expect(note.getByRole("group", { name: "Claim “Buxgalter”?" })).toBeFocused();
    await note.getByRole("button", { name: "Cancel" }).click();
    await expect(note.getByRole("button", { name: "Claim" })).toBeFocused();
    await note.getByRole("button", { name: "Claim" }).click();
    await expect(note.getByText("Claim “Buxgalter”?")).toBeVisible();
    await noHorizontalOverflow(page);
    await look(page, "vacancies-claim", isMobile);
    await note.getByRole("group").getByRole("button", { name: "Claim" }).click();
    await expect(note).toBeHidden();
    const row = page.getByRole("link", { name: /Buxgalter/ });
    await expect(row).toContainText("Claimed from a post we collected");
    await expect(row).toContainText("Live");
    await noHorizontalOverflow(page);
    await look(page, "vacancies-claimed", isMobile);

    // The claimed vacancy keeps its id; candidates now apply on the platform and it reaches Applicants.
    const own = await (await page.request.get(`/api/v1/employer/companies/${companyId}/postings`)).json();
    expect(own.items.map((p: { vacancyId: string; origin: string }) => [p.vacancyId, p.origin])).toEqual([[vacancyId, "claimed"]]);
    let matchId = "";
    await expect
      .poll(async () => {
        const feed = await (await candidate.page.request.get("/api/v1/feed?tab=explore&limit=50")).json();
        matchId = feed.items.find((i: { vacancy: { id: string } }) => i.vacancy.id === vacancyId)?.match.id ?? "";
        return matchId;
      })
      .not.toBe("");
    const started = await candidate.page.request.post(`/api/v1/matches/${matchId}/applications`, { headers: csrf, data: {} });
    expect(started.status()).toBe(202);
    const applicationId: string = (await started.json()).application.id;
    expect((await started.json()).application.channel).toBe("platform");
    await expect.poll(async () => (await applicationFor(candidate.page, vacancyId))?.status, { timeout: 60_000 }).toBe("prepared");
    expect((await candidate.page.request.post(`/api/v1/applications/${applicationId}/approve`, { headers: csrf })).status()).toBe(202);
    await expect
      .poll(async () => (await applicationFor(candidate.page, vacancyId))?.status, { timeout: 120_000, intervals: [3000] })
      .toBe("submitted");
    await page.goto("/employer/applicants");
    await expect(page.getByRole("link", { name: /Dilnoza Karimova/ })).toBeVisible();

    // The admin sees the claim on the company, with its proof, and undoes it with a reason.
    await admin.page.goto("/admin?tab=employers");
    await admin.page.getByPlaceholder("Name, legal name, STIR or id").fill(companyName);
    await admin.page.getByRole("button", { name: "Search" }).click();
    await admin.page.getByRole("button", { name: companyName }).click();
    const claims = admin.page.getByRole("region", { name: "Claimed vacancies" });
    await expect(claims).toContainText("Buxgalter");
    await expect(claims).toContainText("Proved by a member’s Telegram username");
    await expect(admin.page.getByText("Collected vacancy claimed")).toBeVisible();
    await expect(admin.page.getByText(/Proved by: a member’s Telegram username/)).toBeVisible();
    await noHorizontalOverflow(admin.page);
    // The detail scrolls inside its sheet, so the section itself is captured.
    await claims.screenshot({ path: `test-results/employer-m8/${isMobile ? "phone" : "desktop"}-admin-claims.png` });
    await claims.getByRole("button", { name: "Unclaim" }).click();
    const dialog = admin.page.getByRole("alertdialog");
    await expect(dialog.getByRole("button", { name: "Unclaim" })).toBeDisabled();
    await dialog.getByLabel("Reason (internal, up to 200 characters)").fill("The username belongs to an agency");
    await dialog.getByRole("button", { name: "Unclaim" }).click();
    await expect(dialog).toBeHidden();
    await expect(claims).toContainText("Unclaimed");
    await expect(claims.getByRole("button", { name: "Unclaim" })).toHaveCount(0);

    // The owner's posting is closed with the reason; the application they received stays in Applicants.
    await page.goto("/employer/vacancies");
    await expect(page.getByRole("link", { name: /Buxgalter/ })).toContainText("A moderator returned it to the vacancies we collected");
    await noHorizontalOverflow(page);
    await page.goto("/employer/applicants");
    await expect(page.getByRole("link", { name: /Dilnoza Karimova/ })).toBeVisible();
  } finally {
    for (const c of [candidate, rival, admin]) {
      await deleteAccount(c.page.request);
      await c.context.close();
    }
    await deleteAccount(page.request);
  }
});
