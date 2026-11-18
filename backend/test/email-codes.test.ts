/**
 * Email codes (LAUNCH_PLAN.md L3): sign-up with a confirmed address and a forgotten password. The mail provider is a
 * capture, so nothing is sent; the rules under test are the ones that keep accounts private and inboxes unflooded.
 */
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, sqlClient } from "../src/db/client.js";
import { emailCodes, events, loginRequests, oneTimeCodes, usageMeters, users } from "../src/db/schema.js";
import { type App } from "../src/http/server.js";
import { stopQueue } from "../src/jobs/queue.js";
import { composeMail, MailError, setMailProvider, type MailMessage } from "../src/lib/mail.js";
import { emailsSettled, EmailCodeError, signUpWithEmail, startEmailCode } from "../src/modules/auth/email.js";
import { Client, newApp, resetDb } from "./helpers.js";

let app: App;
let sent: MailMessage[] = [];
let failing = false;
const capture = {
  name: "capture",
  async send(message: MailMessage) {
    if (failing) throw new MailError("SMTP refused the message: 421 try later");
    sent.push(message);
  },
};

beforeAll(async () => {
  app = await newApp();
});
beforeEach(async () => {
  await resetDb();
  sent = [];
  failing = false;
  setMailProvider(capture);
});
afterAll(async () => {
  setMailProvider(undefined);
  await app.close();
  await stopQueue();
  await sqlClient.end();
});

const A = "/api/v1/auth";
const PASSWORD = "Morning-stack-code-42!";
const fresh = () => `${randomUUID()}@example.com`;
const other = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, "0");

/** The 6-digit code from the last email, after background delivery finished. */
async function lastCode(): Promise<string> {
  await emailsSettled();
  const match = sent.at(-1)?.text.match(/\b(\d{6})\b/);
  if (!match) throw new Error("no code in the last email");
  return match[1]!;
}

/** An account made the old way (no mail provider), signed in on its own client. */
async function existing(email: string) {
  setMailProvider(null);
  const c = new Client(app);
  expect((await c.req("POST", `${A}/register`, { email, password: PASSWORD, locale: "en" })).status).toBe(201);
  setMailProvider(capture);
  return c;
}

