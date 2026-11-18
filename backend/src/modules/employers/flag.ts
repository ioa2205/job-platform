/**
 * EMPLOYER_SIDE (EMPLOYER_ADMIN_PLAN.md 4.7, LAUNCH_PLAN.md L1). Read at call time so tests and a restart pick up a
 * change.
 *
 * - `off`: no employer side at all.
 * - `admins`: an owner preview in production. Admin accounts use the whole employer side; everyone else sees exactly
 *   what `off` shows. Vacancies that companies post are visible to admin accounts only, and nothing is shared publicly
 *   (no public vacancy page, no jobs channel post, no landing showcase).
 * - `on`: open to everyone.
 */
import type { FastifyRequest } from "fastify";
import { eq } from "drizzle-orm";
import { config } from "../../config.js";
import { db } from "../../db/client.js";
import { users } from "../../db/schema.js";
import { ApiError } from "../../http/errors.js";

type Viewer = { role: string } | null | undefined;

/** Whether this person may use the employer side (routes, workspace, companies, the platform channel). */
export function employerSideEnabled(viewer: Viewer): boolean {
  if (config.EMPLOYER_SIDE === "on") return true;
  return config.EMPLOYER_SIDE === "admins" && viewer?.role === "admin";
}

/** The same question when only the account id is at hand (background jobs, channel lists). */
export async function employerSideEnabledFor(userId: string): Promise<boolean> {
  if (config.EMPLOYER_SIDE !== "admins") return config.EMPLOYER_SIDE === "on";
  const row = await db.query.users.findFirst({ where: eq(users.id, userId), columns: { role: true } });
  return employerSideEnabled(row);
}

/**
 * Whether the employer machinery runs at all (`admins` or `on`): the platform sender and channel choice. Who may reach
 * a company's vacancy is decided by vacancy visibility (`employerVacancyLive`), so this never widens access.
 */
export function employerSideRunning(): boolean {
  return config.EMPLOYER_SIDE !== "off";
}

/** Whether company vacancies may be shown to the public: share pages, the jobs channel, the landing showcase. */
export function employerSidePublic(): boolean {
  return config.EMPLOYER_SIDE === "on";
}

/** The same answer as an unknown route, so a disabled employer side is indistinguishable from none at all. */
export function routeNotFound(): ApiError {
  return new ApiError(404, "not_found", "Route not found");
}

/**
 * First hook on every employer route. Runs after the session is read, so in `admins` mode a signed-out visitor and a
 * non-admin get the same 404 as with `off`.
 */
export async function requireEmployerSide(request: FastifyRequest): Promise<void> {
  if (!employerSideEnabled(request.auth?.user)) throw routeNotFound();
}
