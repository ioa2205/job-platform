import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type * as HttpModule from "../src/lib/http.js";

// The Google app is configured for this file only (see vitest.config.ts for the shared test settings).
vi.hoisted(() => {
  process.env.GOOGLE_CLIENT_ID = "g-client";
  process.env.GOOGLE_CLIENT_SECRET = "g-secret";
  process.env.GOOGLE_REDIRECT_URL = "http://localhost:4000/api/v1/connections/google/callback";
});

// Plays Google's token, revoke and Gmail endpoints.
const google = vi.hoisted(() => ({
  calls: [] as Array<{ url: string; body: string; auth?: string }>,
  challenge: "",
  grantScope: "openid email https://www.googleapis.com/auth/gmail.send",
  refreshFails: false,
  gmailStatus: 200,
  sentRaw: [] as string[],
}));
vi.mock("../src/lib/http.js", async (importOriginal) => {
  const real = await importOriginal<typeof HttpModule>();
  const reply = (status: number, body: unknown) => ({ status, body: Buffer.from(JSON.stringify(body)), contentType: "application/json" });
  const idToken = (email: string) =>
    [
      "x",
      Buffer.from(
        JSON.stringify({ sub: "google-sub-1", aud: "g-client", iss: "https://accounts.google.com", email, email_verified: true }),
      ).toString("base64url"),
      "sig",
    ].join(".");
  return {
    ...real,
    fetchTrusted: vi.fn(async (url: string, opts: { headers?: Record<string, string>; body?: string } = {}) => {
      const body = opts.body ?? "";
      google.calls.push({ url, body, auth: opts.headers?.authorization });
      if (url === "https://oauth2.googleapis.com/token") {
        const p = new URLSearchParams(body);
        if (p.get("client_secret") !== "g-secret") return reply(401, { error: "invalid_client" });
        if (p.get("grant_type") === "authorization_code") {
          const verifier = p.get("code_verifier") ?? "";
          if (createHash("sha256").update(verifier).digest("base64url") !== google.challenge) return reply(400, { error: "invalid_grant" });
          return reply(200, {
            access_token: "access-1",
            refresh_token: "refresh-1",
            expires_in: 3600,
            scope: google.grantScope,
            id_token: idToken("dilnoza.k@gmail.com"),
          });
        }
        if (google.refreshFails) return reply(400, { error: "invalid_grant" });
        return reply(200, { access_token: "access-2", expires_in: 3600, scope: google.grantScope });
      }
      if (url === "https://oauth2.googleapis.com/revoke") return reply(200, {});
      if (url.startsWith("https://gmail.googleapis.com/")) {
        google.sentRaw.push(Buffer.from(JSON.parse(body).raw, "base64url").toString("utf8"));
        if (google.gmailStatus !== 200)
          return reply(google.gmailStatus, { error: { status: "INTERNAL", errors: [{ reason: "backendError" }] } });
        return reply(200, { id: "msg-123", threadId: "t-1", labelIds: ["SENT"] });
      }
      throw new Error(`Unexpected request to ${url}`);
    }),
  };
});

const { db, sqlClient } = await import("../src/db/client.js");
const { applications, connectedAccounts } = await import("../src/db/schema.js");
const { stopQueue } = await import("../src/jobs/queue.js");
const { buildMime } = await import("../src/lib/mime.js");
const { sendApplication } = await import("../src/modules/applications/sending.js");
const { prepareApplication } = await import("../src/modules/applications/service.js");
const { googleAccess } = await import("../src/modules/connections/service.js");
const { candidateWithMatch, signedIn } = await import("./fixtures.js");
const { newApp, resetDb } = await import("./helpers.js");
type App = Awaited<ReturnType<typeof newApp>>;
type TestClient = Awaited<ReturnType<typeof signedIn>>;

let app: App;
beforeAll(async () => {
  app = await newApp();
});
afterAll(async () => {
  await app.close();
  await stopQueue();
  await sqlClient.end();
});
beforeEach(async () => {
  await resetDb();
  google.calls.length = 0;
  google.sentRaw.length = 0;
  google.grantScope = "openid email https://www.googleapis.com/auth/gmail.send";
  google.refreshFails = false;
  google.gmailStatus = 200;
});

