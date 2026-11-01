import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDatabaseReadiness, DatabaseWakingError, isTransientConnectionError } from "../src/db/readiness.js";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("request-only database readiness", () => {
  it("recognizes wrapped cold-connection errors without retrying SQL or credential errors", () => {
    expect(
      isTransientConnectionError(new Error("query", { cause: new AggregateError([Object.assign(new Error(), { code: "ETIMEDOUT" })]) })),
    ).toBe(true);
    expect(isTransientConnectionError({ code: "57P03" })).toBe(true);
    expect(isTransientConnectionError({ code: "28P01" })).toBe(false);
    expect(isTransientConnectionError({ code: "42601" })).toBe(false);
    const cycle: { cause?: unknown } = {};
    cycle.cause = cycle;
    expect(isTransientConnectionError(cycle)).toBe(false);
  });

  it("coalesces concurrent cold visitors and only retries their harmless probe", async () => {
    const probe = vi
      .fn()
      .mockRejectedValueOnce({ code: "ETIMEDOUT" })
      .mockRejectedValueOnce({ code: "ECONNREFUSED" })
      .mockResolvedValue(undefined);
    const ready = createDatabaseReadiness(probe);
    const requests = Array.from({ length: 10 }, () => ready());
    expect(new Set(requests).size).toBe(1);
    await vi.advanceTimersByTimeAsync(1500);
    await Promise.all(requests);
    expect(probe).toHaveBeenCalledTimes(3);
  });

  it("uses a short success cache and performs no background polling", async () => {
    const probe = vi.fn().mockResolvedValue(undefined);
    const ready = createDatabaseReadiness(probe);
    await ready();
    await vi.advanceTimersByTimeAsync(3999);
    await ready();
    expect(probe).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await ready();
    expect(probe).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(600_000);
    expect(probe).toHaveBeenCalledTimes(2);
  });

  it("bounds a cold outage and allows the next request to recover", async () => {
    const probe = vi.fn().mockRejectedValue({ code: "ETIMEDOUT" });
    const ready = createDatabaseReadiness(probe);
    const failure = expect(ready()).rejects.toBeInstanceOf(DatabaseWakingError);
    await vi.advanceTimersByTimeAsync(4000);
    await failure;
    expect(probe).toHaveBeenCalledTimes(8);
    probe.mockResolvedValue(undefined);
    await ready();
    expect(probe).toHaveBeenCalledTimes(9);
  });

  it("surfaces permanent configuration errors immediately", async () => {
    const error = Object.assign(new Error("invalid password"), { code: "28P01" });
    const probe = vi.fn().mockRejectedValue(error);
    await expect(createDatabaseReadiness(probe)()).rejects.toBe(error);
    expect(probe).toHaveBeenCalledTimes(1);
  });
});
