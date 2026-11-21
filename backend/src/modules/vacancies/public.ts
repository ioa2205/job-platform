import { and, desc, eq, isNull, or, sql } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { config } from "../../config.js";
import { db } from "../../db/client.js";
import { companies, postings, vacancies } from "../../db/schema.js";
import { ApiError } from "../../http/errors.js";
import { SCAM_HIDE_THRESHOLD } from "../../lib/scam.js";
import { normalize } from "../../lib/text.js";
import { canonicalRole } from "../../lib/roles.js";
import { recordLinkOpen } from "../employers/activity.js";
import { CompanyCard, companyCard } from "../employers/company-card.js";
import { PublicQuestion, publicQuestions } from "../employers/questions.js";
import { candidateTranslations } from "../employers/translation.js";
import { employerSideEnabled, employerSidePublic, routeNotFound } from "../employers/flag.js";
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

/** HIRING_PLAN.md H10: one translation of an employer's vacancy as candidates and visitors read it. */
const Translation = z.object({
  title: z.string(),
  description: z.string(),
  responsibilities: z.array(z.string()),
  requirements: z.array(z.string()),
  benefits: z.array(z.string()),
  // machine: not checked by the employer; edited: the employer wrote or checked it.
  source: z.enum(["machine", "edited"]),
});
export const Translations = z.object({ uz_latn: Translation.optional(), ru: Translation.optional() });

/**
 * An employer's vacancy as anyone with its link may read it (EMPLOYER_ADMIN_PLAN.md M7 step 2): what candidates need to
 * decide whether to sign in and apply, and the company card. Never contacts, apply methods, sources or match data.
 */
const PublicVacancy = z.object({
  id: z.uuid(),
  title: z.string(),
  salaryMin: z.number().nullable(),
  salaryMax: z.number().nullable(),
  salaryCurrency: z.string().nullable(),
  salaryPeriod: z.string().nullable(),
  salaryGross: z.boolean().nullable(),
  salaryNegotiable: z.boolean(),
  city: z.string().nullable(),
  locationText: z.string().nullable(),
  workFormat: z.enum(["office", "remote", "hybrid"]).nullable(),
  schedule: z.string().nullable(),
  description: z.string(),
  requirements: z.array(z.string()),
  responsibilities: z.array(z.string()),
  benefits: z.array(z.string()),
  company: CompanyCard,
  // HIRING_PLAN.md H9: the questions every applicant answers. Standard ones carry their key for the reader's language.
  questions: z.array(PublicQuestion),
  // H10: the text in a second language, while it matches the current text; the page shows the reader's language.
  translations: Translations,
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

/**
 * An employer's vacancy as the public page may show it: live (with its company and posting content), closed by its
 * employer or by time, or missing (unknown, collected, not live, removed, suspended company, hidden by warning signs).
 * `open` is whether the employer side is public; in the admins' preview the caller has checked the viewer is an admin.
 * Also used by the link previews (H11), which never count as opens.
 */
export async function findPublicVacancy(id: string, open: boolean) {
  const [row] = await db
    .select({ vacancy: vacancies, company: companies, postingStatus: postings.status, content: postings.content })
    .from(vacancies)
    .innerJoin(companies, eq(companies.id, vacancies.companyId))
    .innerJoin(postings, and(eq(postings.vacancyId, vacancies.id), eq(postings.companyId, companies.id)))
    .where(eq(vacancies.id, id))
    .limit(1);
  if (!row || row.company.suspendedAt || row.vacancy.status === "removed") return { status: "missing" } as const;
  const v = row.vacancy;
  const ranOut = v.status === "expired" || (!!v.expiresAt && v.expiresAt <= new Date());
  if (row.postingStatus === "closed" || (row.postingStatus === "published" && ranOut)) return { status: "closed" } as const;
  const [live] = await db
    .select({ id: vacancies.id })
    .from(vacancies)
    .where(
      and(
        eq(vacancies.id, v.id),
        eq(vacancies.status, "active"),
        // In the preview the viewer is an admin (checked by the caller): the posting-live rule `on` applies to everyone.
        publicVacancy(open ? "show" : "merge"),
        // Hidden from candidates by warning signs or reports: hidden from strangers too.
        sql`not exists (select 1 from jsonb_array_elements(${vacancies.flags}) flag where flag->>'severity' = 'danger')`,
        sql`${vacancies.scamScore} < ${SCAM_HIDE_THRESHOLD}`,
      ),
    );
  return live ? ({ status: "live", row } as const) : ({ status: "missing" } as const);
}

export const publicVacancyRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    "/public/vacancies/:id",
    {
      config: { rateLimit: { max: 60, timeWindow: "1 minute" } },
      schema: {
        tags: ["public"],
        description:
          "An employer's live vacancy for a shared link, readable without signing in (with EMPLOYER_SIDE=admins, by admin " +
          "accounts only). 404 for collected vacancies and for " +
          "anything not live (draft, paused, waiting for review, refused, removed, suspended company); 410 vacancy_closed " +
          "for one its employer closed or that ran out of time.",
        params: z.object({ id: z.uuid() }),
        response: { 200: z.object({ vacancy: PublicVacancy }) },
      },
    },
    async (request, reply) => {
      // Employer vacancies are public only with EMPLOYER_SIDE=on. In the admins-only preview an admin may open the link
      // to check the page; for everyone else it is unknown, like every employer route.
      const open = employerSidePublic();
      if (!open && !employerSideEnabled(request.auth?.user)) throw routeNotFound();
      const found = await findPublicVacancy(request.params.id, open);
      if (found.status === "closed") throw new ApiError(410, "vacancy_closed", "This vacancy is closed");
      if (found.status === "missing") throw new ApiError(404, "not_found", "Vacancy not found");
      const row = found.row;
      const v = row.vacancy;
      // Identical for every visitor once public, so shared caches may keep it for a minute; in the preview the answer
      // depends on who asks, so nothing may keep it.
      reply.header("Cache-Control", open ? "public, max-age=60" : "private, no-store");
      // HIRING_PLAN.md H1: only an answer that shows the page counts as a link open.
      await recordLinkOpen({ id: v.id, companyId: row.company.id }, request.auth?.user);
      return {
        vacancy: {
          id: v.id,
          title: v.title,
          salaryMin: v.salaryMin,
          salaryMax: v.salaryMax,
          salaryCurrency: v.salaryCurrency,
          salaryPeriod: v.salaryPeriod,
          salaryGross: v.salaryGross,
          salaryNegotiable: v.salaryNegotiable,
          city: v.city,
          locationText: v.locationText,
          workFormat: v.workFormat,
          schedule: v.schedule,
          description: v.description,
          requirements: v.requirements,
          responsibilities: v.responsibilities,
          benefits: v.benefits,
          company: await companyCard(row.company),
          // The same answer for every visitor (it may be cached): standard questions in Uzbek, translated by the client.
          questions: publicQuestions(row.content.questions, "uz"),
          translations: candidateTranslations(v),
        },
      };
    },
  );
};
