import { and, desc, eq, isNull, or, sql } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { config } from "../../config.js";
import { db } from "../../db/client.js";
import { vacancies } from "../../db/schema.js";
import { SCAM_HIDE_THRESHOLD } from "../../lib/scam.js";
import { normalize } from "../../lib/text.js";
import { canonicalRole } from "../../lib/roles.js";
import { publicVacancy } from "./visibility.js";

const PublicJob = z.object({
  id: z.uuid(),
  title: z.string(),
  company: z.string().nullable(),
  city: z.string().nullable(),
  workFormat: z.enum(["office", "remote", "hybrid"]).nullable(),
  salaryMin: z.number().nullable(),
  salaryMax: z.number().nullable(),
  salaryCurrency: z.string().nullable(),
  salaryPeriod: z.string().nullable(),
  salaryGross: z.boolean().nullable(),
  firstSeenAt: z.string(),
});

/** A bounded public shop window, separate from candidate feeds, matching and collection. */
export const publicJobRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    "/public/jobs",
    {
      config: { rateLimit: { max: 60, timeWindow: "1 minute" } },
      schema: { tags: ["public"], response: { 200: z.object({ items: z.array(PublicJob).max(6) }) } },
    },
    async (_request, reply) => {
      // Require attributable public collection as well as the historical manual-source privacy guard.
      // Explicit fields keep recruiter contacts, raw text, matches and candidate data out of this API.
      const publicSource = sql`exists (
        select 1 from vacancy_listings vl
        join listings l on l.id = vl.listing_id join sources s on s.id = l.source_id
        where vl.vacancy_id = "vacancies"."id" and s.kind in ('hh', 'telegram_channel') and s.enabled = true
        and l.added_by_user_id is null
      )`;
      // A vacancy posted by a verified, active employer is attributable too (EMPLOYER_ADMIN_PLAN.md M3 step 9).
      // `publicVacancy()` already requires its posting to be published.
      const verifiedEmployer = sql`exists (
        select 1 from companies c where c.id = ${vacancies.companyId} and c.verification = 'verified' and c.suspended_at is null
      )`;
      const rows = await db
        .select({
          id: vacancies.id,
          title: vacancies.title,
          company: vacancies.company,
          city: vacancies.city,
          workFormat: vacancies.workFormat,
          salaryMin: vacancies.salaryMin,
          salaryMax: vacancies.salaryMax,
          salaryCurrency: vacancies.salaryCurrency,
          salaryPeriod: vacancies.salaryPeriod,
          salaryGross: vacancies.salaryGross,
          firstSeenAt: vacancies.firstSeenAt,
          detailScore: sql<number>`(
            case when length(trim(coalesce(${vacancies.company}, ''))) > 0 then 2 else 0 end +
            case when (${vacancies.salaryMin} is not null or ${vacancies.salaryMax} is not null) and ${vacancies.salaryCurrency} is not null then 2 else 0 end +
            case when ${vacancies.city} is not null or ${vacancies.workFormat} = 'remote' then 1 else 0 end +
            case when cardinality(${vacancies.skills}) > 0 then 1 else 0 end +
            case when cardinality(${vacancies.requirements}) > 0 or cardinality(${vacancies.responsibilities}) > 0 then 1 else 0 end
          )`,
        })
        .from(vacancies)
        .where(
          and(
            publicVacancy(),
            sql`not exists (select 1 from vacancy_listings vl join listings l on l.id = vl.listing_id where vl.vacancy_id = ${vacancies.id} and l.added_by_user_id is not null)`,
            eq(vacancies.market, "uz"),
            eq(vacancies.status, "active"),
            sql`(${vacancies.expiresAt} is null or ${vacancies.expiresAt} > now())`,
            sql`(${vacancies.deadline} is null or ${vacancies.deadline} > now())`,
            sql`${vacancies.lastSeenAt} >= now() - ${config.VACANCY_MAX_AGE_DAYS} * interval '1 day'`,
            // A first look should contain recent openings, never old records relabelled as new.
            sql`${vacancies.firstSeenAt} >= now() - interval '7 days' and ${vacancies.firstSeenAt} <= now() + interval '5 minutes'`,
            sql`not exists (select 1 from jsonb_array_elements(${vacancies.flags}) flag where flag->>'severity' = 'danger')`,
            sql`${vacancies.scamScore} < ${SCAM_HIDE_THRESHOLD}`,
            // Keep a visibly corrupted range out of the teaser; retain the original job in the catalogue.
            sql`not coalesce((${vacancies.salaryMin} > 0 and ${vacancies.salaryMax}::numeric > ${vacancies.salaryMin}::numeric * 1000), false)`,
            // An employer's vacancy is public only through its verified company, never through a collected copy of it.
            or(and(isNull(vacancies.companyId), publicSource), verifiedEmployer),
          ),
        )
        .orderBy(desc(vacancies.firstSeenAt), desc(vacancies.id))
        .limit(120);

      // Prefer informative listings and a mix of employers/roles in this small shop window only.
      // An incomplete public job stays eligible; this never changes a candidate's feed or score.
      const quality = (row: (typeof rows)[number]) => {
        const title = normalize(row.title);
        const stackOnly = row.title.split(",").length >= 3 && !/(developer|engineer|dasturchi|razrabotchik|muhandis)/.test(title);
        return row.detailScore + (title && title !== normalize(row.company ?? "") ? 4 : 0) - (stackOnly ? 4 : 0);
      };
      const ranked = rows.sort(
        (a, b) => quality(b) - quality(a) || b.firstSeenAt.getTime() - a.firstSeenAt.getTime() || b.id.localeCompare(a.id),
      );
      const items: typeof rows = [];
      const chosen = new Set<string>(),
        companies = new Map<string, number>(),
        roles = new Set<string>();
      for (const stage of [0, 1, 2, 3]) {
        for (const row of ranked) {
          if (items.length === 6) break;
          const company = normalize(row.company ?? "") || row.id;
          const role = canonicalRole(row.title);
          const companyCount = companies.get(company) ?? 0;
          if (
            chosen.has(row.id) ||
            (stage <= 1 && companyCount > 0) ||
            (stage === 0 && roles.has(role)) ||
            (stage === 2 && companyCount >= 2)
          )
            continue;
          items.push(row);
          chosen.add(row.id);
          companies.set(company, companyCount + 1);
          roles.add(role);
        }
      }
      // This response is identical for guests and signed-in visitors; no cookie-derived data is included.
      reply.header("Cache-Control", "public, max-age=30");
      return { items: items.map(({ detailScore: _detailScore, ...row }) => ({ ...row, firstSeenAt: row.firstSeenAt.toISOString() })) };
    },
  );
};
