/** Errors that are safe to show to API clients. Anything else becomes a generic 500. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export const notFound = (what = "Resource") => new ApiError(404, "not_found", `${what} not found`);
export const badRequest = (message: string, code = "bad_request") => new ApiError(400, code, message);
export const forbidden = (message = "You do not have access to this") => new ApiError(403, "forbidden", message);
export const unauthorized = (message = "Please sign in") => new ApiError(401, "unauthorized", message);
