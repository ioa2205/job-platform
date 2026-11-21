import { and, asc, desc, eq, or, sql, type SQL } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { config } from "../../config.js";
import { db } from "../../db/client.js";
import { recordView } from "../employers/activity.js";
import { CompanyCard, companyCard } from "../employers/company-card.js";
import { PublicQuestion, publicQuestions } from "../employers/questions.js";
import { candidateTranslations } from "../employers/translation.js";
import { Translations } from "../vacancies/public.js";
import {
  companies,
  events,
  listings,
  matches,
  postings,
  sources,
  vacancies,
  vacancyListings,
  type PostingQuestion,
} from "../../db/schema.js";
import { ApiError, notFound } from "../../http/errors.js";
import { currentUser, requireUser } from "../../http/security.js";
import { enqueue } from "../../jobs/queue.js";
import { ApplicationError, createApplication } from "../applications/service.js";
import { recordEvent } from "../events/service.js";
import { buildProfile, saveMatch } from "../matching/service.js";
import { CatalogueRefreshOut, ensureCatalogue, requestCatalogueRefresh } from "../matching/catalogue.js";
import { scoreMatch } from "../matching/score.js";
import { assessCandidate } from "../matching/assessment.js";
import { AssessmentOut } from "../matching/schema.js";
import { visibleVacancy } from "../vacancies/visibility.js";
import { FeedQuery } from "./filters.js";
import { feedRules } from "./shortlist.js";
import { searchTerms } from "../matching/signals.js";
import { canonicalCity } from "../../lib/geo.js";
import { addVacancyFromCandidate } from "../vacancies/manual.js";

const Note = z.object({ code: z.string(), params: z.record(z.string(), z.union([z.string(), z.number()])).optional() });
const Decision = z.enum(["none", "apply", "save", "skip"]);
const SkipReason = z.enum(["role", "salary", "location", "company", "other"]);

const MatchOut = z.object({
  id: z.uuid(),
  score: z.number(),
  assessment: AssessmentOut.nullable(),
  level: z.enum(["strong", "good", "possible", "low"]),
  reasons: z.array(Note),
  gaps: z.array(Note),
  unknowns: z.array(Note),
  excludedBy: Note.nullable(),
  decision: Decision,
  skipReason: z.string().nullable(),
  decidedAt: z.string().nullable(),
  createdAt: z.string(),
});

// "platform": posted on the platform by its employer; the value is the posting id (applying arrives in M5).
const ApplyMethod = z.object({ type: z.enum(["telegram", "email", "phone", "url", "form", "hh", "platform"]), value: z.string() });
const Flag = z.object({ code: z.string(), severity: z.enum(["info", "warning", "danger"]) });

const VacancySummary = z.object({
  id: z.uuid(),
  title: z.string(),
  company: z.string().nullable(),
  salaryMin: z.number().nullable(),
  salaryMax: z.number().nullable(),
  salaryCurrency: z.string().nullable(),
  salaryPeriod: z.string().nullable(),
  salaryGross: z.boolean().nullable(),
  salaryNegotiable: z.boolean(),
  city: z.string().nullable(),
  workFormat: z.string().nullable(),
  schedule: z.string().nullable(),
  flags: z.array(Flag),
  status: z.enum(["active", "expired", "removed"]),
  firstSeenAt: z.string(),
  lastCheckedAt: z.string(),
  lastSeenAt: z.string(),
  deadline: z.string().nullable(),
  applyMethods: z.array(ApplyMethod),
  // Set when the employer posted the vacancy on the platform (EMPLOYER_ADMIN_PLAN.md M3). verified = checked by a person.
  employer: z.object({ name: z.string(), verified: z.boolean() }).nullable(),
});

const VacancyDetail = VacancySummary.extend({
  salaryText: z.string().nullable(),
  salaryGross: z.boolean().nullable(),
  locationText: z.string().nullable(),
  experienceYearsMin: z.number().nullable(),
  requirements: z.array(z.string()),
  responsibilities: z.array(z.string()),
  benefits: z.array(z.string()),
  skills: z.array(z.string()),
  languagesRequired: z.array(z.string()),
  applyMethods: z.array(ApplyMethod),
  deadline: z.string().nullable(),
  postLanguage: z.string().nullable(),
  description: z.string(),
  extractedBy: z.string().nullable(),
  sources: z.array(
    z.object({ url: z.string().nullable(), sourceTitle: z.string().nullable(), kind: z.string(), postedAt: z.string().nullable() }),
  ),
  // Who is behind a vacancy the employer posted on the platform (EMPLOYER_ADMIN_PLAN.md M7); null for collected ones.
  // Named companyCard because `company` is already the vacancy's company text.
  companyCard: CompanyCard.nullable(),
  // HIRING_PLAN.md H9: the employer's screening questions, so candidates know them before applying; empty otherwise.
  questions: z.array(PublicQuestion),
  // H10: the employer's vacancy in a second language (uz_latn, ru), only while it matches the current text. The client
  // shows the reader's language with "Show original".
  translations: Translations,
});

