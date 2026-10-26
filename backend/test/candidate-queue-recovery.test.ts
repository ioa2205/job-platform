import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const runtime = vi.hoisted(() => ({ failAt: null as "start" | "queue" | null, instances: 0, stops: 0, sends: 0 }));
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
    async createQueue() {
      if (runtime.failAt === "queue") {
        runtime.failAt = null;
        throw new Error("queue creation unavailable");
      }
    }
    async stop() {
      runtime.stops++;
    }
    async send() {
      runtime.sends++;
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
});
afterEach(stopQueue);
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
});
