import { createHmac } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, sqlClient } from "../src/db/client.js";
import { documents, facts, listings, sources, users } from "../src/db/schema.js";
import type { App } from "../src/http/server.js";
import { stopQueue } from "../src/jobs/queue.js";
import { verifyMiniAppInitData } from "../src/modules/auth/telegram.js";
import { matchUser } from "../src/modules/matching/service.js";
import { processDocument } from "../src/modules/profile/cv.js";
import { processListing } from "../src/modules/vacancies/pipeline.js";
import { Client, newApp, ORIGIN, resetDb } from "./helpers.js";

let app: App;

beforeAll(async () => {
  app = await newApp();
});
afterAll(async () => {
  await app.close();
  await stopQueue();
  await sqlClient.end();
});
beforeEach(resetDb);

const PASSWORD = "a-strong-passphrase-42";

async function signedIn(email = "dilnoza@example.com") {
  const c = new Client(app);
  const r = await c.req("POST", "/api/v1/auth/register", { email, password: PASSWORD, displayName: "Dilnoza", locale: "uz" });
  expect(r.status).toBe(201);
  return c;
}

const CV_TEXT = `Dilnoza Karimova
Buxgalter
dilnoza@example.com, +998 90 111 22 33
Ish tajribasi
2019 – 2022 Buxgalter yordamchisi — Artel
2022 – hozirgacha Buxgalter — Korzinka
Ko'nikmalar: 1C, Excel, soliq hisoboti
Tillar: rus tili, ingliz tili
Ta'lim
2014 – 2018 Toshkent Moliya instituti`;

const VACANCY_TEXT = `Xodim kerak!
Kompaniya: Anor Bank
Lavozim: Buxgalter
Maosh: 7-9 mln so'm
Manzil: Toshkent, Yunusobod
Talablar:
- 2 yil tajriba
- 1C, Excel
Rezyume: @anor_hr`;

describe("authentication", () => {
  it("keeps public liveness available with a non-sensitive API timing header", async () => {
    const response = await app.inject({ method: "GET", url: "/health/live" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: "ok" });
    expect(response.headers["server-timing"]).toMatch(/^app;dur=\d+(?:\.\d+)?$/);
  });

  it("registers, reads the session, and signs out", async () => {
    const c = await signedIn();
    expect(c.cookie).toMatch(/^ja_session=/);
    const me = await c.req("GET", "/api/v1/auth/me");
    expect(me.status).toBe(200);
    expect(me.body.user).toMatchObject({ email: "dilnoza@example.com", role: "candidate", onboardingStep: "cv", hasPassword: true });
    expect(me.body.user).not.toHaveProperty("passwordHash");
    expect((await c.req("POST", "/api/v1/auth/logout")).status).toBe(204);
    expect((await c.req("GET", "/api/v1/auth/me")).status).toBe(401);
  });

  it("sets a hardened session cookie", async () => {
    const c = new Client(app);
    const r = await c.req("POST", "/api/v1/auth/register", { email: "x@example.com", password: PASSWORD, locale: "en" });
    const cookie = String(r.headers["set-cookie"]);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).toMatch(/Path=\//);
  });

  it("rejects weak and common passwords", async () => {
    const c = new Client(app);
    for (const password of ["short", "password123", "aaaaaaaaaaaa"]) {
      const r = await c.req("POST", "/api/v1/auth/register", { email: "a@example.com", password });
      expect(r.status).toBe(400);
      expect(r.body.error.code).toBe("weak_password");
    }
  });

  it("gives the same answer for a wrong password and an unknown email", async () => {
    await signedIn();
    const c = new Client(app);
    const wrong = await c.req("POST", "/api/v1/auth/login", { email: "dilnoza@example.com", password: "wrong-password-123" });
    const unknown = await c.req("POST", "/api/v1/auth/login", { email: "nobody@example.com", password: "wrong-password-123" });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body.error).toEqual(unknown.body.error);
  });

  it("locks an account after repeated wrong passwords, and locks unknown emails the same way", async () => {
    await signedIn();
    const c = new Client(app);
    for (const email of ["dilnoza@example.com", "ghost@example.com"]) {
      const statuses: number[] = [];
      for (let i = 0; i < 11; i++)
        statuses.push((await c.req("POST", "/api/v1/auth/login", { email, password: "wrong-password-123" })).status);
      expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
      expect(statuses[10]).toBe(429);
    }
    // The correct password is also refused while locked.
    expect((await c.req("POST", "/api/v1/auth/login", { email: "dilnoza@example.com", password: PASSWORD })).status).toBe(429);
  });

  it("refuses duplicate emails", async () => {
    await signedIn();
    const r = await new Client(app).req("POST", "/api/v1/auth/register", { email: "DILNOZA@example.com", password: PASSWORD });
    expect(r.status).toBe(409);
  });

  it("blocks state-changing requests without the CSRF header or from other origins", async () => {
    const c = await signedIn();
    const noHeader = await app.inject({
      method: "PATCH",
      url: "/api/v1/auth/me",
      headers: { cookie: c.cookie, origin: ORIGIN, "content-type": "application/json" },
      payload: "{}",
    });
    expect(noHeader.statusCode).toBe(403);
    const evil = await c.req("PATCH", "/api/v1/auth/me", { paused: true }, { origin: "https://evil.example" });
    expect(evil.status).toBe(403);
    expect(evil.body.error.code).toBe("bad_origin");
  });

  it("revokes other sessions when the password changes", async () => {
    const a = await signedIn();
    const b = new Client(app);
    await b.req("POST", "/api/v1/auth/login", { email: "dilnoza@example.com", password: PASSWORD });
    expect((await b.req("GET", "/api/v1/auth/me")).status).toBe(200);
    expect((await a.req("POST", "/api/v1/auth/me/password", { current: PASSWORD, next: "another-strong-pass-7" })).status).toBe(204);
    expect((await b.req("GET", "/api/v1/auth/me")).status).toBe(401);
    expect((await a.req("GET", "/api/v1/auth/me")).status).toBe(200);
  });

  it("limits recovery requests", async () => {
    const c = new Client(app);
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) statuses.push((await c.req("POST", "/api/v1/auth/recover", { email: "nobody@example.com" })).status);
    expect(statuses.slice(0, 5)).toEqual([202, 202, 202, 202, 202]);
    expect(statuses[5]).toBe(429);
  });

  it("returns field-level validation errors", async () => {
    const r = await new Client(app).req("POST", "/api/v1/auth/register", { email: "not-an-email", password: PASSWORD });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe("invalid_request");
    expect(r.body.requestId).toBeTruthy();
  });

  it("sends security headers", async () => {
    const r = await app.inject({ method: "GET", url: "/health/live" });
    expect(r.headers["x-content-type-options"]).toBe("nosniff");
    expect(r.headers["content-security-policy"]).toContain("default-src 'none'");
    expect(r.headers["x-frame-options"]).toBeDefined();
  });
});