async function connect(c: TestClient): Promise<string> {
  const start = await c.req("POST", "/api/v1/connections/google/start");
  expect(start.status).toBe(200);
  const url = new URL(start.body.url);
  expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
  expect(url.searchParams.get("scope")).toBe("openid email https://www.googleapis.com/auth/gmail.send");
  expect(url.searchParams.get("access_type")).toBe("offline");
  expect(url.searchParams.get("prompt")?.split(" ")).toEqual(expect.arrayContaining(["consent", "select_account"]));
  expect(url.searchParams.get("code_challenge_method")).toBe("S256");
  google.challenge = url.searchParams.get("code_challenge")!;
  const state = url.searchParams.get("state")!;
  const back = await c.req("GET", `/api/v1/connections/google/callback?code=auth-code&state=${encodeURIComponent(state)}`);
  expect(back.status).toBe(302);
  return String(back.headers.location);
}

describe("Gmail connection", () => {
  it("connects with PKCE and a state bound to the candidate, and stores tokens encrypted", async () => {
    const c = await signedIn(app, "dilnoza@example.com");
    const before = await c.req("GET", "/api/v1/connections");
    expect(before.body).toEqual({ items: [], available: { google: true, microsoft: false } });

    expect(await connect(c)).toBe("http://localhost:5173/settings/connections?connected=google");
    const list = (await c.req("GET", "/api/v1/connections")).body.items;
    expect(list).toEqual([expect.objectContaining({ provider: "google", email: "dilnoza.k@gmail.com", status: "active" })]);
    const [row] = await db.select().from(connectedAccounts);
    expect(row!.refreshToken).not.toContain("refresh-1");
    expect(row!.accessToken).not.toContain("access-1");

    // The assistant now offers Send on approval for email.
    const email = (await c.req("GET", "/api/v1/assistant")).body.channels.find((x: { channel: string }) => x.channel === "email");
    expect(email).toMatchObject({ max: 3, effective: 2, lock: null });
  });

  it("refuses a reused state, another candidate's state, and a missing send permission", async () => {
    const a = await signedIn(app, "a@example.com");
    const b = await signedIn(app, "b@example.com");
    const start = await a.req("POST", "/api/v1/connections/google/start");
    const state = new URL(start.body.url).searchParams.get("state")!;
    google.challenge = new URL(start.body.url).searchParams.get("code_challenge")!;
    const stolen = await b.req("GET", `/api/v1/connections/google/callback?code=x&state=${encodeURIComponent(state)}`);
    expect(stolen.headers.location).toContain("error=invalid_state");
    const reused = await a.req("GET", `/api/v1/connections/google/callback?code=x&state=${encodeURIComponent(state)}`);
    expect(reused.headers.location).toContain("error=invalid_state");

    google.grantScope = "openid email";
    expect(await connect(a)).toContain("error=scope_denied");
    expect((await a.req("GET", "/api/v1/connections")).body.items).toEqual([]);

    const denied = await a.req("GET", "/api/v1/connections/google/callback?error=access_denied");
    expect(denied.headers.location).toContain("error=access_denied");
  });

  it("disconnecting revokes access at Google", async () => {
    const c = await signedIn(app, "dilnoza@example.com");
    await connect(c);
    expect((await c.req("DELETE", "/api/v1/connections/google")).status).toBe(204);
    expect(google.calls.some((x) => x.url.endsWith("/revoke"))).toBe(true);
    expect((await c.req("GET", "/api/v1/connections")).body.items).toEqual([]);
    expect((await c.req("DELETE", "/api/v1/connections/google")).status).toBe(404);
  });
});

