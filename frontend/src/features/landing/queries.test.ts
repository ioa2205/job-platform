import { describe, expect, it } from "vitest";
import { ApiError } from "@/api/errors";
import { retryDatabaseWake } from "./queries";

describe("public jobs cold-wake retry", () => {
  it("retries the explicit pre-handler wake response just once", () => {
    const waking = new ApiError(503, "database_waking", "starting");
    expect(retryDatabaseWake(0, waking)).toBe(true);
    expect(retryDatabaseWake(1, waking)).toBe(false);
    expect(retryDatabaseWake(2, waking)).toBe(false);
  });
  it("retains no automatic retry for unrelated failures or cancelled requests", () => {
    for (const error of [
      new ApiError(500, "internal", "error"),
      new ApiError(503, "internal", "error"),
      new ApiError(401, "unauthorized", "error"),
      ApiError.network(new Error()),
      new DOMException("aborted", "AbortError"),
    ])
      expect(retryDatabaseWake(0, error)).toBe(false);
  });
});