describe("telegram sign-in verification", () => {
  const token = "123456:TEST-TOKEN";
  const sign = (fields: Record<string, string>) => {
    const dcs = Object.keys(fields)
      .sort()
      .map((k) => `${k}=${fields[k]}`)
      .join("\n");
    const secret = createHmac("sha256", "WebAppData").update(token).digest();
    return new URLSearchParams({ ...fields, hash: createHmac("sha256", secret).update(dcs).digest("hex") }).toString();
  };
  const now = Math.floor(Date.now() / 1000);

  it("accepts correctly signed Mini App data", () => {
    const initData = sign({ auth_date: String(now), user: JSON.stringify({ id: 42, first_name: "Aziz" }) });
    expect(verifyMiniAppInitData(initData, token)).toMatchObject({ id: 42 });
  });

  it("rejects tampered, foreign or stale data", () => {
    const initData = sign({ auth_date: String(now), user: JSON.stringify({ id: 42 }) });
    expect(verifyMiniAppInitData(initData.replace("42", "43"), token)).toBeNull();
    expect(verifyMiniAppInitData(initData, "999:OTHER")).toBeNull();
    expect(verifyMiniAppInitData(sign({ auth_date: String(now - 3 * 86400), user: JSON.stringify({ id: 42 }) }), token)).toBeNull();
  });
});

