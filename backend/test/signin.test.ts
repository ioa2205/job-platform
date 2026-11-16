import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type * as HttpModule from "../src/lib/http.js";

// Telegram and Google are configured for this file only. No message reaches Telegram: the delivery channel
// is removed below and the bot is not started.
vi.hoisted(() => {
  process.env.TELEGRAM_BOT_TOKEN = "123456:test-token";
  process.env.TELEGRAM_BOT_USERNAME = "ish_test_bot";
  process.env.GOOGLE_CLIENT_ID = "g-client";
  process.env.GOOGLE_CLIENT_SECRET = "g-secret";
});

const google = vi.hoisted(() => ({
  identity: { sub: "google-1", email: "aziza@gmail.com", email_verified: true, name: "Aziza Karimova" } as Record<string, unknown>,
}));
vi.mock("../src/lib/http.js", async (importOriginal) => {
  const real = await importOriginal<typeof HttpModule>();
  return {
    ...real,
    fetchTrusted: vi.fn(async (url: string, opts: { body?: string } = {}) => {
      if (url !== "https://oauth2.googleapis.com/token") throw new Error(`Unexpected request to ${url}`);
      const p = new URLSearchParams(opts.body ?? "");
      if (p.get("redirect_uri") !== "http://localhost:4000/api/v1/auth/google/callback") throw new Error("wrong redirect");
      const idToken = [
        "h",
        Buffer.from(JSON.stringify({ aud: "g-client", iss: "https://accounts.google.com", ...google.identity })).toString("base64url"),
        "s",
      ].join(".");
      const body = { access_token: "a", expires_in: 3600, scope: "openid email profile", id_token: idToken };
      return { status: 200, body: Buffer.from(JSON.stringify(body)), contentType: "application/json" };
    }),
  };
});

const { eq } = await import("drizzle-orm");
const { db, sqlClient } = await import("../src/db/client.js");
const { phoneCodes, users } = await import("../src/db/schema.js");
const { stopQueue } = await import("../src/jobs/queue.js");
const { setSmsProvider } = await import("../src/lib/sms.js");
const { userForTelegram } = await import("../src/modules/auth/service.js");
const { answerLoginRequest, findLoginRequest } = await import("../src/modules/auth/telegram-confirm.js");
const { removeDeliveryChannel } = await import("../src/modules/notifications/service.js");
const { Client, newApp, ORIGIN, resetDb } = await import("./helpers.js");
const { PASSWORD } = await import("./fixtures.js");
type App = Awaited<ReturnType<typeof newApp>>;

let app: App;
const sms: Array<{ phone: string; text: string }> = [];
beforeAll(async () => {
  app = await newApp();
  removeDeliveryChannel("telegram");
  setSmsProvider({ name: "fake", send: async (phone, text) => void sms.push({ phone, text }) });
});
afterAll(async () => {
  setSmsProvider(undefined);
  await app.close();
  await stopQueue();
  await sqlClient.end();
});
beforeEach(async () => {
  await resetDb();
  await db.delete(phoneCodes);
  sms.length = 0;
});

const lastCode = () => /(\d{6})/.exec(sms.at(-1)!.text)![1]!;
/** Lets the next code be requested (one per minute per number). */
const ageCodes = () => db.update(phoneCodes).set({ createdAt: new Date(Date.now() - 2 * 60_000) });

