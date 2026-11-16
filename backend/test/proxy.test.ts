import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { config } from "../src/config.js";
import type { App } from "../src/http/server.js";
import { newApp } from "./helpers.js";

const SECRET = "s".repeat(40);
let app: App;
beforeAll(async () => {
  app = await newApp();
});
afterEach(() => {
  config.PROXY_SHARED_SECRET = "";
});
afterAll(async () => {
  await app.close();
});

const get = (url: string, headers: Record<string, string> = {}) => app.inject({ method: "GET", url, headers });

describe("API reachable only through the frontend proxy (PROXY_SHARED_SECRET)", () => {
  it("answers everyone when no secret is configured (development)", async () => {
    expect((await get("/api/v1/auth/config")).statusCode).toBe(200);
  });

  it("refuses API requests without the proxy's secret", async () => {
    config.PROXY_SHARED_SECRET = SECRET;
    const direct = await get("/api/v1/auth/config");
    expect(direct.statusCode).toBe(403);
    expect(direct.json().error.code).toBe("direct_access");
    expect((await get("/api/v1/auth/config", { "x-proxy-secret": "wrong" })).statusCode).toBe(403);
    // Percent-encoding the prefix does not get around the check.
    expect((await get("/%61pi/v1/auth/config")).statusCode).not.toBe(200);
    const post = await app.inject({ method: "POST", url: "/telegram/webhook", payload: {} });
    expect([403, 404]).toContain(post.statusCode);
  });

  it("answers requests that carry the secret, and keeps health checks open", async () => {
    config.PROXY_SHARED_SECRET = SECRET;
    expect((await get("/api/v1/auth/config", { "x-proxy-secret": SECRET })).statusCode).toBe(200);
    expect((await get("/health/live")).statusCode).toBe(200);
  });

  it("ignores malformed session cookies without a database lookup", async () => {
    const r = await get("/api/v1/auth/me", { cookie: "ja_session=not-a-real-token" });
    expect(r.statusCode).toBe(401);
  });
});
