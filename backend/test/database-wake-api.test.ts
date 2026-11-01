import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db, sqlClient } from "../src/db/client.js";
import { users } from "../src/db/schema.js";
import { DatabaseWakingError } from "../src/db/readiness.js";
import { buildServer } from "../src/http/server.js";
import { stopQueue } from "../src/jobs/queue.js";
import { Client, resetDb } from "./helpers.js";

const databaseReady = vi.fn().mockResolvedValue(undefined);
const onActivity = vi.fn();
let app: Awaited<ReturnType<typeof buildServer>>;
beforeAll(async () => {
  app = await buildServer({ databaseReady, onActivity });
  await app.ready();
});
beforeEach(async () => {
  await resetDb();
  databaseReady.mockReset().mockResolvedValue(undefined);
  onActivity.mockClear();
});
afterAll(async () => {
  await app.close();
  await stopQueue();
  await sqlClient.end();
});
const candidate = { email: "wake-api@example.com", password: "a-strong-passphrase-42", displayName: "Wake Candidate" };
const waking = () => new DatabaseWakingError({ code: "ETIMEDOUT" });

describe("cold readiness before auth and side effects", () => {
  it("does not lose a saved session while the database wakes", async () => {
    const client = new Client(app);
    const registered = await client.req("POST", "/api/v1/auth/register", candidate);
    expect(registered.status).toBe(201);
    const cookie = client.cookie;
    onActivity.mockClear();
    databaseReady.mockRejectedValueOnce(waking());
    const cold = await client.req("GET", "/api/v1/auth/me");
    expect(cold.status).toBe(503);
    expect(cold.body.error.code).toBe("database_waking");
    expect(cold.headers["retry-after"]).toBe("1");
    expect(cold.headers["set-cookie"]).toBeUndefined();
    expect(client.cookie).toBe(cookie);
    expect(onActivity).not.toHaveBeenCalled();
    const warm = await client.req("GET", "/api/v1/auth/me");
    expect(warm.status).toBe(200);
    expect(warm.body.user.id).toBe(registered.body.user.id);
    expect(onActivity).toHaveBeenCalledTimes(1);
  });

  it("rejects before a write handler and never replays the user action", async () => {
    const client = new Client(app);
    databaseReady.mockRejectedValueOnce(waking());
    expect((await client.req("POST", "/api/v1/auth/register", candidate)).status).toBe(503);
    expect(await db.select().from(users).where(eq(users.email, candidate.email))).toHaveLength(0);
    expect((await client.req("POST", "/api/v1/auth/register", candidate)).status).toBe(201);
    expect(await db.select().from(users).where(eq(users.email, candidate.email))).toHaveLength(1);
  });

  it("keeps liveness and preflight independent of the sleeping database", async () => {
    databaseReady.mockRejectedValue(waking());
    const client = new Client(app);
    expect((await client.req("GET", "/health/live")).status).toBe(200);
    expect(
      (
        await app.inject({
          method: "OPTIONS",
          url: "/api/v1/public/jobs",
          headers: { origin: "http://localhost:5173", "access-control-request-method": "GET" },
        })
      ).statusCode,
    ).toBe(204);
    expect(databaseReady).not.toHaveBeenCalled();
    expect((await client.req("GET", "/api/v1/public/jobs")).status).toBe(503);
  });
});
