/**
 * The public company page (HIRING_PLAN.md H11 step 5, D14): `GET /public/companies/:slug` and its images.
 *
 * - Only verified, unsuspended companies have one. Anything else (unknown slug, unverified, refused, suspended) is the
 *   same 404, so a slug confirms nothing.
 * - The same flag rules as the public vacancy page: public with `EMPLOYER_SIDE=on`; in the admins' preview only admin
 *   accounts see it, and nothing may cache it; while off it is an unknown route.
 * - Only the company's public profile and its live vacancies' public fields: never members, legal name, STIR, phone,
 *   contacts or apply methods.
 */
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import type { FastifyReply } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { db } from "../../db/client.js";
import { companies, postings, vacancies, type CompanyImage } from "../../db/schema.js";
import { ApiError } from "../../http/errors.js";
import { SCAM_HIDE_THRESHOLD } from "../../lib/scam.js";
import { getFile } from "../../lib/storage.js";
import { isSlug } from "../../lib/translit.js";
import { publicVacancy } from "../vacancies/visibility.js";
import { answerRate, logoUrl, replyDays } from "./company-card.js";
import { employerSideEnabled, employerSidePublic, routeNotFound } from "./flag.js";

export type PublicCompanyRow = typeof companies.$inferSelect;

const notFound = () => new ApiError(404, "not_found", "Company not found");

/**
 * The company behind a public slug, or 404. Throws the unknown-route 404 while the employer side is closed to this
 * viewer. `open` says whether the answer may be cached publicly.
 */
export async function publicCompanyBySlug(slug: string, viewer: { role: string } | null | undefined) {
  const open = employerSidePublic();
  if (!open && !employerSideEnabled(viewer)) throw routeNotFound();
  if (!isSlug(slug)) throw notFound();
  const [company] = await db
    .select()
    .from(companies)
    .where(and(eq(companies.slug, slug), eq(companies.verification, "verified"), isNull(companies.suspendedAt)))
    .limit(1);
  if (!company) throw notFound();
  return { company, open };
}

/** The same rule without throwing, for share previews: null when the page is not public to everyone. */
export async function openCompanyBySlug(slug: string): Promise<PublicCompanyRow | null> {
  if (!employerSidePublic() || !isSlug(slug)) return null;
  const [company] = await db
    .select()
    .from(companies)
    .where(and(eq(companies.slug, slug), eq(companies.verification, "verified"), isNull(companies.suspendedAt)))
    .limit(1);
  return company ?? null;
}

const LIVE_LIMIT = 50;

/** The company's live vacancies as strangers may see them: published, active, not hidden by warning signs. */
export async function liveVacancies(companyId: string, open: boolean) {
  return db
    .select({
      id: vacancies.id,
      title: vacancies.title,
      city: vacancies.city,
      workFormat: vacancies.workFormat,
      salaryMin: vacancies.salaryMin,
      salaryMax: vacancies.salaryMax,
      salaryCurrency: vacancies.salaryCurrency,
      salaryPeriod: vacancies.salaryPeriod,
      salaryGross: vacancies.salaryGross,
      salaryNegotiable: vacancies.salaryNegotiable,
      publishedAt: postings.publishedAt,
    })
    .from(vacancies)
    .innerJoin(postings, and(eq(postings.vacancyId, vacancies.id), eq(postings.companyId, companyId)))
    .where(
      and(
        eq(vacancies.companyId, companyId),
        eq(postings.status, "published"),
        eq(vacancies.status, "active"),
        sql`(${vacancies.expiresAt} is null or ${vacancies.expiresAt} > now())`,
        publicVacancy(open ? "show" : "merge"),
        sql`not exists (select 1 from jsonb_array_elements(${vacancies.flags}) flag where flag->>'severity' = 'danger')`,
        sql`${vacancies.scamScore} < ${SCAM_HIDE_THRESHOLD}`,
      ),
    )
    .orderBy(desc(postings.publishedAt), desc(vacancies.id))
    .limit(LIVE_LIMIT);
}

const photoUrl = (slug: string, photo: Pick<CompanyImage, "id" | "version">) =>
  `/api/v1/public/companies/${slug}/photos/${photo.id}?v=${photo.version}`;

const PublicCompanyVacancy = z.object({
  id: z.uuid(),
  title: z.string(),
  city: z.string().nullable(),
  workFormat: z.enum(["office", "remote", "hybrid"]).nullable(),
  salaryMin: z.number().nullable(),
  salaryMax: z.number().nullable(),
  salaryCurrency: z.string().nullable(),
  salaryPeriod: z.string().nullable(),
  salaryGross: z.boolean().nullable(),
  salaryNegotiable: z.boolean(),
  publishedAt: z.string().nullable(),
});

