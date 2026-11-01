/** Cold connection recovery runs before request handlers, never by replaying a business query. */
export class DatabaseWakingError extends Error {
  constructor(cause: unknown) {
    super("The database is starting. Please retry shortly.", { cause });
    this.name = "DatabaseWakingError";
  }
}

const TRANSIENT = new Set([
  "ETIMEDOUT",
  "ECONNREFUSED",
  "ECONNRESET",
  "ENETUNREACH",
  "EHOSTUNREACH",
  "EPIPE",
  "CONNECT_TIMEOUT",
  "CONNECTION_CLOSED",
  "CONNECTION_ENDED",
  "CONNECTION_DESTROYED",
  "57P03",
]);

export function isTransientConnectionError(error: unknown, seen = new Set<unknown>()): boolean {
  if (!error || typeof error !== "object" || seen.has(error) || seen.size >= 12) return false;
  seen.add(error);
  const value = error as { code?: unknown; cause?: unknown; errors?: unknown[] };
  if (typeof value.code === "string" && TRANSIENT.has(value.code)) return true;
  if (isTransientConnectionError(value.cause, seen)) return true;
  return Array.isArray(value.errors) && value.errors.some((item) => isTransientConnectionError(item, seen));
}

export function createDatabaseReadiness(probe: () => PromiseLike<unknown>) {
  let readyUntil = 0;
  let pending: Promise<void> | undefined;
  return function ensureReady(): Promise<void> {
    if (Date.now() < readyUntil) return Promise.resolve();
    pending ??= (async () => {
      const deadline = Date.now() + 4000;
      let lastError: unknown;
      for (let attempt = 0; attempt < 9; attempt++) {
        if (attempt > 0 && Date.now() >= deadline) break;
        try {
          await probe();
          // Shorter than the application's five-second idle connection timeout.
          readyUntil = Date.now() + 4000;
          return;
        } catch (error) {
          if (!isTransientConnectionError(error)) throw error;
          lastError = error;
          const remaining = deadline - Date.now();
          if (remaining <= 0) break;
          await new Promise((done) => setTimeout(done, Math.min(500, remaining)));
        }
      }
      throw new DatabaseWakingError(lastError);
    })().finally(() => {
      pending = undefined;
    });
    return pending;
  };
}
