import { describe, expect, it, vi } from "vitest";
import { createApiClient, unwrap } from "./client";
import { ApiError } from "./errors";

function fakeFetch(response: () => Response) {
  const calls: Request[] = [];
  const fetch = vi.fn(async (request: Request) => {
    calls.push(request);
    return response();
  });
  return { fetch: fetch as unknown as typeof globalThis.fetch, calls };
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("API client", () => {
  it("sends the CSRF header on state-changing requests only, and always includes cookies", async () => {
    const { fetch, calls } = fakeFetch(() => json(200, { paused: true }));
    const api = createApiClient({ baseUrl: "http://api.test", fetch });

    await api.GET("/api/v1/auth/config");
    await api.POST("/api/v1/assistant/pause", { body: { paused: true } });

    expect(calls[0]!.headers.get("X-Requested-With")).toBeNull();
    expect(calls[1]!.headers.get("X-Requested-With")).toBe("fetch");
    expect(calls.every((request) => request.credentials === "include")).toBe(true);
  });

  it("turns the API's error body into an ApiError with a stable code", async () => {
    const { fetch } = fakeFetch(() => json(429, { error: { code: "rate_limited", message: "Too many" }, requestId: "req-1" }));
    const api = createApiClient({ baseUrl: "http://api.test", fetch });

    const error = await unwrap(api.GET("/api/v1/assistant")).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 429, code: "rate_limited", requestId: "req-1", isClientError: true });
  });

  it("reports network failures as code 'network'", async () => {
    const api = createApiClient({
      baseUrl: "http://api.test",
      fetch: () => Promise.reject(new TypeError("Failed to fetch")),
    });
    const error = await unwrap(api.GET("/api/v1/assistant")).catch((e: unknown) => e);
    expect(error).toMatchObject({ status: 0, code: "network", isNetwork: true });
  });
});
