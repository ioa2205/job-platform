import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { sqlClient } from "../src/db/client.js";
import { buildServer } from "../src/http/server.js";
import { stopQueue } from "../src/jobs/queue.js";
import { Client, resetDb } from "./helpers.js";

const onActivity = vi.fn();
const onRequestComplete = vi.fn();
let app: Awaited<ReturnType<typeof buildServer>>;
beforeAll(async () => {
  app = await buildServer({ onActivity, onRequestComplete });
  await app.ready();
});
beforeEach(async () => {
  await resetDb();
  onActivity.mockClear();
  onRequestComplete.mockClear();
});
afterAll(async () => {
  await app.close();
  await stopQueue();
  await sqlClient.end();
});

async function candidate() {
  const client = new Client(app);
  const registered = await client.req("POST", "/api/v1/auth/register", {
    email: "serverless@example.com",
    password: "SecureCandidate123!",
    displayName: "Idle Candidate",
  });
  expect(registered.status).toBe(201);
  onActivity.mockClear();
  return client;
}

describe("activity boundary", () => {
  it("never starts workers for public jobs, public analytics, health or anonymous authentication failures", async () => {
    const client = new Client(app);
    expect((await client.req("GET", "/api/v1/public/jobs")).status).toBe(200);
    expect((await client.req("GET", "/health/live")).status).toBe(200);
    expect((await client.req("GET", "/health/ready")).status).toBe(200);
    expect((await client.req("GET", "/api/v1/profile")).status).toBe(401);
    expect(
      (
        await client.req("POST", "/api/v1/analytics/page-view", {
          id: crypto.randomUUID(),
          sessionId: crypto.randomUUID(),
          page: "home",
        })
      ).status,
    ).toBe(202);
    expect(onActivity).not.toHaveBeenCalled();
    expect(onRequestComplete).toHaveBeenCalledTimes(3);
  });

  it("resumes workers after a successful signed-in request", async () => {
    const client = await candidate();
    expect((await client.req("GET", "/api/v1/profile")).status).toBe(200);
    expect(onActivity).toHaveBeenCalledTimes(1);
  });

  it("excludes probes, public jobs, invalid requests and unknown routes even with a valid cookie", async () => {
    const client = await candidate();
    expect((await client.req("GET", "/api/v1/public/jobs")).status).toBe(200);
    expect((await client.req("GET", "/health/ready")).status).toBe(200);
    expect((await client.req("GET", "/api/v1/does-not-exist")).status).toBe(404);
    expect((await client.req("POST", "/api/v1/analytics/page-view", {})).status).toBe(400);
    const head = await app.inject({ method: "HEAD", url: "/api/v1/profile", headers: { cookie: client.cookie } });
    expect(head.statusCode).toBe(200);
    expect(onActivity).not.toHaveBeenCalled();
  });
});