type VacancyRow = typeof vacancies.$inferSelect;
type MatchRow = typeof matches.$inferSelect;

const escapeLike = (s: string) => s.replace(/[\\%_]/g, "\\$&");

const iso = (d: Date | null) => (d ? d.toISOString() : null);

type Employer = { name: string; verified: boolean } | null;

/** The employer behind a vacancy posted on the platform, from the left-joined company columns. */
const employerOf = (name: string | null, verification: string | null): Employer =>
  name ? { name, verified: verification === "verified" } : null;

const summary = (v: VacancyRow, employer: Employer = null) => ({
  id: v.id,
  title: v.title,
  company: v.company,
  salaryMin: v.salaryMin,
  salaryMax: v.salaryMax,
  salaryCurrency: v.salaryCurrency,
  salaryPeriod: v.salaryPeriod,
  salaryGross: v.salaryGross,
  salaryNegotiable: v.salaryNegotiable,
  city: v.city,
  workFormat: v.workFormat,
  schedule: v.schedule,
  flags: v.flags,
  status: v.status,
  firstSeenAt: v.firstSeenAt.toISOString(),
  lastCheckedAt: v.lastCheckedAt.toISOString(),
  lastSeenAt: v.lastSeenAt.toISOString(),
  deadline: iso(v.deadline),
  applyMethods: v.applyMethods,
  employer,
});

const matchOut = (m: MatchRow) => ({
  id: m.id,
  score: m.score,
  assessment: config.CANDIDATE_ASSESSMENT_MODE === "enabled" ? m.assessment : null,
  level: m.level,
  reasons: m.reasons,
  gaps: m.gaps,
  unknowns: m.unknowns,
  excludedBy: m.excludedBy ?? null,
  decision: m.decision,
  skipReason: m.skipReason,
  decidedAt: iso(m.decidedAt),
  createdAt: m.createdAt.toISOString(),
});

/** At most this many unmatched vacancies are scored for one search; newest first, the background job does the rest. */
const UNMATCHED_SEARCH_LIMIT = 30;

/**
 * HIRING_PLAN.md H15: search must not wait for the background job that matches a new vacancy to every candidate.
 * Live, visible vacancies that fit the search and have no match for this person are scored now, as the vacancy
 * page does for a link, so they appear with their fit.
 */
async function scoreUnmatched(userId: string, where: SQL | undefined) {
  const fresh = await db
    .select()
    .from(vacancies)
    .where(
      and(
        visibleVacancy(userId),
        where,
        sql`not exists (select 1 from matches m where m.user_id = ${userId}::uuid and m.vacancy_id = ${vacancies.id})`,
      ),
    )
    .orderBy(desc(vacancies.firstSeenAt))
    .limit(UNMATCHED_SEARCH_LIMIT);
  if (!fresh.length) return;
  const profile = await buildProfile(userId);
  for (const v of fresh)
    await saveMatch(
      userId,
      v.id,
      scoreMatch(profile, v, config.USD_UZS_RATE),
      config.CANDIDATE_ASSESSMENT_MODE === "legacy" ? null : assessCandidate(profile, v),
    );
}