describe("sending from Gmail", () => {
  async function approvedApplication() {
    const { c, userId, matchId } = await candidateWithMatch(app);
    await connect(c);
    const created = await c.req("POST", `/api/v1/matches/${matchId}/applications`, { channel: "email" });
    const id = created.body.application.id as string;
    await prepareApplication(id);
    expect((await c.req("POST", `/api/v1/applications/${id}/approve`)).status).toBe(202);
    return { c, userId, id };
  }
  const later = () => new Date(Date.now() + 11 * 60_000);

  it("sends the message with the CV attached from the candidate's address", async () => {
    const { c, id } = await approvedApplication();
    expect(await sendApplication(id, later())).toBe("sent");
    const raw = google.sentRaw[0]!;
    expect(raw).toContain("To: hr@anorbank.uz");
    expect(raw).toMatch(/From: .*<dilnoza\.k@gmail\.com>/);
    expect(raw).toContain("Content-Type: application/pdf");
    expect(raw).toContain("Content-Disposition: attachment; filename*=UTF-8''CV_Dilnoza_Karimova.pdf");
    const a = (await c.req("GET", `/api/v1/applications/${id}`)).body.application;
    expect(a.status).toBe("submitted");
    expect(a.evidence).toMatchObject({ kind: "email_sent", details: "gmail:msg-123" });
  });

  it("refreshes an expired access token", async () => {
    const { userId } = await approvedApplication();
    await db.update(connectedAccounts).set({ accessTokenExpiresAt: new Date(Date.now() - 1000) });
    expect(await googleAccess(userId)).toEqual({ token: "access-2", email: "dilnoza.k@gmail.com" });
    expect(google.calls.filter((x) => x.body.includes("grant_type=refresh_token"))).toHaveLength(1);
    // Cached until it expires again.
    await googleAccess(userId);
    expect(google.calls.filter((x) => x.body.includes("grant_type=refresh_token"))).toHaveLength(1);
  });

  it("a revoked token asks the candidate to reconnect and fails the send", async () => {
    const { c, id } = await approvedApplication();
    await db.update(connectedAccounts).set({ accessTokenExpiresAt: new Date(Date.now() - 1000) });
    google.refreshFails = true;
    expect(await sendApplication(id, later())).toBe("failed");
    expect((await db.query.applications.findFirst({ where: eq(applications.id, id) }))!.error).toContain("mailbox_disconnected");
    expect((await c.req("GET", "/api/v1/connections")).body.items[0].status).toBe("needs_reconnect");
    const kinds = (await c.req("GET", "/api/v1/notifications")).body.items.map((n: { kind: string }) => n.kind);
    expect(kinds).toEqual(expect.arrayContaining(["mailbox_disconnected", "application_failed"]));
    const email = (await c.req("GET", "/api/v1/assistant")).body.channels.find((x: { channel: string }) => x.channel === "email");
    expect(email).toMatchObject({ effective: 1, lock: "connect_mailbox" });
  });

  it("a Gmail server error is recorded as unconfirmed, never resent", async () => {
    const { id } = await approvedApplication();
    google.gmailStatus = 503;
    expect(await sendApplication(id, later())).toBe("unconfirmed");
    expect(await sendApplication(id, later())).toBe("skipped");
    expect(google.sentRaw).toHaveLength(1);
  });
});

describe("MIME", () => {
  const pdf = Buffer.from("%PDF-1.4 test");
  it("encodes non-ASCII headers and blocks header injection", () => {
    const mime = buildMime({
      fromName: "Dilnoza Karimova",
      from: "d@example.com",
      to: "hr@example.com",
      subject: "Rezyume: Buxgalter\r\nBcc: evil@example.com",
      text: "Assalomu alaykum!\nRezyumem ilovada.",
      attachments: [{ filename: "CV.pdf", contentType: "application/pdf", data: pdf }],
    });
    expect(mime).not.toMatch(/^Bcc:/m);
    expect(mime).toContain("Subject: Rezyume: Buxgalter Bcc: evil@example.com");
    const cyr = buildMime({ from: "d@example.com", to: "hr@example.com", subject: "Резюме — бухгалтер", text: "Здравствуйте" });
    expect(cyr).toContain(`Subject: =?UTF-8?B?${Buffer.from("Резюме — бухгалтер").toString("base64")}?=`);
    expect(() => buildMime({ from: "d@example.com", to: "a@x.com, b@y.com", subject: "s", text: "t" })).toThrow();
    expect(() => buildMime({ from: "d@example.com", to: "a@x.com\r\nBcc: b@y.com", subject: "s", text: "t" })).toThrow();
  });
});

describe("Google ID token claims", () => {
  const token = (claims: Record<string, unknown>) => ["h", Buffer.from(JSON.stringify(claims)).toString("base64url"), "s"].join(".");
  it("accepts only tokens issued by Google for this client", async () => {
    const { claimsFromIdToken } = await import("../src/modules/connections/google.js");
    const base = { sub: "1", email: "a@gmail.com", email_verified: true };
    expect(claimsFromIdToken(token({ ...base, aud: "g-client", iss: "https://accounts.google.com" }))?.sub).toBe("1");
    expect(claimsFromIdToken(token({ ...base, aud: "g-client", iss: "accounts.google.com" }))?.sub).toBe("1");
    expect(claimsFromIdToken(token({ ...base, iss: "https://accounts.google.com" }))).toBeNull();
    expect(claimsFromIdToken(token({ ...base, aud: "other-client", iss: "https://accounts.google.com" }))).toBeNull();
    expect(claimsFromIdToken(token({ ...base, aud: "g-client" }))).toBeNull();
    expect(claimsFromIdToken(token({ ...base, aud: "g-client", iss: "https://evil.example" }))).toBeNull();
  });
});
