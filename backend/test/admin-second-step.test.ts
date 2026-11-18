/**
 * Admin second step (LAUNCH_PLAN.md L3): admin endpoints answer only after an authenticator code in this session.
 * The rest of the suite runs with ADMIN_SECOND_STEP=false; this file turns it on.
 */
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { config } from "../src/config.js";
import { db, sqlClient } from "../src/db/client.js";
import { events, sessions, users } from "../src/db/schema.js";
import { type App } from "../src/http/server.js";
import { stopQueue } from "../src/jobs/queue.js";
import { base32Decode, base32Encode, matchTotp, totpCode, totpStep } from "../src/lib/totp.js";
import { resetSecondStep } from "../src/modules/auth/second-step.js";
import { Client, newApp, resetDb } from "./helpers.js";

let app: App;
beforeAll(async () => {
  app = await newApp();
});
beforeEach(async () => {
  config.ADMIN_SECOND_STEP = true;
  await resetDb();
});
afterAll(async () => {
  config.ADMIN_SECOND_STEP = false;
  await app.close();
  await stopQueue();
  await sqlClient.end();
});

const A = "/api/v1/auth";
const ADMIN_PAGE = "/api/v1/admin/overview";

async function account(role: "candidate" | "admin") {
  const client = new Client(app);
  const email = `${randomUUID()}@example.com`;
  expect((await client.req("POST", `${A}/register`, { email, password: "Second-step-test-42!", locale: "en" })).status).toBe(201);
  await db.update(users).set({ role }).where(eq(users.email, email));
  return { client, email };
}

/** Logs the same account in on a new client (a new session). */
async function signIn(email: string) {
  const c = new Client(app);
  expect((await c.req("POST", `${A}/login`, { email, password: "Second-step-test-42!" })).status).toBe(200);
  return c;
}

/** The code for the step after `offset` steps from now (a fresh step each time, as the app would show later). */
const codeAt = (secret: string, offset = 0) => totpCode(secret, totpStep(new Date()) + offset);

