import { isApiError } from "@/api/errors";

/** Retry only the API's explicit pre-handler wake response. Never retry arbitrary failures. */
export function retryDatabaseWake(failureCount: number, error: unknown): boolean {
  return failureCount < 1 && isApiError(error) && error.status === 503 && error.code === "database_waking";
}
