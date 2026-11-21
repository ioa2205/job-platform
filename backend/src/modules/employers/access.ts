/**
 * Access rules for the hiring workspace (EMPLOYER_ADMIN_PLAN.md 4.7 and section 8).
 *
 * - The whole employer API is behind EMPLOYER_SIDE; while it is off every route answers like an unknown route.
 * - A company is reachable only by its members. Not-yours is 404, never 403, so company ids cannot be confirmed.
 * - Writes to a suspended company are refused with `company_suspended`; owner-only actions with `owner_only`.
 */
import { and, eq } from "drizzle-orm";
import type { FastifyRequest } from "fastify";
import { db } from "../../db/client.js";
import { companies, companyMembers, type CompanyRole } from "../../db/schema.js";
import { ApiError } from "../../http/errors.js";
import { currentUser } from "../../http/security.js";

export { employerSideEnabled, requireEmployerSide, routeNotFound } from "./flag.js";

export type Company = typeof companies.$inferSelect;
export type CompanyAccess = { company: Company; role: CompanyRole };

/** Every role. Routes that interviewers may use as well (HIRING_PLAN.md H12): reading their applicants, notes, feedback. */
export const ALL_ROLES: readonly CompanyRole[] = ["owner", "recruiter", "interviewer"];
/** Roles that decide about applicants, write vacancies and act from Telegram. An interviewer does neither (D13). */
export const DECIDING_ROLES: readonly CompanyRole[] = ["owner", "recruiter"];
/** Changes to the company itself: its profile, team, logo and channel. */
export const OWNER_ROLES: readonly CompanyRole[] = ["owner"];

export const isDeciding = (role: CompanyRole) => DECIDING_ROLES.includes(role);

export const companyNotFound = () => new ApiError(404, "not_found", "Company not found");

/** A member whose role does not allow the route. The company exists for them, so this is 403, not 404. */
export const roleNotAllowed = () => new ApiError(403, "role_not_allowed", "Your role in this company doesn't allow this");

/**
 * Which roles a route allows (every employer route says it, HIRING_PLAN.md H12), and whether it changes the company
 * (refused while suspended).
 */
export type AccessOptions = { roles: readonly CompanyRole[]; write?: boolean };

/** The caller's company and role, looked up by company id and membership in one query. */
export async function companyAccess(request: FastifyRequest, companyId: string, options: AccessOptions): Promise<CompanyAccess> {
  const user = currentUser(request);
  const [row] = await db
    .select({ company: companies, role: companyMembers.role })
    .from(companies)
    .innerJoin(companyMembers, and(eq(companyMembers.companyId, companies.id), eq(companyMembers.userId, user.id)))
    .where(eq(companies.id, companyId))
    .limit(1);
  if (!row) throw companyNotFound();
  if (options.write && row.company.suspendedAt) {
    throw new ApiError(403, "company_suspended", "This company is suspended. Changes are not possible.");
  }
  if (!options.roles.includes(row.role)) {
    // Owner-only changes keep their M1 code, so clients can say "Only an owner can do this".
    if (options.roles.every((r) => r === "owner")) {
      throw new ApiError(403, "owner_only", "Only an owner of the company can do this");
    }
    throw roleNotAllowed();
  }
  return row;
}
