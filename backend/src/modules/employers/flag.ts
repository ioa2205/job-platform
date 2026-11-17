/** EMPLOYER_SIDE (EMPLOYER_ADMIN_PLAN.md 4.7). Read at call time so tests and a restart pick up a change. */
import { config } from "../../config.js";
import { ApiError } from "../../http/errors.js";

export function employerSideEnabled(): boolean {
  return config.EMPLOYER_SIDE === "on";
}

/** The same answer as an unknown route, so a disabled employer side is indistinguishable from none at all. */
export function routeNotFound(): ApiError {
  return new ApiError(404, "not_found", "Route not found");
}

export async function requireEmployerSide(): Promise<void> {
  if (!employerSideEnabled()) throw routeNotFound();
}
