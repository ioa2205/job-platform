import createClient, { type Client, type Middleware } from "openapi-fetch";
import { config } from "@/lib/config";
import { ApiError } from "./errors";
import type { paths } from "./schema";

export type ApiClient = Client<paths>;

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * The API refuses state-changing requests without this header. Browsers only send custom headers
 * cross-origin after a CORS preflight, which the API limits to its allowed origins.
 */
const csrfHeader: Middleware = {
  onRequest({ request }) {
    if (!SAFE_METHODS.has(request.method.toUpperCase())) request.headers.set("X-Requested-With", "fetch");
    return request;
  },
};

/**
 * Creates a typed client for /api/v1. Sessions ride on the httpOnly cookie (credentials: "include");
 * the app never sees or stores a token. `fetch` is injectable for tests.
 */
export function createApiClient(options: { baseUrl?: string; fetch?: typeof globalThis.fetch } = {}): ApiClient {
  const client = createClient<paths>({
    baseUrl: options.baseUrl ?? config.apiUrl,
    credentials: "include",
    // Resolved on each call so tests (and polyfills) can replace the global fetch.
    fetch: (request) => (options.fetch ?? globalThis.fetch)(request),
  });
  client.use(csrfHeader);
  return client;
}

export const api = createApiClient();

interface FetchResult<T> {
  data?: T;
  error?: unknown;
  response: Response;
}

/**
 * Awaits an openapi-fetch call and returns its data, or throws ApiError. Use it inside query and
 * mutation functions so TanStack Query sees failures:
 *
 *   queryFn: () => unwrap(api.GET("/api/v1/assistant"))
 */
export async function unwrap<T>(call: Promise<FetchResult<T>>): Promise<T> {
  let result: FetchResult<T>;
  try {
    result = await call;
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === "AbortError") throw cause;
    throw ApiError.network(cause);
  }
  if (result.error !== undefined || !result.response.ok) throw ApiError.fromResponse(result.response, result.error);
  return result.data as T;
}
