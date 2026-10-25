import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildServer } from "../src/http/server.js";
import { sqlClient } from "../src/db/client.js";
import { requestLog } from "../src/logger.js";
let app: Awaited<ReturnType<typeof buildServer>>;
beforeAll(async () => {
  app = await buildServer();
  await app.ready();
});
afterAll(async () => {
  await app.close();
  await sqlClient.end();
});
describe("database-free HTTP contract", () => {
  it("keeps raw search text, credentials and request bodies out of request logs", () => {
    const request = {
      method: "GET",
      url: "/api/v1/feed?q=private-query&token=secret-code",
      headers: { authorization: "secret-header" },
      body: "private-cv",
    };
    const logged = JSON.stringify(requestLog(request));
    expect(logged).toContain("/api/v1/feed");
    expect(logged).not.toMatch(/private|secret|token|authorization/);
  });
  it("exports real schemas and discloses channel limits without credentials", async () => {
    const r = await app.inject({ url: "/api/v1/capabilities" });
    expect(r.statusCode).toBe(200);
    const body = r.json();
    expect(body.channels.find((c: any) => c.channel === "form").capability).toBe("handoff");
    expect(body.dataUse.legalReview).toBe("unverified");
    expect(r.body).not.toMatch(/client_secret|refreshToken|apiKey/);
    const schema = app.swagger();
    expect(schema.paths).toHaveProperty("/api/v1/daily-plan");
    expect(schema.paths).toHaveProperty("/api/v1/saved-searches");
  });
  it("denies anonymous private reads before touching a database", async () => {
    for (const url of ["/api/v1/feed?tab=explore", "/api/v1/saved-searches", "/api/v1/daily-plan", "/api/v1/discovery/draft"])
      expect((await app.inject({ url })).statusCode).toBe(401);
  });
  it("rejects raw analytics text and ignores anonymous metrics", async () => {
    const request = {
      method: "POST" as const,
      url: "/api/v1/analytics/feature",
      headers: { origin: "http://localhost:5173", "x-requested-with": "fetch" },
    };
    expect((await app.inject({ ...request, payload: { type: "setup_started", query: "raw private text" } })).statusCode).toBe(400);
    expect((await app.inject({ ...request, payload: { type: "setup_started" } })).json().accepted).toBe(false);
  });
});
