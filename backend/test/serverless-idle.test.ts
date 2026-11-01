import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createIdleWorkers } from "../src/jobs/idle.js";

function gate() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => (resolve = done));
  return { promise, resolve };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("visitor-driven workers", () => {
  it("closes producer-only queues after passive or failed requests without starting collection", async () => {
    const onIdle = vi.fn().mockResolvedValue(undefined);
    const start = vi.fn();
    const idle = createIdleWorkers({ idleMs: 1000, start, onIdle, onError: vi.fn() });
    idle.observe();
    await vi.advanceTimersByTimeAsync(1000);
    expect(onIdle).toHaveBeenCalledTimes(1);
    expect(start).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(onIdle).toHaveBeenCalledTimes(1);
    await idle.close();
  });

  it("does not extend active background work for passive landing reads", async () => {
    const stop = vi.fn().mockResolvedValue(undefined);
    const idle = createIdleWorkers({ idleMs: 1000, start: async () => stop, onError: vi.fn() });
    idle.touch();
    await vi.advanceTimersByTimeAsync(900);
    idle.observe();
    await vi.advanceTimersByTimeAsync(100);
    expect(stop).toHaveBeenCalledTimes(1);
    await idle.close();
  });

  it("does no boot work, extends activity, pauses once and resumes on another visit", async () => {
    const stop = vi.fn().mockResolvedValue(undefined);
    const start = vi.fn().mockResolvedValue(stop);
    const idle = createIdleWorkers({ idleMs: 60_000, start, onError: vi.fn() });
    await vi.advanceTimersByTimeAsync(600_000);
    expect(start).not.toHaveBeenCalled();
    idle.touch();
    idle.touch();
    await vi.advanceTimersByTimeAsync(59_000);
    expect(start).toHaveBeenCalledTimes(1);
    idle.touch();
    await vi.advanceTimersByTimeAsync(59_000);
    expect(stop).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    expect(stop).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(600_000);
    expect(start).toHaveBeenCalledTimes(1);
    idle.touch();
    await vi.advanceTimersByTimeAsync(0);
    expect(start).toHaveBeenCalledTimes(2);
    await idle.close();
  });

  it("serializes a new visit with an in-flight drain without blocking the caller", async () => {
    const drain = gate();
    const stop = vi.fn().mockReturnValueOnce(drain.promise).mockResolvedValue(undefined);
    const start = vi.fn().mockResolvedValue(stop);
    const idle = createIdleWorkers({ idleMs: 1000, start, onError: vi.fn() });
    idle.touch();
    await vi.advanceTimersByTimeAsync(1000);
    expect(stop).toHaveBeenCalledTimes(1);
    expect(idle.touch()).toBeUndefined();
    await vi.advanceTimersByTimeAsync(0);
    expect(start).toHaveBeenCalledTimes(1);
    drain.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(start).toHaveBeenCalledTimes(2);
    await idle.close();
  });

  it("drains a slow startup if the visitor left before it finished", async () => {
    const opening = gate();
    const stop = vi.fn().mockResolvedValue(undefined);
    const idle = createIdleWorkers({
      idleMs: 1000,
      start: async () => {
        await opening.promise;
        return stop;
      },
      onError: vi.fn(),
    });
    idle.touch();
    await vi.advanceTimersByTimeAsync(1000);
    opening.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(stop).toHaveBeenCalledTimes(1);
    await idle.close();
  });

  it("does not automatically retry a failed startup and allows the next visit to retry", async () => {
    const onError = vi.fn();
    const stop = vi.fn().mockResolvedValue(undefined);
    const start = vi.fn().mockRejectedValueOnce(new Error("temporarily unavailable")).mockResolvedValue(stop);
    const idle = createIdleWorkers({ idleMs: 1000, start, onError });
    idle.touch();
    await vi.advanceTimersByTimeAsync(3000);
    expect(start).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledTimes(1);
    idle.touch();
    await vi.advanceTimersByTimeAsync(0);
    expect(start).toHaveBeenCalledTimes(2);
    await idle.close();
  });

  it("waits for startup on shutdown and ignores later activity", async () => {
    const opening = gate();
    const stop = vi.fn().mockResolvedValue(undefined);
    const start = vi.fn(async () => {
      await opening.promise;
      return stop;
    });
    const idle = createIdleWorkers({ idleMs: 1000, start, onError: vi.fn() });
    idle.touch();
    await vi.advanceTimersByTimeAsync(0);
    const closing = idle.close();
    idle.touch();
    opening.resolve();
    await closing;
    await vi.advanceTimersByTimeAsync(3000);
    expect(start).toHaveBeenCalledTimes(1);
    expect(stop).toHaveBeenCalledTimes(1);
  });
});
