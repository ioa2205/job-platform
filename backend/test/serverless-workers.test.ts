import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as Queue from "../src/jobs/queue.js";
const runtime = vi.hoisted(() => ({
  work: vi.fn().mockResolvedValue("worker"),
  offWork: vi.fn().mockResolvedValue(undefined),
  schedule: vi.fn().mockResolvedValue(undefined),
  stop: vi.fn().mockResolvedValue(undefined),
  enqueue: vi.fn().mockResolvedValue("job"),
}));
vi.mock("../src/jobs/queue.js", async (original) => ({
  ...(await original<typeof Queue>()),
  getQueue: async () => ({ work: runtime.work, offWork: runtime.offWork, schedule: runtime.schedule }),
  stopQueue: runtime.stop,
  enqueue: runtime.enqueue,
}));
import { startWorkers } from "../src/jobs/workers.js";

beforeEach(() => {
  for (const mock of Object.values(runtime)) mock.mockReset().mockResolvedValue(undefined);
});

describe("worker suspension", () => {
  it("stops all fetchers and drains an active job before closing the queue", async () => {
    let finish!: () => void;
    const active = new Promise<void>((done) => (finish = done));
    runtime.offWork.mockReturnValueOnce(active);
    const stop = await startWorkers();
    expect(runtime.enqueue).not.toHaveBeenCalled();
    const stopping = stop();
    const registered = runtime.work.mock.calls.map(([name]) => name);
    expect(registered.length).toBeGreaterThan(10);
    expect(runtime.offWork.mock.calls).toEqual(registered.map((name) => [name, { wait: true }]));
    expect(runtime.stop).not.toHaveBeenCalled();
    finish();
    await stopping;
    expect(runtime.stop).toHaveBeenCalledTimes(1);
  });

  it("checks only due sources, pending catalogue refreshes, employer posting expiry, waiting reviews, morning briefs, weekly reports and company signals on visitor resume", async () => {
    const stop = await startWorkers({ catchUp: true });
    expect(runtime.enqueue.mock.calls).toEqual([
      ["collect-due-sources", {}, { singletonKey: "visitor-resume", singletonSeconds: 60 }],
      ["refresh-catalogues", {}, { singletonKey: "visitor-resume", singletonSeconds: 60 }],
      // A sleeping service misses the 09:00 cron, so expired postings are closed when it wakes (at most hourly).
      ["employer-maintenance", {}, { singletonKey: "visitor-resume", singletonSeconds: 3600 }],
      // Applicant reviews that waited for the 00:10 UTC allowance are queued again on wake (HIRING_PLAN.md H3).
      ["retry-reviews", {}, { singletonKey: "visitor-resume", singletonSeconds: 3600 }],
      // Morning briefs missed while asleep are sent within their 3-hour catch-up (HIRING_PLAN.md H5).
      ["employer-briefs", {}, { singletonKey: "visitor-resume", singletonSeconds: 600 }],
      // A weekly report missed while asleep is made within its 48-hour catch-up (HIRING_PLAN.md H8).
      ["employer-weekly-reports", {}, { singletonKey: "visitor-resume", singletonSeconds: 3600 }],
      // The admin's daily signals about companies, made on waking when the 06:00 run was missed (HIRING_PLAN.md H13).
      ["company-signals", {}, { singletonKey: "visitor-resume", singletonSeconds: 3600 }],
    ]);
    await stop();
  });

  it("cleans up a partially registered worker set when startup fails", async () => {
    runtime.work.mockRejectedValueOnce(new Error("registration failed"));
    await expect(startWorkers()).rejects.toThrow("registration failed");
    expect(runtime.offWork).toHaveBeenCalledWith("collect-due-sources", { wait: true });
    expect(runtime.stop).toHaveBeenCalledTimes(1);
  });
});
