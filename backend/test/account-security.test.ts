import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "../src/db/client.js";
import { sessions, users } from "../src/db/schema.js";
import type { App } from "../src/http/server.js";
import { PASSWORD, signedIn } from "./fixtures.js";
import { newApp, resetDb } from "./helpers.js";

let app: App;
beforeAll(async () => {
  app = await newApp();
});
afterAll(async () => {
  await app.close();
});
beforeEach(async () => {
  await resetDb();
});

const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000);

async function passwordless(email: string) {
  const c = await signedIn(app, email);
  // As if the account was created with Telegram, a phone number or Google: no password.
  await db.update(users).set({ passwordHash: null }).where(eq(users.email, email));
  return c;
}

async function ageSessions(email: string, createdAt: Date) {
  const user = (await db.query.users.findFirst({ where: eq(users.email, email) }))!;
  await db.update(sessions).set({ createdAt }).where(eq(sessions.userId, user.id));
}

describe("re-authentication for sensitive account actions", () => {
  it("a passwordless account can delete itself right after signing in", async () => {
    const c = await passwordless("fresh@example.com");
    expect((await c.req("DELETE", "/api/v1/auth/me", { confirm: "DELETE" })).status).toBe(204);
  });

  it("a passwordless account with an old session must sign in again to delete itself or add a password", async () => {
    const c = await passwordless("old@example.com");
    await ageSessions("old@example.com", minutesAgo(30));
    const del = await c.req("DELETE", "/api/v1/auth/me", { confirm: "DELETE" });
    expect(del.status).toBe(403);
    expect(del.body.error.code).toBe("reauth_required");
    const pw = await c.req("POST", "/api/v1/auth/me/password", { next: "another-strong-passphrase-7" });
    expect(pw.status).toBe(403);
    expect(pw.body.error.code).toBe("reauth_required");
    expect(await db.query.users.findFirst({ where: eq(users.email, "old@example.com") })).toMatchObject({ passwordHash: null });
  });

  it("a passwordless account can add a first password right after signing in", async () => {
    const c = await passwordless("first@example.com");
    expect((await c.req("POST", "/api/v1/auth/me/password", { next: "another-strong-passphrase-7" })).status).toBe(204);
  });

  it("stops guessing the current password after 10 wrong attempts", async () => {
    const c = await signedIn(app, "guess@example.com");
    for (let i = 0; i < 10; i++) {
      expect(
        (await c.req("POST", "/api/v1/auth/me/password", { current: `wrong-${i}-password`, next: "another-strong-passphrase-7" })).status,
      ).toBe(401);
    }
    const blocked = await c.req("DELETE", "/api/v1/auth/me", { confirm: "DELETE", password: PASSWORD });
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe("too_many_attempts");
    expect(await db.query.users.findFirst({ where: eq(users.email, "guess@example.com") })).toBeTruthy();
  });

  it("the right password still works and resets the counter", async () => {
    const c = await signedIn(app, "ok@example.com");
    await c.req("POST", "/api/v1/auth/me/password", { current: "wrong-password-1", next: "another-strong-passphrase-7" });
    expect((await c.req("POST", "/api/v1/auth/me/password", { current: PASSWORD, next: "another-strong-passphrase-7" })).status).toBe(204);
  });
});

describe("absolute session lifetime", () => {
  it("ends a session 90 days after sign-in even if it is used every day", async () => {
    const c = await signedIn(app, "long@example.com");
    await ageSessions("long@example.com", new Date(Date.now() - 89 * 86_400_000));
    expect((await c.req("GET", "/api/v1/auth/me")).status).toBe(200);
    await ageSessions("long@example.com", new Date(Date.now() - 91 * 86_400_000));
    expect((await c.req("GET", "/api/v1/auth/me")).status).toBe(401);
  });
});
