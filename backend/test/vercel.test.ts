import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const SECRET = "generated-cron-secret-0123456789abcdef";
const runtime = vi.hoisted(() => ({
  background: [] as Promise<unknown>[],
  collected: 0,
  refreshed: [] as string[],
  failures: 0,
  blobs: new Map<string, Buffer>(),
}));
vi.hoisted(() => {
  process.env.SERVERLESS = "true";
  process.env.STORAGE = "vercel-blob";
  process.env.PROCESS_ROLES = "api";
  process.env.CRON_SECRET = "generated-cron-secret-0123456789abcdef";
});
vi.mock("@vercel/functions", () => ({ waitUntil: (work: Promise<unknown>) => void runtime.background.push(work) }));
vi.mock("@vercel/blob", () => ({
  put: async (key: string, data: Buffer, options: { access: string }) => {
    if (options.access !== "private") throw new Error("CVs must be private");
    runtime.blobs.set(key, data);
  },
  get: async (key: string) =>
    runtime.blobs.has(key) ? { statusCode: 200, stream: new Blob([new Uint8Array(runtime.blobs.get(key)!)]).stream() } : null,
  del: async (key: string) => void runtime.blobs.delete(key),
}));
vi.mock("../src/modules/sources/collector.js", async (original) => ({
  ...(await original<object>()),
  collectDueSources: async () => void runtime.collected++,
}));
vi.mock("../src/modules/matching/catalogue.js", async (original) => ({
  ...(await original<object>()),
  refreshCatalogue: async (userId: string) => {
    if (runtime.failures-- > 0) throw new Error("temporary");
    runtime.refreshed.push(userId);
  },
}));

const { default: handler, apiPath } = await import("../src/vercel.js");
const { runBurst, queueDueWork, stopQueue } = await import("../src/jobs/burst.js");
const { enqueue, getQueue } = await import("../src/jobs/queue.js");
const { sqlClient } = await import("../src/db/client.js");
const { deleteFile, getFile, putFile } = await import("../src/lib/storage.js");

let server: Server;
let base: string;
const settled = async () => {
  while (runtime.background.length) await Promise.all(runtime.background.splice(0));
};

beforeAll(async () => {
  server = createServer((req, res) => void handler(req, res));
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
beforeEach(async () => {
  await getQueue();
  await sqlClient`delete from pgboss.job`;
  await stopQueue();
  runtime.collected = 0;
  runtime.refreshed = [];
  runtime.failures = 0;
});
afterAll(async () => {
  await settled();
  await new Promise((done) => server.close(done));
  await stopQueue();
  await sqlClient.end();
});

describe("Vercel function", () => {
  it("answers API requests through the handler and leaves no work behind", async () => {
    const live = await fetch(`${base}/health/live`);
    expect([live.status, await live.json()]).toEqual([200, { status: "ok" }]);
    expect((await fetch(`${base}/api/v1/profile`)).status).toBe(401);
    await settled();
    expect(runtime.collected).toBe(0);
  });

  it("runs a job queued by a request once the answer is out", async () => {
    const userId = randomUUID();
    await enqueue("match-user", { userId });
    await fetch(`${base}/health/live`);
    await settled();
    expect(runtime.refreshed).toEqual([userId]);
    const [job] = await sqlClient`select state from pgboss.job where name = 'match-user'`;
    expect(job?.state).toBe("completed");
  });

  it("lets only Vercel's scheduler run due work, without starting paid collection", async () => {
    expect((await fetch(`${base}/api/cron/morning`)).status).toBe(401);
    expect((await fetch(`${base}/api/cron/morning`, { headers: { authorization: "Bearer wrong" } })).status).toBe(401);
    await settled();
    expect(await sqlClient`select 1 from pgboss.job`).toHaveLength(0);

    expect((await fetch(`${base}/api/cron/morning`, { headers: { authorization: `Bearer ${SECRET}` } })).status).toBe(202);
    await settled();
    const names = (await sqlClient`select name from pgboss.job where state = 'completed'`).map((r) => r.name);
    expect(names).toEqual(expect.arrayContaining(["send-digests", "interview-reminders", "expire-vacancies"]));
    expect(names).not.toContain("collect-due-sources");
    expect(runtime.collected).toBe(0);
  });

  it("maps shared pages to the API's preview tags and leaves other addresses alone", () => {
    const id = randomUUID();
    expect(apiPath(`/v/${id}`)).toBe(`/api/v1/public/share/v/${id}`);
    expect(apiPath("/c/acme-uz/?utm=1")).toBe("/api/v1/public/share/c/acme-uz?utm=1");
    for (const url of ["/api/v1/feed?next=/", `/v/${id}/apply`, "/c/../api", "/"]) expect(apiPath(url)).toBe(url);
  });
});

describe("job bursts", () => {
  it("queues each scheduled job once per slot and starts collection only for visitors", async () => {
    // Monday 14:00 in Tashkent: the weekly report is due.
    const now = new Date("2026-12-21T09:00:00Z");
    await queueDueWork({ collect: true, now });
    await queueDueWork({ collect: true, now });
    const rows = await sqlClient`select name, count(*)::int as n from pgboss.job group by name`;
    expect(rows.every((r) => r.n === 1)).toBe(true);
    expect(rows.map((r) => r.name)).toEqual(expect.arrayContaining(["collect-due-sources", "weekly-reports", "follow-ups"]));
  });

  it("skips the weekly report on other days and follow-ups before 11:00", async () => {
    await queueDueWork({ collect: false, now: new Date("2026-12-22T04:00:00Z") });
    const names = (await sqlClient`select name from pgboss.job`).map((r) => r.name);
    expect(names).not.toContain("weekly-reports");
    expect(names).not.toContain("follow-ups");
  });

  it("returns a failed job to its queue for a later retry", async () => {
    runtime.failures = 1;
    await enqueue("match-user", { userId: randomUUID() });
    expect(await runBurst(Date.now() + 2000)).toBe(1);
    const [job] = await sqlClient`select state, start_after > now() as later from pgboss.job`;
    expect(job).toEqual({ state: "retry", later: true });
  });

  it("waits for a job that becomes due in time and leaves a later one queued", async () => {
    const [soon, later] = [randomUUID(), randomUUID()];
    await enqueue("match-user", { userId: soon }, { startAfter: new Date(Date.now() + 1500) });
    await enqueue("match-user", { userId: later }, { startAfter: 3600 });
    await runBurst(Date.now() + 6000);
    expect(runtime.refreshed).toEqual([soon]);
  });
});

describe("Vercel Blob storage", () => {
  it("stores only encrypted bytes, reads them back and deletes them", async () => {
    const key = await putFile(Buffer.from("generated CV text"));
    expect(runtime.blobs.get(key)!.includes("generated CV text")).toBe(false);
    expect((await getFile(key)).toString()).toBe("generated CV text");
    await expect(getFile("../etc/passwd")).rejects.toThrow("Invalid storage key");
    await deleteFile(key);
    await expect(getFile(key)).rejects.toThrow("not found");
  });
});
