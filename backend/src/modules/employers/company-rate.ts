/**
 * Per-company hourly limits for the writing assistant (HIRING_PLAN.md H2: drafts 20, checks 30, pay hints 60 an hour).
 *
 * The global rate limiter keys requests by account, which cannot express "per company", and keying it by the company
 * id in the URL would let anyone signed in use up another company's allowance before membership is checked. So the
 * count is taken here, inside the handler, after `companyAccess`. It is kept in process memory (one API process
 * serves the app, like the reach counts in `reach.ts`); a restart starts the hour again, which only ever allows a
 * few more requests, and the AI budget caps still bound the cost.
 */
import { ApiError } from "../../http/errors.js";

const HOUR = 3_600_000;
const windows = new Map<string, number[]>();

/** Counts one use of `action` for the company, or answers 429 `rate_limited` when the last hour already had `max`. */
export function takeCompanyQuota(companyId: string, action: string, max: number, now = Date.now()): void {
  const key = `${companyId}:${action}`;
  const recent = (windows.get(key) ?? []).filter((t) => t > now - HOUR);
  if (recent.length >= max) {
    windows.set(key, recent);
    throw new ApiError(429, "rate_limited", "Too many requests. Please wait a moment.");
  }
  recent.push(now);
  windows.set(key, recent);
  // Keep the map small: drop companies with nothing in the last hour now and then.
  if (windows.size > 5000) {
    for (const [k, times] of windows) if (!times.some((t) => t > now - HOUR)) windows.delete(k);
  }
}

/** Tests only. */
export function resetCompanyQuotas(): void {
  windows.clear();
}
