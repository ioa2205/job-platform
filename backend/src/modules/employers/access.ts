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

/** Roles that may decide about applicants and write drafts. H12 adds an interviewer, who may do neither. */
export const DECIDING_ROLES: readonly CompanyRole[] = ["owner", "recruiter"];

export const companyNotFound = () => new ApiError(404, "not_found", "Company not found");

/** The caller's company and role, looked up by company id and membership in one query. */
export async function companyAccess(
  request: FastifyRequest,
  companyId: string,
  options: { write?: boolean; owner?: boolean } = {},
): Promise<CompanyAccess> {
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
  if (options.owner && row.role !== "owner") throw new ApiError(403, "owner_only", "Only an owner of the company can do this");
  return row;
}
