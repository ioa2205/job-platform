/** Error body the API returns for every failure: { error: { code, message, details? }, requestId }. */
interface ApiErrorBody {
  error?: { code?: unknown; message?: unknown; details?: unknown };
  requestId?: unknown;
}

/**
 * A failed API call. `code` is stable and is what the interface translates; `message` is the API's English
 * text, for logs only. Network failures use status 0 and code "network".
 */
export class ApiError extends Error {
  override readonly name = "ApiError";

  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly requestId?: string,
    readonly details?: unknown,
  ) {
    super(message);
  }

  get isNetwork(): boolean {
    return this.status === 0;
  }

  /** The request itself was wrong or not allowed; retrying the same request will not help. */
  get isClientError(): boolean {
    return this.status >= 400 && this.status < 500;
  }

  static fromResponse(response: Response, body: unknown): ApiError {
    const parsed = (body && typeof body === "object" ? body : {}) as ApiErrorBody;
    const code = typeof parsed.error?.code === "string" ? parsed.error.code : response.status >= 500 ? "internal" : "unknown";
    const message = typeof parsed.error?.message === "string" ? parsed.error.message : response.statusText || "Request failed";
    const requestId = typeof parsed.requestId === "string" ? parsed.requestId : undefined;
    return new ApiError(response.status, code, message, requestId, parsed.error?.details);
  }

  static network(cause: unknown): ApiError {
    const error = new ApiError(0, "network", "Could not reach the server");
    error.cause = cause;
    return error;
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}