describe("phone number sign-in", () => {
  it("signs up with an SMS code, then signs in again", async () => {
    const c = new Client(app);
    const start = await c.req("POST", "/api/v1/auth/phone/start", { phone: "90 123 45 67" });
    expect(start.status).toBe(202);
    expect(start.body).toEqual({ resendAfterSeconds: 60, expiresInSeconds: 300 });
    expect(sms[0]!.phone).toBe("+998901234567");
    expect(sms[0]!.text).toMatch(/^ISH: kirish kodi \d{6}\./);

    const again = await c.req("POST", "/api/v1/auth/phone/start", { phone: "+998901234567" });
    expect(again.status).toBe(429);
    expect(again.body.error.code).toBe("too_soon");

    const wrong = await c.req("POST", "/api/v1/auth/phone/verify", {
      phone: "+998901234567",
      code: "000000" === lastCode() ? "111111" : "000000",
    });
    expect(wrong.body.error.code).toBe("invalid_code");
    const ok = await c.req("POST", "/api/v1/auth/phone/verify", {
      phone: "+998901234567",
      code: lastCode(),
      displayName: "Aziza",
      locale: "ru",
    });
    expect(ok.status).toBe(200);
    expect(ok.body.created).toBe(true);
    expect(ok.body.user).toMatchObject({ phone: "+998901234567", displayName: "Aziza", locale: "ru" });
    expect(ok.body.session).toBeUndefined(); // browsers get a cookie, not a token
    expect((await c.req("GET", "/api/v1/auth/me")).status).toBe(200);
    // A used code cannot be used again.
    expect((await c.req("POST", "/api/v1/auth/phone/verify", { phone: "+998901234567", code: lastCode() })).status).toBe(400);

    await ageCodes();
    const other = new Client(app);
    await other.req("POST", "/api/v1/auth/phone/start", { phone: "+998 90 123-45-67" });
    const second = await other.req("POST", "/api/v1/auth/phone/verify", { phone: "901234567", code: lastCode() });
    expect(second.body).toMatchObject({ created: false, user: { id: ok.body.user.id } });
  });

  it("locks a code after five wrong attempts and rejects non-Uzbek numbers", async () => {
    const c = new Client(app);
    expect((await c.req("POST", "/api/v1/auth/phone/start", { phone: "+7 912 345 67 89" })).body.error.code).toBe("invalid_phone");
    await c.req("POST", "/api/v1/auth/phone/start", { phone: "+998935551122" });
    const bad = lastCode() === "999999" ? "999998" : "999999";
    for (let i = 0; i < 5; i++) await c.req("POST", "/api/v1/auth/phone/verify", { phone: "+998935551122", code: bad });
    const locked = await c.req("POST", "/api/v1/auth/phone/verify", { phone: "+998935551122", code: lastCode() });
    expect(locked.body.error.code).toBe("too_many_attempts");
  });

  it("adds a number to an account and keeps at least one way in", async () => {
    const a = new Client(app);
    await a.req("POST", "/api/v1/auth/register", { email: "a@example.com", password: PASSWORD });
    await a.req("POST", "/api/v1/auth/me/phone/start", { phone: "+998971112233" });
    const added = await a.req("POST", "/api/v1/auth/me/phone/verify", { phone: "+998971112233", code: lastCode() });
    expect(added.body.user.phone).toBe("+998971112233");

    const b = new Client(app);
    await b.req("POST", "/api/v1/auth/register", { email: "b@example.com", password: PASSWORD });
    expect((await b.req("POST", "/api/v1/auth/me/phone/start", { phone: "+998971112233" })).body.error.code).toBe("phone_in_use");

    // Phone-only account: the number is its only way in.
    await ageCodes();
    const p = new Client(app);
    await p.req("POST", "/api/v1/auth/phone/start", { phone: "+998998887766" });
    await p.req("POST", "/api/v1/auth/phone/verify", { phone: "+998998887766", code: lastCode() });
    expect((await p.req("DELETE", "/api/v1/auth/me/phone")).body.error.code).toBe("last_method");
    expect((await a.req("DELETE", "/api/v1/auth/me/phone")).status).toBe(204);
  });

  it("gives native apps a bearer token, never browsers", async () => {
    await new Client(app).req("POST", "/api/v1/auth/phone/start", { phone: "+998901112233" });
    const native = await app.inject({
      method: "POST",
      url: "/api/v1/auth/phone/verify",
      headers: { "x-client": "native", "x-requested-with": "fetch", "content-type": "application/json" },
      payload: JSON.stringify({ phone: "+998901112233", code: lastCode() }),
    });
    const { session } = native.json();
    expect(session.token).toMatch(/^[\w-]{40,}$/);
    expect(native.headers["set-cookie"]).toBeUndefined();
    const me = await app.inject({ method: "GET", url: "/api/v1/auth/me", headers: { authorization: `Bearer ${session.token}` } });
    expect(me.statusCode).toBe(200);
    const fromPage = await app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { authorization: `Bearer ${session.token}`, origin: ORIGIN },
    });
    expect(fromPage.statusCode).toBe(401);
  });
});

