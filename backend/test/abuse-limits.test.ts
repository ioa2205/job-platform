import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setSmsProvider } from "../src/lib/sms.js";
import { MAX_CODES_PER_DAY, PhoneError, signInWithPhone, startPhoneCode } from "../src/modules/auth/phone.js";
import type { App } from "../src/http/server.js";
import { signedIn } from "./fixtures.js";
import { newApp, resetDb } from "./helpers.js";

const sms: string[] = [];
let app: App;
beforeAll(async () => {
  app = await newApp();
  setSmsProvider({ name: "fake", send: async (_phone, text) => void sms.push(text) });
});
afterAll(async () => {
  setSmsProvider(undefined);
  await app.close();
});
beforeEach(async () => {
  sms.splice(0);
  await resetDb();
});

const PHONE = "+998901234567";
const at = (start: number, minutes: number) => new Date(start + minutes * 60_000);
const lastCode = () => /(\d{6})/.exec(sms.at(-1) ?? "")![1]!;
const wrong = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, "0");

describe("SMS code limits per number", () => {
  it(`allows at most ${MAX_CODES_PER_DAY} codes per number in 24 hours`, async () => {
    const start = Date.now();
    for (let i = 0; i < MAX_CODES_PER_DAY; i++) await startPhoneCode(PHONE, "login", null, at(start, i * 13));
    const next = startPhoneCode(PHONE, "login", null, at(start, MAX_CODES_PER_DAY * 13));
    await expect(next).rejects.toMatchObject({ code: "too_many_codes" });
    await expect(next).rejects.toThrow(/today/);
    // A day after the first code, the number can receive codes again.
    await expect(startPhoneCode(PHONE, "login", null, at(start, 24 * 60 + 1))).resolves.toBeTruthy();
  });

  it("stops accepting codes for a number after 15 wrong ones in a day, even the right one", async () => {
    const start = Date.now();
    for (let round = 0; round < 3; round++) {
      await startPhoneCode(PHONE, "login", null, at(start, round * 20));
      for (let i = 0; i < 5; i++) {
        await expect(signInWithPhone(PHONE, wrong(lastCode()), {}, at(start, round * 20 + 1))).rejects.toBeInstanceOf(PhoneError);
      }
    }
    await expect(startPhoneCode(PHONE, "login", null, at(start, 70))).rejects.toMatchObject({ code: "too_many_codes" });
  });

  it("still signs in with the right code under the limits", async () => {
    const start = Date.now();
    await startPhoneCode(PHONE, "login", null, at(start, 0));
    await expect(signInWithPhone(PHONE, wrong(lastCode()), {}, at(start, 1))).rejects.toMatchObject({ code: "invalid_code" });
    const { created } = await signInWithPhone(PHONE, lastCode(), {}, at(start, 1));
    expect(created).toBe(true);
  });
});

describe("profile entry details size", () => {
  it("accepts ordinary details and refuses oversized or deeply nested ones", async () => {
    const c = await signedIn(app, "facts@example.com");
    const ok = await c.req("POST", "/api/v1/profile/facts", {
      kind: "experience",
      text: "Accountant at Anorbank",
      data: { title: "Accountant", company: "Anorbank", period: "2020 – 2024", bullets: ["Closed monthly books"] },
    });
    expect(ok.status).toBe(201);
    const big = await c.req("POST", "/api/v1/profile/facts", { kind: "other", text: "x", data: { blob: "a".repeat(20_000) } });
    expect(big.status).toBe(400);
    let nested: Record<string, unknown> = { leaf: true };
    for (let i = 0; i < 10; i++) nested = { a: nested };
    expect((await c.req("POST", "/api/v1/profile/facts", { kind: "other", text: "x", data: nested })).status).toBe(400);
    // Hostile nesting is refused cleanly, not with a server error.
    const hostile = `{"kind":"other","text":"x","data":${'{"a":'.repeat(50_000)}1${"}".repeat(50_000)}}`;
    const res = await app.inject({
      method: "PATCH",
      url: `/api/v1/profile/facts/${ok.body.fact.id}`,
      headers: { origin: "http://localhost:5173", "x-requested-with": "fetch", "content-type": "application/json", cookie: c.cookie },
      payload: hostile,
    });
    expect(res.statusCode).toBeGreaterThanOrEqual(400);
    expect(res.statusCode).toBeLessThan(500);
  });
});