async function setUp(client: Client) {
  const begin = await client.req("POST", `${A}/second-step/setup`);
  expect(begin.status).toBe(200);
  const secret = begin.body.secret as string;
  expect(begin.body.uri).toMatch(/^otpauth:\/\/totp\//);
  expect(begin.body.uri).toContain(`secret=${secret}`);
  const enabled = await client.req("POST", `${A}/second-step/enable`, { code: codeAt(secret) });
  expect(enabled.status, JSON.stringify(enabled.body)).toBe(200);
  return { secret, backupCodes: enabled.body.backupCodes as string[] };
}

describe("TOTP", () => {
  it("matches the RFC 6238 test vectors", () => {
    const secret = base32Encode(Buffer.from("12345678901234567890"));
    expect(base32Decode(secret).toString()).toBe("12345678901234567890");
    // RFC 6238 appendix B (SHA-1), 8 digits.
    for (const [seconds, code] of [
      [59, "94287082"],
      [1111111109, "07081804"],
      [1234567890, "89005924"],
      [2000000000, "69279037"],
    ] as const) {
      expect(totpCode(secret, Math.floor(seconds / 30), 8)).toBe(code);
    }
    const at = new Date(59_000);
    expect(matchTotp(secret, "287082", at, null)).toBe(1);
    expect(matchTotp(secret, "287082", at, 1)).toBeNull(); // the same step twice
    expect(matchTotp(secret, "287082", new Date(59_000 + 120_000), null)).toBeNull(); // too old
  });
});

describe("admin second step", () => {
  it("keeps admin endpoints closed until the app is set up and the session is verified", async () => {
    const admin = await account("admin");
    const before = await admin.client.req("GET", ADMIN_PAGE);
    expect(before.status).toBe(403);
    expect(before.body.error.code).toBe("second_step_setup_required");
    expect((await admin.client.req("GET", `${A}/second-step`)).body).toEqual({
      required: true,
      enabled: false,
      verified: false,
      recentSignIn: true,
    });

    // A wrong first code does not finish the setup.
    const begin = await admin.client.req("POST", `${A}/second-step/setup`);
    const wrong = String((Number(codeAt(begin.body.secret)) + 1) % 1_000_000).padStart(6, "0");
    const bad = await admin.client.req("POST", `${A}/second-step/enable`, { code: wrong });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe("invalid_code");

    const enabled = await admin.client.req("POST", `${A}/second-step/enable`, { code: codeAt(begin.body.secret) });
    expect(enabled.status).toBe(200);
    expect(enabled.body.backupCodes).toHaveLength(10);
    expect(new Set(enabled.body.backupCodes).size).toBe(10);
    // The session that set it up is verified.
    expect((await admin.client.req("GET", ADMIN_PAGE)).status).toBe(200);
    // The secret is stored sealed and backup codes only hashed.
    const row = await db.query.users.findFirst({ where: eq(users.email, admin.email) });
    expect(row!.totpSecret).not.toContain(begin.body.secret);
    expect(JSON.stringify(row!.totpBackupCodes)).not.toContain(enabled.body.backupCodes[0].replace("-", ""));
    // Setting up again is refused; nothing shows the secret again.
    expect((await admin.client.req("POST", `${A}/second-step/setup`)).status).toBe(409);
    expect(JSON.stringify((await admin.client.req("GET", `${A}/me`)).body)).not.toContain(begin.body.secret);

    // A new sign-in needs a code.
    const other = await signIn(admin.email);
    const closed = await other.req("GET", ADMIN_PAGE);
    expect(closed.status).toBe(403);
    expect(closed.body.error.code).toBe("second_step_required");
    expect((await other.req("POST", `${A}/second-step/verify`, { code: wrong })).status).toBe(400);
    // The step used at setup cannot be used again, the next one can.
    expect((await other.req("POST", `${A}/second-step/verify`, { code: codeAt(begin.body.secret) })).status).toBe(400);
    const ok = await other.req("POST", `${A}/second-step/verify`, { code: codeAt(begin.body.secret, 1) });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect((await other.req("GET", ADMIN_PAGE)).status).toBe(200);
  });

  it("accepts each backup code once, and locks after five wrong codes", async () => {
    const admin = await account("admin");
    const { backupCodes } = await setUp(admin.client);

    const second = await signIn(admin.email);
    // Lower case, spaces, and digits typed for the look-alike letters O, I and B are accepted.
    const used = await second.req("POST", `${A}/second-step/verify`, {
      code: ` ${backupCodes[0]!.toLowerCase().replace(/o/g, "0").replace(/i/g, "1").replace(/b/g, "8")} `,
    });
    expect(used.status).toBe(200);
    expect(used.body.backupCodesLeft).toBe(9);
    expect((await second.req("GET", ADMIN_PAGE)).status).toBe(200);

    const third = await signIn(admin.email);
    expect((await third.req("POST", `${A}/second-step/verify`, { code: backupCodes[0] })).status).toBe(400);
    for (let i = 0; i < 4; i++) expect((await third.req("POST", `${A}/second-step/verify`, { code: "000000" })).status).toBe(400);
    // Five wrong codes in all: even a right backup code is refused for a while.
    const locked = await third.req("POST", `${A}/second-step/verify`, { code: backupCodes[1] });
    expect(locked.status).toBe(429);
    expect(locked.body.error.code).toBe("too_many_attempts");
    const failed = await db.select().from(events).where(eq(events.type, "admin.second_step_failed"));
    expect(failed.length).toBeGreaterThanOrEqual(5);
  });

  it("sets up only from a recent sign-in, and only the session that started it can confirm it", async () => {
    const admin = await account("admin");
    const user = await db.query.users.findFirst({ where: eq(users.email, admin.email) });
    // A session signed in 20 minutes ago (an old cookie someone could have copied) cannot set the app up.
    await db
      .update(sessions)
      .set({ createdAt: new Date(Date.now() - 20 * 60_000) })
      .where(eq(sessions.userId, user!.id));
    expect((await admin.client.req("GET", `${A}/second-step`)).body.recentSignIn).toBe(false);
    const old = await admin.client.req("POST", `${A}/second-step/setup`);
    expect(old.status).toBe(403);
    expect(old.body.error.code).toBe("sign_in_again");

    // Two fresh sessions: the second one starting over replaces the first one's secret; the first cannot confirm.
    const first = await signIn(admin.email);
    const second = await signIn(admin.email);
    const a = await first.req("POST", `${A}/second-step/setup`);
    const b = await second.req("POST", `${A}/second-step/setup`);
    const stolen = await first.req("POST", `${A}/second-step/enable`, { code: codeAt(b.body.secret) });
    expect(stolen.status).toBe(409);
    expect(stolen.body.error.code).toBe("not_started");
    expect((await first.req("POST", `${A}/second-step/enable`, { code: codeAt(a.body.secret) })).status).toBe(409);
    expect((await second.req("POST", `${A}/second-step/enable`, { code: codeAt(b.body.secret) })).status).toBe(200);
  });

  it("counts wrong codes sent at the same time one by one", async () => {
    const admin = await account("admin");
    const { secret } = await setUp(admin.client);
    const other = await signIn(admin.email);
    // Twelve codes that are wrong for every step the server could accept during this test.
    const valid = new Set([-2, -1, 0, 1, 2, 3].map((offset) => codeAt(secret, offset)));
    const wrong: string[] = [];
    for (let n = 100000; wrong.length < 12; n++) if (!valid.has(String(n))) wrong.push(String(n));

    const answers = await Promise.all(wrong.map((code) => other.req("POST", `${A}/second-step/verify`, { code })));
    const statuses = answers.map((r) => r.status);
    expect(statuses.filter((s) => s === 400)).toHaveLength(5);
    expect(statuses.filter((s) => s === 429)).toHaveLength(7);
    const user = await db.query.users.findFirst({ where: eq(users.email, admin.email) });
    const failed = await db.select().from(events).where(eq(events.userId, user!.id));
    expect(failed.filter((e) => e.type === "admin.second_step_failed")).toHaveLength(5);
  });

  it("is only for admins, and the server reset starts over", async () => {
    const candidate = await account("candidate");
    expect((await candidate.client.req("GET", `${A}/second-step`)).body).toEqual({
      required: false,
      enabled: false,
      verified: false,
      recentSignIn: true,
    });
    expect((await candidate.client.req("POST", `${A}/second-step/setup`)).status).toBe(403);
    expect((await candidate.client.req("GET", ADMIN_PAGE)).status).toBe(403);

    const admin = await account("admin");
    await setUp(admin.client);
    const user = await db.query.users.findFirst({ where: eq(users.email, admin.email) });
    await resetSecondStep(user!.id);
    // Every session ended; the next sign-in sets the app up again.
    expect((await admin.client.req("GET", ADMIN_PAGE)).status).toBe(401);
    const again = await signIn(admin.email);
    expect((await again.req("GET", ADMIN_PAGE)).body.error.code).toBe("second_step_setup_required");
  });

  it("changes nothing when switched off", async () => {
    config.ADMIN_SECOND_STEP = false;
    const admin = await account("admin");
    expect((await admin.client.req("GET", ADMIN_PAGE)).status).toBe(200);
    expect((await admin.client.req("GET", `${A}/second-step`)).body.required).toBe(false);
  });
});