describe("confirm in Telegram", () => {
  const chrome = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36";

  it("signs the waiting browser in after the candidate confirms in the bot", async () => {
    const c = new Client(app);
    const start = await c.req("POST", "/api/v1/auth/telegram/start", undefined, { "user-agent": chrome });
    expect(start.status).toBe(200);
    const code = new URL(start.body.url).searchParams.get("start")!.replace(/^login_/, "");
    expect(start.body.url).toMatch(/^https:\/\/t\.me\/ish_test_bot\?start=login_/);
    const poll = () => c.req("POST", "/api/v1/auth/telegram/poll", { requestId: start.body.requestId, pollToken: start.body.pollToken });
    expect((await poll()).status).toBe(202);

    // The bot: /start login_<code>, then Confirm.
    const request = await findLoginRequest(code);
    expect(request).toEqual({ id: start.body.requestId, device: "Chrome on Windows" });
    const tgUser = await userForTelegram({ id: 777001, first_name: "Aziza" });
    expect(await answerLoginRequest(request!.id, tgUser, true)).toBe(true);

    const done = await poll();
    expect(done.status).toBe(200);
    expect(done.body.user).toMatchObject({ id: tgUser.id, telegram: { linked: true } });
    expect((await c.req("GET", "/api/v1/auth/me")).body.user.id).toBe(tgUser.id);
    // Collected once; the link cannot be reused.
    expect((await poll()).status).toBe(410);
    expect(await findLoginRequest(code)).toBeNull();
  });

  it("only the page that started it can collect it, and a decline is final", async () => {
    const c = new Client(app);
    const start = (await c.req("POST", "/api/v1/auth/telegram/start")).body;
    const tgUser = await userForTelegram({ id: 777002, first_name: "Bobur" });
    await answerLoginRequest(start.requestId, tgUser, false);
    expect((await c.req("POST", "/api/v1/auth/telegram/poll", { requestId: start.requestId, pollToken: "x".repeat(43) })).status).toBe(404);
    const declined = await c.req("POST", "/api/v1/auth/telegram/poll", { requestId: start.requestId, pollToken: start.pollToken });
    expect(declined.status).toBe(403);
    expect(declined.body.error.code).toBe("denied");
  });
});

describe("sign in with Google", () => {
  /** Runs start → Google → callback in one browser with its own cookie jar. */
  async function viaGoogle(intent: "sign_in" | "link" = "sign_in", jar: Record<string, string> = {}) {
    const cookieHeader = () =>
      Object.entries(jar)
        .map(([k, v]) => `${k}=${v}`)
        .join("; ");
    const keep = (res: { headers: Record<string, unknown> }) => {
      const raw = res.headers["set-cookie"];
      for (const c of Array.isArray(raw) ? raw : raw ? [raw as string] : []) {
        const [pair] = String(c).split(";");
        const [k, v] = pair!.split("=");
        if (v) jar[k!] = v;
        else delete jar[k!];
      }
    };
    const start = await app.inject({
      method: "GET",
      url: `/api/v1/auth/google/start?intent=${intent}`,
      headers: { cookie: cookieHeader() },
    });
    expect(start.statusCode).toBe(302);
    keep(start);
    const consent = new URL(String(start.headers.location));
    const state = consent.searchParams.get("state") ?? "";
    const back = await app.inject({
      method: "GET",
      url: `/api/v1/auth/google/callback?code=abc&state=${encodeURIComponent(state)}`,
      headers: { cookie: cookieHeader() },
    });
    keep(back);
    return { consent, result: new URL(String(back.headers.location)), jar, cookieHeader };
  }

  it("creates the account on first use and signs in by Google's account id", async () => {
    const first = await viaGoogle();
    expect(first.consent.origin).toBe("https://accounts.google.com");
    expect(first.consent.searchParams.get("scope")).toBe("openid email profile");
    expect(first.consent.searchParams.get("access_type")).toBeNull();
    expect(Object.fromEntries(first.result.searchParams)).toEqual({ provider: "google", status: "ok", intent: "sign_in", created: "1" });
    const me = await app.inject({ method: "GET", url: "/api/v1/auth/me", headers: { cookie: first.cookieHeader() } });
    expect(me.json().user).toMatchObject({
      email: "aziza@gmail.com",
      displayName: "Aziza Karimova",
      google: { linked: true },
      hasPassword: false,
    });

    google.identity = { ...google.identity, email: "new-address@gmail.com" };
    const second = await viaGoogle();
    expect(second.result.searchParams.get("created")).toBe("0");
    google.identity = { ...google.identity, email: "aziza@gmail.com" };
  });

  it("never links to an existing email account by itself; the owner links it in Settings", async () => {
    const c = new Client(app);
    await c.req("POST", "/api/v1/auth/register", { email: "aziza@gmail.com", password: PASSWORD });
    const attempt = await viaGoogle();
    expect(attempt.result.searchParams.get("code")).toBe("account_exists");

    const jar: Record<string, string> = { [c.cookie.split("=")[0]!]: c.cookie.split("=")[1]! };
    const linked = await viaGoogle("link", jar);
    expect(Object.fromEntries(linked.result.searchParams)).toMatchObject({ status: "ok", intent: "link" });
    const user = await db.query.users.findFirst({ where: eq(users.email, "aziza@gmail.com") });
    expect(user!.googleSub).toBe("google-1");
    // Now Google signs in to that account.
    expect((await viaGoogle()).result.searchParams.get("created")).toBe("0");
  });

  it("rejects a callback whose state does not match this browser", async () => {
    const back = await app.inject({
      method: "GET",
      url: "/api/v1/auth/google/callback?code=abc&state=forged",
      headers: { cookie: "ja_oauth=real.sign_in" },
    });
    expect(new URL(String(back.headers.location)).searchParams.get("code")).toBe("invalid_state");
  });
});