export const PublicCompany = z.object({
  slug: z.string(),
  name: z.string(),
  kind: z.enum(["company", "agency", "individual"]),
  logoUrl: z.string().nullable(),
  about: z.string().nullable(),
  industry: z.string().nullable(),
  size: z.string().nullable(),
  city: z.string().nullable(),
  website: z.string().nullable(),
  telegram: z.string().nullable(),
  // When an admin verified it, and when it joined.
  verifiedSince: z.string().nullable(),
  since: z.string(),
  replyDays: z.number().int().nonnegative().nullable(),
  answerRate: z.number().int().min(0).max(10).nullable(),
  photos: z.array(z.object({ id: z.uuid(), url: z.string() })),
  vacancies: z.array(PublicCompanyVacancy),
});

async function sendImage(reply: FastifyReply, image: CompanyImage, requestedVersion: string | undefined, open: boolean) {
  // A link with the current version never changes; an old one is answered with the new image for a short while.
  const cache = !open
    ? "private, no-store"
    : requestedVersion === image.version
      ? "public, max-age=31536000, immutable"
      : "public, max-age=600";
  return reply
    .header("Cache-Control", cache)
    .header("X-Content-Type-Options", "nosniff")
    .header("Content-Disposition", "inline")
    .type("image/webp")
    .send(await getFile(image.storageKey));
}

const SlugParams = z.object({ slug: z.string().max(60) });
const VersionQuery = z.object({ v: z.string().max(40).optional() });

export const publicCompanyRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    "/public/companies/:slug",
    {
      config: { rateLimit: { max: 60, timeWindow: "1 minute" } },
      schema: {
        tags: ["public"],
        description:
          "A verified company's public page (HIRING_PLAN.md H11): its public profile, reply time, answer rate (in tenths, " +
          "from 10 countable applicants), photos and live vacancies (public fields only). 404 for unknown, unverified and " +
          "suspended companies; with EMPLOYER_SIDE=admins, admin accounts only and never cached.",
        params: SlugParams,
        response: { 200: z.object({ company: PublicCompany }) },
      },
    },
    async (request, reply) => {
      const { company: c, open } = await publicCompanyBySlug(request.params.slug, request.auth?.user);
      const slug = c.slug!;
      const [reply_, answers, live] = await Promise.all([replyDays(c.id), answerRate(c.id), liveVacancies(c.id, open)]);
      reply.header("Cache-Control", open ? "public, max-age=60" : "private, no-store");
      return {
        company: {
          slug,
          name: c.name,
          kind: c.kind,
          logoUrl: logoUrl(c),
          about: c.about,
          industry: c.industry,
          size: c.size,
          city: c.city,
          website: c.website,
          telegram: c.telegram,
          verifiedSince: c.verifiedAt?.toISOString() ?? null,
          since: c.createdAt.toISOString(),
          replyDays: reply_,
          answerRate: answers,
          photos: c.photos.map((p) => ({ id: p.id, url: photoUrl(slug, p) })),
          vacancies: live.map((v) => ({ ...v, publishedAt: v.publishedAt?.toISOString() ?? null })),
        },
      };
    },
  );

  app.get(
    "/public/companies/:slug/logo",
    {
      config: { rateLimit: { max: 300, timeWindow: "1 minute" } },
      schema: {
        tags: ["public"],
        description: "A verified company's logo (512 px WebP). Cached as immutable when `v` is the current version.",
        params: SlugParams,
        querystring: VersionQuery,
      },
    },
    async (request, reply) => {
      const { company, open } = await publicCompanyBySlug(request.params.slug, request.auth?.user);
      if (!company.logo) throw new ApiError(404, "not_found", "Logo not found");
      return sendImage(reply, company.logo, request.query.v, open);
    },
  );

  app.get(
    "/public/companies/:slug/photos/:photoId",
    {
      config: { rateLimit: { max: 300, timeWindow: "1 minute" } },
      schema: {
        tags: ["public"],
        description: "One of a verified company's photos (WebP, at most 1,600 px).",
        params: SlugParams.extend({ photoId: z.uuid() }),
        querystring: VersionQuery,
      },
    },
    async (request, reply) => {
      const { company, open } = await publicCompanyBySlug(request.params.slug, request.auth?.user);
      const photo = company.photos.find((p) => p.id === request.params.photoId);
      if (!photo) throw new ApiError(404, "not_found", "Photo not found");
      return sendImage(reply, photo, request.query.v, open);
    },
  );
};

/** For members' previews of their own images (private, never cached). */
export async function sendPrivateImage(reply: FastifyReply, image: CompanyImage) {
  return sendImage(reply, image, undefined, false);
}
