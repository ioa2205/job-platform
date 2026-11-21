/**
 * Claiming collected vacancies under /api/v1/employer/companies/:companyId (EMPLOYER_ADMIN_PLAN.md M8). Registered
 * inside `employerRoutes`, so the EMPLOYER_SIDE flag and sign-in come first; membership is checked with
 * `companyAccess`, then the company must be verified and not suspended (403).
 */
import { sql } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { db } from "../../db/client.js";
import { currentUser } from "../../http/security.js";
import { companyAccess, DECIDING_ROLES } from "./access.js";
import { claimableVacancies, claimVacancy, refuseUnlessCanClaim } from "./claims.js";
import { postingOut, PostingOut } from "./posting-routes.js";

const CompanyParams = z.object({ companyId: z.uuid() });

/** What the employer needs to recognise their own vacancy. Never the candidates who saw or saved it. */
const ClaimableOut = z.object({
  vacancyId: z.uuid(),
  title: z.string(),
  company: z.string().nullable(),
  city: z.string().nullable(),
  workFormat: z.enum(["office", "remote", "hybrid"]).nullable(),
  salaryMin: z.number().nullable(),
  salaryMax: z.number().nullable(),
  salaryCurrency: z.string().nullable(),
  salaryPeriod: z.string().nullable(),
  salaryNegotiable: z.boolean(),
  firstSeenAt: z.string(),
  // Where it was collected, and which of the members' contacts proves it is theirs.
  sources: z.array(z.enum(["telegram_channel", "hh"])),
  proof: z.enum(["telegram", "phone"]),
});

export const claimRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    "/companies/:companyId/claimable",
    {
      config: { rateLimit: { max: 60, timeWindow: "1 minute" } },
      schema: {
        tags: ["employer"],
        description:
          "Up to 50 collected vacancies, newest first, that name a member's Telegram username (members who signed in " +
          "with Telegram) or verified phone among their contacts. Only for a verified company that is not suspended " +
          "(company_not_verified, company_suspended).",
        params: CompanyParams,
        response: { 200: z.object({ items: z.array(ClaimableOut) }) },
      },
    },
    async (request) => {
      const { company } = await companyAccess(request, request.params.companyId, { roles: DECIDING_ROLES });
      refuseUnlessCanClaim(company);
      const found = await claimableVacancies(company);
      const kinds = await sourceKinds(found.map((f) => f.vacancy.id));
      return {
        items: found.map(({ vacancy: v, proof }) => ({
          vacancyId: v.id,
          title: v.title,
          company: v.company,
          city: v.city,
          workFormat: v.workFormat,
          salaryMin: v.salaryMin,
          salaryMax: v.salaryMax,
          salaryCurrency: v.salaryCurrency,
          salaryPeriod: v.salaryPeriod,
          salaryNegotiable: v.salaryNegotiable,
          firstSeenAt: v.firstSeenAt.toISOString(),
          sources: kinds.get(v.id) ?? [],
          proof,
        })),
      };
    },
  );

  app.post(
    "/companies/:companyId/claims",
    {
      config: { rateLimit: { max: 60, timeWindow: "1 hour" } },
      schema: {
        tags: ["employer"],
        description:
          "Takes over a collected vacancy: a live posting (origin claimed) on the same vacancy, so candidates' matches " +
          "and applications stay. The proof is checked again now; a vacancy the company cannot prove, or that is no " +
          "longer claimable, is 404. 403 for a company that is not verified or is suspended; 409 posting_limit at the " +
          "live-vacancy limit.",
        params: CompanyParams,
        body: z.object({ vacancyId: z.uuid() }),
        response: { 201: z.object({ posting: PostingOut }) },
      },
    },
    async (request, reply) => {
      const { company } = await companyAccess(request, request.params.companyId, { write: true, roles: DECIDING_ROLES });
      const posting = await claimVacancy(company.id, request.body.vacancyId, currentUser(request).id);
      return reply.status(201).send({ posting: postingOut(posting, company.name) });
    },
  );
};

/** Collection sources of each vacancy, channels and HeadHunter only. */
async function sourceKinds(vacancyIds: string[]): Promise<Map<string, Array<"telegram_channel" | "hh">>> {
  if (!vacancyIds.length) return new Map();
  const rows = await db.execute<{ vacancyId: string; kinds: Array<"telegram_channel" | "hh"> }>(sql`
    select vl.vacancy_id as "vacancyId", array_agg(distinct s.kind order by s.kind) as kinds
    from vacancy_listings vl join listings l on l.id = vl.listing_id join sources s on s.id = l.source_id
    where vl.vacancy_id in (${sql.join(
      vacancyIds.map((id) => sql`${id}::uuid`),
      sql`, `,
    )}) and s.kind in ('telegram_channel', 'hh')
    group by vl.vacancy_id`);
  return new Map(rows.map((r) => [r.vacancyId, r.kinds]));
}