describe("candidate journey", () => {
  it("goes from CV to a matched feed and records decisions", async () => {
    const c = await signedIn();

    // 1. CV (pasted text) → suggested facts
    const upload = await c.req("POST", "/api/v1/profile/cv-text", { text: CV_TEXT });
    expect(upload.status).toBe(202);
    await processDocument(upload.body.document.id);
    const profile = await c.req("GET", "/api/v1/profile");
    expect(profile.body.documents[0].status).toBe("processed");
    const kinds = profile.body.facts.map((f: any) => f.kind);
    expect(kinds).toEqual(expect.arrayContaining(["experience", "skill", "language", "education", "contact"]));
    expect(profile.body.facts.every((f: any) => f.status === "suggested")).toBe(true);

    // Stored document is encrypted at rest.
    const doc = await db.query.documents.findFirst({ where: eq(documents.id, upload.body.document.id) });
    const { readFile } = await import("node:fs/promises");
    const raw = await readFile(`./.test-uploads/${doc!.storageKey}`);
    expect(raw.includes(Buffer.from("Dilnoza"))).toBe(false);

    // 2. Candidate removes one suggestion and confirms the rest
    const english = profile.body.facts.find((f: any) => f.kind === "language" && f.text.startsWith("English"));
    expect((await c.req("PATCH", `/api/v1/profile/facts/${english.id}`, { status: "rejected" })).status).toBe(200);
    const confirm = await c.req("POST", "/api/v1/profile/facts/confirm", {});
    expect(confirm.body.confirmed).toBeGreaterThan(3);
    expect((await c.req("GET", "/api/v1/auth/me")).body.user.onboardingStep).toBe("preferences");

    // 3. Preferences complete onboarding
    const prefs = await c.req("PUT", "/api/v1/profile/preferences", {
      targetRoles: ["Buxgalter"],
      salaryMin: 6_000_000,
      salaryCurrency: "UZS",
      salaryPeriod: "month",
      locations: ["Toshkent"],
      workFormats: [],
      schedules: [],
      dealBreakers: [],
      blockedCompanies: [],
      alertMinScore: 75,
      instantAlerts: true,
      digestHour: 9,
    });
    expect(prefs.status).toBe(200);
    expect(prefs.body.onboardingStep).toBe("done");

    // 4. A vacancy arrives from a channel and is matched
    const [src] = await db.insert(sources).values({ kind: "telegram_channel", handle: "testjobs" }).returning();
    const [listing] = await db
      .insert(listings)
      .values({ sourceId: src!.id, externalId: "1", url: "https://t.me/testjobs/1", rawText: VACANCY_TEXT })
      .returning();
    const processed = await processListing(listing!.id);
    expect(processed.newVacancyIds).toHaveLength(1);
    const user = await db.query.users.findFirst({ where: eq(users.email, "dilnoza@example.com") });
    await matchUser(user!.id);

    const feed = await c.req("GET", "/api/v1/feed?tab=new");
    expect(feed.status).toBe(200);
    expect(feed.body.items).toHaveLength(1);
    const item = feed.body.items[0];
    expect(item.vacancy).toMatchObject({ title: "Buxgalter", company: "Anor Bank", city: "Tashkent", salaryMin: 7_000_000 });
    expect(item.match.level).toBe("strong");
    expect(item.match.reasons.map((r: any) => r.code)).toContain("skills_match");

    // 5. Details include how to apply and the original source
    const detail = await c.req("GET", `/api/v1/vacancies/${item.vacancy.id}`);
    expect(detail.body.vacancy.applyMethods).toContainEqual({ type: "telegram", value: "anor_hr" });
    expect(detail.body.vacancy.sources[0]).toMatchObject({ url: "https://t.me/testjobs/1", kind: "telegram_channel" });

    // 6. Decisions move the job between tabs and are recorded
    const saved = await c.req("POST", `/api/v1/matches/${item.match.id}/decision`, { decision: "save" });
    expect(saved.body.match.decision).toBe("save");
    const counts = (await c.req("GET", "/api/v1/feed?tab=saved")).body.counts;
    expect(counts).toMatchObject({ new: 0, saved: 1 });
    const history = await c.req("GET", "/api/v1/history");
    expect(history.body.items.map((e: any) => e.type)).toEqual(expect.arrayContaining(["match.save", "onboarding.completed", "cv.read"]));
  });

  it("keeps each candidate's data private", async () => {
    const a = await signedIn("a@example.com");
    const b = await signedIn("b@example.com");
    const added = await a.req("POST", "/api/v1/profile/facts", { kind: "skill", text: "Excel" });
    expect(added.status).toBe(201);
    expect((await b.req("PATCH", `/api/v1/profile/facts/${added.body.fact.id}`, { text: "hacked" })).status).toBe(404);
    expect((await b.req("DELETE", `/api/v1/profile/facts/${added.body.fact.id}`)).status).toBe(404);
    expect((await b.req("GET", "/api/v1/profile")).body.facts).toHaveLength(0);
  });

  it("checks a pasted vacancy immediately", async () => {
    const c = await signedIn();
    const r = await c.req("POST", "/api/v1/vacancies/manual", { text: VACANCY_TEXT });
    expect(r.status).toBe(200);
    const detail = await c.req("GET", `/api/v1/vacancies/${r.body.vacancyId}`);
    expect(detail.body.match.id).toBe(r.body.matchId);
    const notVacancy = await c.req("POST", "/api/v1/vacancies/manual", { text: "Bugun havo juda yaxshi, hammaga omad tilayman!" });
    expect(notVacancy.status).toBe(422);
  });

  it("refuses links to internal addresses", async () => {
    const c = await signedIn();
    const r = await c.req("POST", "/api/v1/vacancies/manual", { url: "http://169.254.169.254/latest/meta-data/" });
    expect(r.status).toBe(422);
    expect(r.body.error.code).toBe("unreadable_link");
  });

  it("rejects uploads that are not documents, whatever their name", async () => {
    const c = await signedIn();
    const boundary = "----test";
    const payload = `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="cv.pdf"\r\nContent-Type: application/pdf\r\n\r\n#!/bin/sh\necho pwned\r\n--${boundary}--\r\n`;
    const r = await app.inject({
      method: "POST",
      url: "/api/v1/profile/cv",
      headers: {
        cookie: c.cookie,
        origin: ORIGIN,
        "x-requested-with": "fetch",
        "content-type": `multipart/form-data; boundary=${boundary}`,
      },
      payload,
    });
    expect(r.statusCode).toBe(415);
  });
});

