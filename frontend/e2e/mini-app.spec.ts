import { createHmac, randomInt, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { csrf, finishOnboarding } from "./helpers/setup";

function botToken(): string | undefined {
  if (process.env.TELEGRAM_BOT_TOKEN) return process.env.TELEGRAM_BOT_TOKEN;
  try {
    const line = readFileSync(new URL("../../backend/.env", import.meta.url), "utf8")
      .match(/^TELEGRAM_BOT_TOKEN\s*=\s*(.+)$/m)?.[1]
      ?.trim();
    return line?.replace(/^(["'])(.*)\1$/, "$2");
  } catch {
    return undefined;
  }
}

function signedInitData(token: string) {
  const fields = new URLSearchParams({
    auth_date: String(Math.floor(Date.now() / 1000)),
    query_id: randomUUID(),
    user: JSON.stringify({ id: randomInt(100_000_000, 1_000_000_000), first_name: "Aziza", username: "aziza_e2e", language_code: "uz" }),
  });
  fields.sort();
  const check = [...fields].map(([key, value]) => `${key}=${value}`).join("\n");
  const secret = createHmac("sha256", "WebAppData").update(token).digest();
  fields.set("hash", createHmac("sha256", secret).update(check).digest("hex"));
  return fields.toString();
}

declare global {
  interface Window {
    __tgBackVisible: boolean;
    __tgBack: () => void;
    __tgActivate: () => void;
    __tgCalls: { method: string; value?: string }[];
  }
}

test.beforeEach(async () => {
  test.skip(
    !botToken(),
    "Telegram Mini App sign-in needs TELEGRAM_BOT_TOKEN in the environment or backend/.env; no token is configured locally.",
  );
});
test.afterEach(async ({ page }) => {
  if ((await page.request.get("/api/v1/auth/me")).ok()) {
    expect((await page.request.delete("/api/v1/auth/me", { headers: csrf, data: { confirm: "DELETE" } })).ok()).toBeTruthy();
  }
});

test("Telegram signs in, provides native navigation, and hands downloads to the browser honestly", async ({ page }, info) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("https://telegram.org/js/telegram-web-app.js", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: `
      const calls = window.__tgCalls = [];
      const back = new Set(); const events = {};
      window.__tgBack = () => back.forEach(fn => fn());
      window.__tgActivate = () => (events.activated || new Set()).forEach(fn => fn());
      window.Telegram = { WebApp: {
        initData: new URLSearchParams(location.hash.slice(1)).get('tgWebAppData') || '', version: '8.0',
        isVersionAtLeast: v => { const [major, minor = 0] = v.split('.').map(Number); return major < 8 || (major === 8 && minor === 0); },
        ready: () => calls.push({method:'ready'}), expand: () => calls.push({method:'expand'}),
        disableVerticalSwipes: () => calls.push({method:'disableVerticalSwipes'}),
        setHeaderColor: value => calls.push({method:'header',value}), setBackgroundColor: value => calls.push({method:'background',value}),
        setBottomBarColor: value => calls.push({method:'bottom',value}),
        openLink: value => calls.push({method:'openLink',value}), openTelegramLink: value => calls.push({method:'openTelegramLink',value}),
        BackButton: {show: () => window.__tgBackVisible = true, hide: () => window.__tgBackVisible = false,
          onClick: fn => back.add(fn), offClick: fn => back.delete(fn)},
        onEvent: (name, fn) => (events[name] ||= new Set()).add(fn), offEvent: (name, fn) => events[name]?.delete(fn),
        HapticFeedback: {notificationOccurred: value => calls.push({method:'haptic',value}), selectionChanged: () => calls.push({method:'selection'})}
      }};
      document.documentElement.style.setProperty('--tg-safe-area-inset-top', '24px');
      document.documentElement.style.setProperty('--tg-content-safe-area-inset-top', '16px');
      document.documentElement.style.setProperty('--tg-safe-area-inset-bottom', '20px');
      document.documentElement.style.setProperty('--tg-content-safe-area-inset-bottom', '14px');
    `,
    }),
  );
  await page.goto(`/#tgWebAppData=${encodeURIComponent(signedInitData(botToken()!))}&tgWebAppVersion=8.0&tgWebAppPlatform=android`);
  await expect(page).toHaveURL(/\/onboarding/);
  const me = await page.request.get("/api/v1/auth/me");
  expect(me.ok()).toBeTruthy();
  expect((await me.json()).user.telegram.linked).toBe(true);
  await expect(page.locator("html")).toHaveAttribute("data-mini-app", "");
  expect(await page.evaluate(() => window.__tgCalls)).toEqual(
    expect.arrayContaining([
      { method: "ready" },
      { method: "expand" },
      { method: "disableVerticalSwipes" },
      { method: "header", value: "#f1f3ee" },
      { method: "background", value: "#f1f3ee" },
      { method: "bottom", value: "#f1f3ee" },
    ]),
  );
  for (const width of [390, 360]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  await finishOnboarding(page);
  await page.request.patch("/api/v1/auth/me", { headers: csrf, data: { locale: "en" } });
  await page.goto("/jobs");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.__tgBackVisible)).toBe(false);
  expect(await page.evaluate(() => getComputedStyle(document.querySelector(".app-top-bar")!).paddingTop)).toBe("40px");
  expect(await page.locator(".app-top-bar-content").evaluate((el) => el.getBoundingClientRect().height)).toBe(56);
  expect(
    await page
      .getByRole("navigation")
      .last()
      .evaluate((el) => getComputedStyle(el).paddingBottom),
  ).toBe("34px");
  await page.goto("/settings/account");
  await expect(page.getByRole("heading", { level: 1, name: "Account" })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => page.evaluate(() => window.__tgBackVisible)).toBe(true);
  await expect(page.getByText("Connect Telegram", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Telegram is connected", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Download", exact: true }).click();
  await expect(page.getByText("Downloads open in your browser. Log in there to download.")).toBeVisible();
  for (const width of [390, 360]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => scrollTo(0, 0));
  await page.screenshot({ path: info.outputPath("mini-app-account-390.png"), fullPage: true, animations: "disabled" });
  await page.getByRole("button", { name: "Open in browser" }).click();
  expect(await page.evaluate(() => window.__tgCalls)).toContainEqual({
    method: "openLink",
    value: "http://localhost:5173/settings/account",
  });
  const refreshed = page.waitForResponse(
    (response) => response.url().endsWith("/api/v1/connections") && response.request().method() === "GET",
  );
  await page.evaluate(() => window.__tgActivate());
  await refreshed;
  await page.evaluate(() => window.__tgBack());
  await expect(page).toHaveURL(/\/profile$/);
  await expect.poll(() => page.evaluate(() => window.__tgBackVisible)).toBe(false);
  // Hash-free reload retains Mini App mode; the cookie keeps this account signed in.
  await page.goto("/login");
  await expect(page).toHaveURL(/\/today$/);
});