describe("email codes", () => {
  it("creates an account only with the code sent to the address", async () => {
    const c = new Client(app);
    expect((await c.req("GET", `${A}/config`)).body.emailEnabled).toBe(true);
    // Once mail works, the old unconfirmed sign-up is closed.
    const direct = await c.req("POST", `${A}/register`, { email: fresh(), password: PASSWORD });
    expect(direct.status).toBe(400);
    expect(direct.body.error.code).toBe("email_code_required");

    const typed = `  New.Person+${randomUUID().slice(0, 8)}@Example.com `;
    const email = typed.trim().toLowerCase();
    const start = await c.req("POST", `${A}/email/start`, { email: typed.trim(), purpose: "signup", locale: "en" });
    expect(start.status).toBe(202);
    expect(start.body).toEqual({ resendAfterSeconds: 60, expiresInSeconds: 600 });
    const code = await lastCode();
    expect(sent).toHaveLength(1);
    expect(sent[0]!.to).toBe(email);
    expect(sent[0]!.subject).toContain(code);
    expect(sent[0]!.html).toContain(code);

    const bad = await c.req("POST", `${A}/email/signup`, { email, code: other(code), password: PASSWORD });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe("invalid_code");
    // A weak password is refused before the code is used, so the person can fix it and keep the code.
    const weak = await c.req("POST", `${A}/email/signup`, { email, code, password: "password" });
    expect(weak.status).toBe(400);
    expect(weak.body.error.code).toBe("weak_password");

    const ok = await c.req("POST", `${A}/email/signup`, { email, code, password: PASSWORD, displayName: "Nodira", locale: "en" });
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    expect(ok.body.user.email).toBe(email);
    const row = await db.query.users.findFirst({ where: eq(users.email, email) });
    expect(row!.emailVerifiedAt).not.toBeNull();
    expect((await c.req("GET", `${A}/me/sessions`)).body.items[0].method).toBe("registration");

    // Single use.
    const again = await new Client(app).req("POST", `${A}/email/signup`, { email, code, password: PASSWORD });
    expect(again.status).toBe(400);
    expect(again.body.error.code).toBe("invalid_code");

    const [meter] = await db.select().from(usageMeters).where(eq(usageMeters.service, "email"));
    expect(meter).toMatchObject({ ok: true, units: 1, meta: { purpose: "signup", provider: "capture" } });
  });

  it("answers the same whether or not an account exists", async () => {
    const known = fresh();
    await existing(known);
    const unknown = fresh();
    const c = new Client(app);

    const signupKnown = await c.req("POST", `${A}/email/start`, { email: known, purpose: "signup", locale: "en" });
    const resetUnknown = await c.req("POST", `${A}/email/start`, { email: unknown, purpose: "reset", locale: "en" });
    expect(signupKnown.status).toBe(202);
    expect(resetUnknown.status).toBe(202);
    expect(resetUnknown.body).toEqual(signupKnown.body);
    await emailsSettled();
    // The owner of the known address is told, without a code that could finish a sign-up; the unknown one gets nothing.
    expect(sent).toHaveLength(1);
    expect(sent[0]!.to).toBe(known);
    expect(sent[0]!.subject).toContain("already have an account");
    expect(sent[0]!.text).not.toMatch(/\b\d{6}\b/);

    // The limits answer the same too, so asking twice does not tell the addresses apart.
    for (const [email, purpose] of [
      [known, "signup"],
      [unknown, "reset"],
    ] as const) {
      const r = await c.req("POST", `${A}/email/start`, { email, purpose });
      expect(r.status, `${purpose} ${email}`).toBe(429);
      expect(r.body.error.code).toBe("too_soon");
    }
  });

  it("sets a new password with a reset code and ends every other session", async () => {
    const email = fresh();
    const elsewhere = await existing(email);
    const c = new Client(app);
    expect((await c.req("POST", `${A}/email/start`, { email: email.toUpperCase(), purpose: "reset" })).status).toBe(202);
    const code = await lastCode();
    expect(sent[0]!.subject).toContain("new password");

    const NEW = "Second-morning-pass-77!";
    const r = await c.req("POST", `${A}/email/reset`, { email, code, password: NEW });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const methods = (await c.req("GET", `${A}/me/sessions`)).body.items.map((s: { method: string }) => s.method);
    expect(methods).toEqual(["email_code"]);
    expect((await elsewhere.req("GET", `${A}/me`)).status).toBe(401);

    expect((await new Client(app).req("POST", `${A}/login`, { email, password: PASSWORD })).status).toBe(401);
    expect((await new Client(app).req("POST", `${A}/login`, { email, password: NEW })).status).toBe(200);
    const user = await db.query.users.findFirst({ where: eq(users.email, email) });
    expect(user!.emailVerifiedAt).not.toBeNull();
    const reset = await db
      .select()
      .from(events)
      .where(and(eq(events.userId, user!.id), eq(events.type, "account.password_reset")));
    expect(reset).toHaveLength(1);
  });

  it("removes ways in that were added before anyone proved the address", async () => {
    const reset = async (email: string, password: string) => {
      const c = new Client(app);
      await c.req("POST", `${A}/email/start`, { email, purpose: "reset" });
      const r = await c.req("POST", `${A}/email/reset`, { email, code: await lastCode(), password });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      return r.body.unlinked as string[];
    };
    const linkAll = (email: string, n: number) =>
      db
        .update(users)
        .set({ telegramId: 7_000_000 + n, telegramUsername: `t${n}`, phone: `+99890000000${n}`, googleSub: `sub-${n}` })
        .where(eq(users.email, email));

    // Someone registered the owner's address without confirming it and linked their own Telegram, phone and Google.
    const squatted = fresh();
    await existing(squatted);
    await linkAll(squatted, 1);
    // ...and holds a sign-in link and a Telegram sign-in confirmed but not yet picked up.
    const owner = (await db.query.users.findFirst({ where: eq(users.email, squatted) }))!;
    const soon = new Date(Date.now() + 600_000);
    await db.insert(oneTimeCodes).values({ userId: owner.id, purpose: "login", codeHash: randomUUID(), expiresAt: soon });
    await db
      .insert(loginRequests)
      .values({ codeHash: randomUUID(), pollTokenHash: randomUUID(), status: "confirmed", userId: owner.id, expiresAt: soon });
    expect(await reset(squatted, "Owner-takes-it-back-31!")).toEqual(["telegram", "phone", "google"]);
    const cleared = await db.query.users.findFirst({ where: eq(users.email, squatted) });
    expect(cleared).toMatchObject({ telegramId: null, telegramUsername: null, phone: null, googleSub: null });
    expect(cleared!.emailVerifiedAt).not.toBeNull();
    expect((await db.query.oneTimeCodes.findFirst({ where: eq(oneTimeCodes.userId, owner.id) }))!.usedAt).not.toBeNull();
    expect((await db.query.loginRequests.findFirst({ where: eq(loginRequests.userId, owner.id) }))!.status).toBe("denied");

    // Once the address is proven, a later reset leaves the owner's own methods alone.
    await linkAll(squatted, 2);
    await db.delete(emailCodes).where(eq(emailCodes.email, squatted)); // past the one-a-minute limit
    expect(await reset(squatted, "Owner-second-reset-48!")).toEqual([]);
    expect(await db.query.users.findFirst({ where: eq(users.email, squatted) })).toMatchObject({
      telegramId: 7_000_002,
      googleSub: "sub-2",
    });
  });

  it("counts guesses sent in parallel", async () => {
    const email = fresh();
    await startEmailCode(email, "signup", "en");
    const code = await lastCode();
    const guesses = Array.from({ length: 12 }, (_, i) => String((Number(code) + 1 + i) % 1_000_000).padStart(6, "0"));
    const results = await Promise.allSettled(guesses.map((g) => signUpWithEmail({ email, code: g, password: PASSWORD, locale: "en" })));
    const codes = results.map((r) => (r.status === "rejected" ? (r.reason as EmailCodeError).code : "ok"));
    expect(codes.filter((c) => c === "invalid_code")).toHaveLength(5);
    expect(codes.filter((c) => c === "too_many_attempts")).toHaveLength(7);
    const [row] = await db.select().from(emailCodes).where(eq(emailCodes.email, email));
    expect(row!.attempts).toBe(5);
    await expect(signUpWithEmail({ email, code, password: PASSWORD, locale: "en" })).rejects.toMatchObject({ code: "too_many_attempts" });
  });

  it("keeps codes short-lived, few, and hard to guess", async () => {
    const email = fresh();
    const signUp = (code: string, at: Date) => signUpWithEmail({ email, code, password: PASSWORD, locale: "en" }, at);
    const t0 = new Date("2026-11-18T08:00:00Z");
    const later = (from: Date, seconds: number) => new Date(from.getTime() + seconds * 1000);

    await startEmailCode(email, "signup", "en", t0);
    const first = await lastCode();
    // Expired after ten minutes.
    await expect(signUp(first, later(t0, 601))).rejects.toMatchObject({ code: "invalid_code" });

    // Five wrong tries end the code, even when the right one comes next.
    const t1 = later(t0, 61);
    await startEmailCode(email, "signup", "en", t1);
    const second = await lastCode();
    for (let i = 0; i < 5; i++) await expect(signUp(other(second), t1)).rejects.toMatchObject({ code: "invalid_code" });
    await expect(signUp(second, t1)).rejects.toMatchObject({ code: "too_many_attempts" });

    // A new code replaces the older one.
    const t2 = later(t1, 61);
    await startEmailCode(email, "signup", "en", t2);
    const third = await lastCode();
    const t3 = later(t2, 61);
    await startEmailCode(email, "signup", "en", t3);
    await emailsSettled();
    await expect(signUp(third, t3)).rejects.toMatchObject({ code: "invalid_code" });

    // A new code a minute at most, and five an hour per address.
    await expect(startEmailCode(email, "signup", "en", later(t3, 30))).rejects.toMatchObject({ code: "too_soon" });
    const t4 = later(t3, 61);
    await startEmailCode(email, "signup", "en", t4);
    const fifth = await lastCode();
    const err = await startEmailCode(email, "signup", "en", later(t4, 61)).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(EmailCodeError);
    expect((err as EmailCodeError).code).toBe("too_many_codes");

    expect((await signUp(fifth, t4)).email).toBe(email);
  });

  it("answers the same when the email cannot be sent, and meters the failure", async () => {
    failing = true;
    const r = await new Client(app).req("POST", `${A}/email/start`, { email: fresh(), purpose: "signup" });
    expect(r.status).toBe(202);
    await emailsSettled();
    const [meter] = await db.select().from(usageMeters).where(eq(usageMeters.service, "email"));
    expect(meter).toMatchObject({ ok: false, meta: { purpose: "signup", provider: "capture" } });
    expect(await db.select().from(emailCodes)).toHaveLength(1);
  });

  it("is off without a mail provider", async () => {
    setMailProvider(null);
    const c = new Client(app);
    expect((await c.req("GET", `${A}/config`)).body.emailEnabled).toBe(false);
    const r = await c.req("POST", `${A}/email/start`, { email: fresh(), purpose: "signup" });
    expect(r.status).toBe(503);
    expect(r.body.error.code).toBe("mail_unavailable");
  });

  it("escapes what goes into the HTML", () => {
    const m = composeMail({ to: "a@example.com", subject: "s", paragraphs: ['<b>"x"</b> & y'], footer: "f" });
    expect(m.html).toContain("&lt;b&gt;&quot;x&quot;&lt;/b&gt; &amp; y");
    expect(m.text).toContain('<b>"x"</b> & y');
  });
});