describe("account control", () => {
  it("exports and permanently deletes the account", async () => {
    const c = await signedIn();
    await c.req("POST", "/api/v1/profile/facts", { kind: "skill", text: "Excel" });
    const exported = await c.req("GET", "/api/v1/auth/me/export");
    expect(exported.status).toBe(200);
    expect(exported.body.facts).toHaveLength(1);
    expect(exported.headers["content-disposition"]).toContain("attachment");

    expect((await c.req("DELETE", "/api/v1/auth/me", { confirm: "DELETE", password: "wrong-password-1" })).status).toBe(401);
    expect((await c.req("DELETE", "/api/v1/auth/me", { confirm: "DELETE", password: PASSWORD })).status).toBe(204);
    expect(await db.query.users.findFirst({ where: eq(users.email, "dilnoza@example.com") })).toBeUndefined();
    expect(await db.select().from(facts)).toHaveLength(0);
  });

  it("pauses the assistant", async () => {
    const c = await signedIn();
    const r = await c.req("PATCH", "/api/v1/auth/me", { paused: true });
    expect(r.body.user.paused).toBe(true);
  });

  it("lists signed-in devices and signs them out", async () => {
    const phone = await signedIn();
    const laptop = new Client(app);
    const chrome = { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36" };
    expect((await laptop.req("POST", "/api/v1/auth/login", { email: "dilnoza@example.com", password: PASSWORD }, chrome)).status).toBe(200);

    const list = await laptop.req("GET", "/api/v1/auth/me/sessions");
    expect(list.body.items).toHaveLength(2);
    const current = list.body.items.find((s: { current: boolean }) => s.current);
    expect(current).toMatchObject({ method: "password", device: "Chrome on Windows" });
    const other = list.body.items.find((s: { current: boolean }) => !s.current);
    expect(other.method).toBe("registration");

    // Another account cannot sign out this one's devices.
    const stranger = await signedIn("stranger@example.com");
    expect((await stranger.req("DELETE", `/api/v1/auth/me/sessions/${other.id}`)).status).toBe(404);

    expect((await laptop.req("DELETE", `/api/v1/auth/me/sessions/${other.id}`)).status).toBe(204);
    expect((await phone.req("GET", "/api/v1/auth/me")).status).toBe(401);

    await phone.req("POST", "/api/v1/auth/login", { email: "dilnoza@example.com", password: PASSWORD });
    expect((await laptop.req("POST", "/api/v1/auth/me/sessions/revoke-others")).body.revoked).toBe(1);
    expect((await phone.req("GET", "/api/v1/auth/me")).status).toBe(401);
    expect((await laptop.req("GET", "/api/v1/auth/me")).status).toBe(200);

    const exported = await laptop.req("GET", "/api/v1/auth/me/export");
    expect(exported.body.sessions).toHaveLength(1);
    expect(exported.body.sessions[0].userAgent).toBeUndefined();
    expect(exported.body).toHaveProperty("applications");
  });
});

describe("admin area", () => {
  it("is closed to candidates and open to admins", async () => {
    const c = await signedIn();
    expect((await c.req("GET", "/api/v1/admin/overview")).status).toBe(403);
    expect((await new Client(app).req("GET", "/api/v1/admin/overview")).status).toBe(401);
    await db.update(users).set({ role: "admin" }).where(eq(users.email, "dilnoza@example.com"));
    const overview = await c.req("GET", "/api/v1/admin/overview");
    expect(overview.status).toBe(200);
    expect(overview.body.users.total).toBe(1);
    const added = await c.req("POST", "/api/v1/admin/sources", { handle: "https://t.me/new_jobs_channel", tags: ["it"] });
    expect(added.status).toBe(201);
    expect(added.body.source.handle).toBe("new_jobs_channel");
    expect((await c.req("POST", "/api/v1/admin/sources", { handle: "not a channel!" })).status).toBe(400);
  });
});