export const feedRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook("preHandler", requireUser);

  app.get("/feed/refresh", { schema: { tags: ["feed"], response: { 200: CatalogueRefreshOut } } }, async (request) =>
    requestCatalogueRefresh(currentUser(request).id),
  );
  app.post(
    "/feed/refresh",
    { config: { rateLimit: { max: 10, timeWindow: "1 minute" } }, schema: { tags: ["feed"], response: { 200: CatalogueRefreshOut } } },
    async (request) => requestCatalogueRefresh(currentUser(request).id, { retry: true }),
  );

  app.get(
    "/feed",
    {
      schema: {
        tags: ["feed"],
        querystring: FeedQuery,
        response: {
          200: z.object({
            items: z.array(z.object({ match: MatchOut, vacancy: VacancySummary })),
            counts: z.object({ new: z.number(), explore: z.number(), saved: z.number(), applied: z.number(), skipped: z.number() }),
            total: z.number(),
            broadened: z.boolean(),
            state: z.enum(["results", "no_catalogue", "restricted", "searching"]),
            refresh: CatalogueRefreshOut.optional(),
          }),
        },
      },
    },
    async (request) => {
      const user = currentUser(request);
      const { tab, limit, offset, q, location, workFormat, salaryMin, salaryCurrency, salaryPeriod, statedSalary, days, confidence, sort } =
        request.query;
      const refresh = await ensureCatalogue(user.id);
      const decision = tab === "new" || tab === "explore" ? "none" : tab === "applied" ? "apply" : tab === "saved" ? "save" : "skip";
      const { eligible, rank, live, shortlist } = feedRules();
      const terms = q ? searchTerms(q) : [];
      // `<%` lets PostgreSQL use the trigram index; its default threshold (0.6) is below 0.7, so the result is the same.
      const textMatch = terms.length
        ? or(
            ...terms.map(
              (term) =>
                sql`(${vacancies.discoveryText} like ${`%${escapeLike(term)}%`} escape '\\' or (${term} <% ${vacancies.discoveryText} and word_similarity(${term}, ${vacancies.discoveryText}) >= 0.7))`,
            ),
          )
        : undefined;
      // What the vacancy itself must satisfy; the confidence filter needs a match and is added below.
      const vacancyFilters = and(
        textMatch,
        location
          ? sql`${vacancies.city} is not null and lower(${vacancies.city}) like ${`%${escapeLike((canonicalCity(location) ?? location).toLowerCase())}%`} escape '\\'`
          : undefined,
        workFormat === "any" ? undefined : eq(vacancies.workFormat, workFormat),
        statedSalary === "true" ? sql`(${vacancies.salaryMin} is not null or ${vacancies.salaryMax} is not null)` : undefined,
        salaryMin
          ? sql`((${vacancies.salaryMin} is null and ${vacancies.salaryMax} is null) or ${vacancies.salaryCurrency} is distinct from ${salaryCurrency} or ${vacancies.salaryPeriod} is distinct from ${salaryPeriod} or ${vacancies.salaryMax} is null or ${vacancies.salaryMax} >= ${salaryMin})`
          : undefined,
        days ? sql`${vacancies.lastSeenAt} >= now() - ${days} * interval '1 day'` : undefined,
      );
      const filters = and(vacancyFilters, confidence === "any" ? undefined : sql`${matches.assessment}->>'confidence' = ${confidence}`);
      const common = and(eq(matches.userId, user.id), visibleVacancy(user.id));
      const searchesCatalogue = Boolean(terms.length || location || workFormat !== "any" || statedSalary === "true" || salaryMin || days);
      const hasActiveSearch = searchesCatalogue || confidence !== "any";
      if (searchesCatalogue && (tab === "new" || tab === "explore")) await scoreUnmatched(user.id, and(vacancyFilters, live));
      // Historical decisions remain reachable even after a preference or status change.
      // When candidates actively search or filter on the default tab, include jobs outside their profile shortlist.
      const where = and(
        common,
        eq(matches.decision, decision),
        filters,
        tab === "new" || tab === "explore" ? and(eligible, live, tab === "new" && !hasActiveSearch ? shortlist : undefined) : undefined,
      );
      const rows = await db
        .select({ match: matches, vacancy: vacancies, employerName: companies.name, employerVerification: companies.verification })
        .from(matches)
        .innerJoin(vacancies, eq(vacancies.id, matches.vacancyId))
        .leftJoin(companies, eq(companies.id, vacancies.companyId))
        .where(where)
        .orderBy(
          ...(sort === "newest"
            ? [desc(vacancies.firstSeenAt)]
            : sort === "salary"
              ? [
                  sql`case when ${vacancies.salaryCurrency} = ${salaryCurrency} and ${vacancies.salaryPeriod} = ${salaryPeriod} then coalesce(${vacancies.salaryMax}, ${vacancies.salaryMin}) end desc nulls last`,
                ]
              : [desc(rank)]),
          desc(vacancies.firstSeenAt),
          asc(vacancies.id),
        )
        .limit(limit)
        .offset(offset);
      const countRows = await db
        .select({
          decision: matches.decision,
          n: sql<number>`count(*)::int`,
          shortlist: sql<number>`count(*) filter (where ${shortlist})::int`,
        })
        .from(matches)
        .innerJoin(vacancies, eq(vacancies.id, matches.vacancyId))
        .where(and(common, sql`(${matches.decision} <> 'none' or (${live} and ${eligible}))`))
        .groupBy(matches.decision);
      const n = (d: string) => countRows.find((c) => c.decision === d)?.n ?? 0;
      const [totalRow] = await db
        .select({ total: sql<number>`count(*)::int` })
        .from(matches)
        .innerJoin(vacancies, eq(vacancies.id, matches.vacancyId))
        .where(where);
      const [catalogueRow] = await db
        .select({
          catalogue: sql<number>`count(*)::int`,
          eligible: sql<number>`count(*) filter (where ${matches.id} is null or ${eligible})::int`,
        })
        .from(vacancies)
        .leftJoin(matches, and(eq(matches.vacancyId, vacancies.id), eq(matches.userId, user.id)))
        .where(and(visibleVacancy(user.id), live));
      const total = totalRow?.total ?? 0;
      const catalogue = catalogueRow?.catalogue ?? 0;
      return {
        items: rows.map((r) => ({
          match: matchOut(r.match),
          vacancy: summary(r.vacancy, employerOf(r.employerName, r.employerVerification)),
        })),
        counts: {
          new: countRows.find((c) => c.decision === "none")?.shortlist ?? 0,
          explore: n("none"),
          saved: n("save"),
          applied: n("apply"),
          skipped: n("skip"),
        },
        total,
        broadened: terms.length > 1,
        refresh,
        state:
          total > 0
            ? ("results" as const)
            : catalogue === 0
              ? ("no_catalogue" as const)
              : (catalogueRow?.eligible ?? 0) === 0
                ? ("restricted" as const)
                : ("searching" as const),
      };
    },
  );

  app.get(
    "/vacancies/:id",
    {
      schema: {
        tags: ["feed"],
        params: z.object({ id: z.uuid() }),
        response: { 200: z.object({ vacancy: VacancyDetail, match: MatchOut }) },
      },
    },
    async (request) => {
      const user = currentUser(request);
      const v = await db.query.vacancies.findFirst({ where: and(eq(vacancies.id, request.params.id), visibleVacancy(user.id)) });
      if (!v || v.status === "removed") throw notFound("Vacancy");
      // HIRING_PLAN.md H1: an employer's vacancy counts this person's first open (not members or admins).
      await recordView(v, user);
      let m = await db.query.matches.findFirst({ where: and(eq(matches.userId, user.id), eq(matches.vacancyId, v.id)) });
      if (!m || config.CANDIDATE_ASSESSMENT_MODE !== "legacy") {
        // Opened directly (e.g. a shared link): score it now so the candidate sees the fit and can decide.
        const profile = await buildProfile(user.id);
        await saveMatch(
          user.id,
          v.id,
          scoreMatch(profile, v, config.USD_UZS_RATE),
          config.CANDIDATE_ASSESSMENT_MODE === "legacy" ? null : assessCandidate(profile, v),
        );
        m = await db.query.matches.findFirst({ where: and(eq(matches.userId, user.id), eq(matches.vacancyId, v.id)) });
      }
      const src = await db
        .select({ url: listings.url, postedAt: listings.postedAt, sourceTitle: sources.title, handle: sources.handle, kind: sources.kind })
        .from(vacancyListings)
        .innerJoin(listings, eq(listings.id, vacancyListings.listingId))
        .innerJoin(sources, eq(sources.id, listings.sourceId))
        .where(
          and(eq(vacancyListings.vacancyId, v.id), sql`(${sources.kind} <> 'manual' or ${listings.addedByUserId} = ${user.id}::uuid)`),
        );
      const [posted] = v.companyId
        ? await db
            .select({
              company: companies,
              publishedAt: postings.publishedAt,
              questions: sql<PostingQuestion[] | null>`${postings.content}->'questions'`,
            })
            .from(companies)
            .leftJoin(postings, and(eq(postings.vacancyId, v.id), eq(postings.companyId, companies.id)))
            .where(eq(companies.id, v.companyId))
            .limit(1)
        : [];
      const employerSource = posted
        ? [{ url: null, sourceTitle: posted.company.name, kind: "employer", postedAt: iso(posted.publishedAt) }]
        : [];
      // The employer's own posting is the original. Collected copies linked to it are not shown: a stranger's copy
      // could otherwise put its own post (and contacts) behind "Open the original" on the employer's vacancy.
      const collected = v.companyId ? [] : src;
      return {
        vacancy: {
          ...summary(v, posted ? employerOf(posted.company.name, posted.company.verification) : null),
          salaryText: v.salaryText,
          salaryGross: v.salaryGross,
          locationText: v.locationText,
          experienceYearsMin: v.experienceYearsMin,
          requirements: v.requirements,
          responsibilities: v.responsibilities,
          benefits: v.benefits,
          skills: v.skills,
          languagesRequired: v.languagesRequired,
          applyMethods: v.applyMethods,
          deadline: iso(v.deadline),
          postLanguage: v.postLanguage,
          description: v.description,
          extractedBy: v.extractedBy,
          sources: [
            ...employerSource,
            ...collected.map((s) => ({
              url: s.kind === "manual" ? null : s.url,
              sourceTitle: s.kind === "telegram_channel" ? (s.sourceTitle ?? `@${s.handle}`) : s.sourceTitle,
              kind: s.kind,
              postedAt: iso(s.postedAt),
            })),
          ],
          companyCard: posted ? await companyCard(posted.company) : null,
          questions: publicQuestions(posted?.questions ?? undefined, user.locale),
          translations: v.companyId ? candidateTranslations(v) : {},
        },
        match: matchOut(m!),
      };
    },
  );

  app.post(
    "/matches/:id/decision",
    {
      schema: {
        tags: ["feed"],
        params: z.object({ id: z.uuid() }),
        description:
          "Apply also starts an application (tailored CV and message); see /applications. Guardrails may refuse it with a reason.",
        body: z.object({ decision: Decision, reason: SkipReason.optional() }),
        response: {
          200: z.object({
            match: MatchOut,
            application: z.object({ id: z.uuid(), status: z.string() }).nullable(),
            applicationError: z.object({ code: z.string(), message: z.string() }).nullable(),
          }),
        },
      },
    },
    async (request) => {
      const user = currentUser(request);
      const { decision, reason } = request.body;
      const [visible] = await db
        .select({ id: matches.id })
        .from(matches)
        .innerJoin(vacancies, eq(vacancies.id, matches.vacancyId))
        .where(and(eq(matches.id, request.params.id), eq(matches.userId, user.id), visibleVacancy(user.id)))
        .limit(1);
      if (!visible) throw notFound("Match");
      const [m] = await db
        .update(matches)
        .set({
          decision,
          skipReason: decision === "skip" ? (reason ?? null) : null,
          decidedAt: decision === "none" ? null : new Date(),
          updatedAt: new Date(),
        })
        .where(and(eq(matches.id, request.params.id), eq(matches.userId, user.id)))
        .returning();
      if (!m) throw notFound("Match");
      await recordEvent({
        userId: user.id,
        actor: "candidate",
        type: `match.${decision}`,
        entityType: "match",
        entityId: m.id,
        data: reason ? { reason } : {},
      });
      if (decision !== "apply") return { match: matchOut(m), application: null, applicationError: null };
      try {
        const { application, created, refreshed } = await createApplication(user.id, m.id);
        if (created || refreshed) await enqueue("prepare-application", { applicationId: application.id });
        return { match: matchOut(m), application: { id: application.id, status: application.status }, applicationError: null };
      } catch (err) {
        if (!(err instanceof ApplicationError)) throw err;
        return { match: matchOut(m), application: null, applicationError: { code: err.code, message: err.message } };
      }
    },
  );

  app.post(
    "/vacancies/manual",
    {
      config: { rateLimit: { max: 30, timeWindow: "1 hour" } },
      schema: {
        tags: ["feed"],
        description: "Add a vacancy the assistant has not seen: paste its text or a link.",
        body: z
          .object({ text: z.string().trim().max(20000).optional(), url: z.string().trim().max(2000).optional() })
          .refine((b) => b.text || b.url, "Send text or a link"),
        response: { 200: z.object({ vacancyId: z.uuid(), matchId: z.uuid() }) },
      },
    },
    async (request) => {
      const result = await addVacancyFromCandidate(currentUser(request).id, request.body);
      if (result.status === "not_vacancy") throw new ApiError(422, "not_a_vacancy", "No vacancy was found in this text");
      if (result.status === "unreadable")
        throw new ApiError(422, "unreadable_link", "The link could not be read. Paste the vacancy text instead.");
      return { vacancyId: result.vacancyId, matchId: result.matchId };
    },
  );

  app.get(
    "/history",
    {
      schema: {
        tags: ["account"],
        querystring: z.object({ limit: z.coerce.number().int().min(1).max(100).default(50) }),
        response: {
          200: z.object({
            items: z.array(
              z.object({
                id: z.uuid(),
                actor: z.string(),
                type: z.string(),
                data: z.record(z.string(), z.unknown()),
                createdAt: z.string(),
              }),
            ),
          }),
        },
      },
    },
    async (request) => {
      const rows = await db
        .select()
        .from(events)
        .where(eq(events.userId, currentUser(request).id))
        .orderBy(desc(events.createdAt))
        .limit(request.query.limit);
      return { items: rows.map((e) => ({ id: e.id, actor: e.actor, type: e.type, data: e.data, createdAt: e.createdAt.toISOString() })) };
    },
  );
};
