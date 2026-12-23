import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const runtime = vi.hoisted(() => ({
  failAt: null as "start" | "queue" | null,
  instances: 0,
  stops: 0,
  sends: 0,
  sending: null as Promise<void> | null,
  stopping: null as Promise<void> | null,
}));
vi.mock("pg-boss", () => ({
  PgBoss: class {
    constructor() {
      runtime.instances++;
    }
    on() {}
    async start() {
      if (runtime.failAt === "start") {
        runtime.failAt = null;
        throw new Error("startup unavailable");
      }
    }
    async getQueues() {
      return [];
    }
    async createQueue() {
      if (runtime.failAt === "queue") {
        runtime.failAt = null;
        throw new Error("queue creation unavailable");
      }
    }
    async stop() {
      runtime.stops++;
      await runtime.stopping;
    }
    async send() {
      runtime.sends++;
      await runtime.sending;
      return "generated-job";
    }
  },
}));
import { enqueue, getQueue, stopQueue } from "../src/jobs/queue.js";
beforeEach(() => {
  runtime.failAt = null;
  runtime.instances = 0;
  runtime.stops = 0;
  runtime.sends = 0;
  runtime.sending = null;
  runtime.stopping = null;
});
const releases: Array<() => void> = [];
afterEach(async () => {
  for (const release of releases.splice(0)) release();
  await stopQueue();
});

function gate() {
  let release!: () => void;
  const promise = new Promise<void>((done) => (release = done));
  releases.push(release);
  return { promise, release };
}
describe("queue startup recovery without a database", () => {
  it("disposes failed startup and allows the next producer to reconnect", async () => {
    runtime.failAt = "start";
    await expect(getQueue()).rejects.toThrow("startup unavailable");
    expect(runtime.stops).toBe(1);
    const queue = await getQueue();
    expect(await getQueue()).toBe(queue);
    expect(await enqueue("match-user", { userId: "generated-candidate" })).toBe("generated-job");
    expect(runtime.instances).toBe(2);
    expect(runtime.sends).toBe(1);
  });
  it("cleans up partially initialized queues before retrying", async () => {
    runtime.failAt = "queue";
    await expect(getQueue()).rejects.toThrow("queue creation unavailable");
    expect(runtime.stops).toBe(1);
    expect(await enqueue("refresh-catalogues", {})).toBe("generated-job");
    expect(runtime.instances).toBe(2);
    expect(runtime.sends).toBe(1);
  });
  it("finishes an in-flight producer before closing and reconnects later producers after the stop", async () => {
    const send = gate(),
      stop = gate();
    runtime.sending = send.promise;
    runtime.stopping = stop.promise;
    const first = enqueue("match-user", { userId: "first" });
    await vi.waitFor(() => expect(runtime.sends).toBe(1));
    const closing = stopQueue();
    const second = enqueue("match-user", { userId: "second" });
    expect(runtime.instances).toBe(1);
    expect(runtime.stops).toBe(0);
    send.release();
    await first;
    await vi.waitFor(() => expect(runtime.stops).toBe(1));
    expect(runtime.instances).toBe(1);
    expect(runtime.sends).toBe(1);
    stop.release();
    await closing;
    expect(await second).toBe("generated-job");
    expect(runtime.instances).toBe(2);
    expect(runtime.sends).toBe(2);
  });
});
