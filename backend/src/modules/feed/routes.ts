import { and, desc, eq, isNull, sql } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { config } from "../../config.js";
import { db } from "../../db/client.js";
import { events, listings, matches, sources, vacancies, vacancyListings } from "../../db/schema.js";
import { ApiError, notFound } from "../../http/errors.js";
import { currentUser, requireUser } from "../../http/security.js";
import { enqueue } from "../../jobs/queue.js";
import { ApplicationError, createApplication } from "../applications/service.js";
import { recordEvent } from "../events/service.js";
import { buildProfile } from "../matching/service.js";
import { scoreMatch } from "../matching/score.js";
import { addVacancyFromCandidate } from "../vacancies/manual.js";

const Note = z.object({ code: z.string(), params: z.record(z.string(), z.union([z.string(), z.number()])).optional() });
const Decision = z.enum(["none", "apply", "save", "skip"]);
const SkipReason = z.enum(["role", "salary", "location", "company", "other"]);

const MatchOut = z.object({
  id: z.uuid(),
  score: z.number(),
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

const ApplyMethod = z.object({ type: z.enum(["telegram", "email", "phone", "url", "form", "hh"]), value: z.string() });
const Flag = z.object({ code: z.string(), severity: z.enum(["info", "warning", "danger"]) });

const VacancySummary = z.object({
  id: z.uuid(),
  title: z.string(),
  company: z.string().nullable(),
  salaryMin: z.number().nullable(),
  salaryMax: z.number().nullable(),
  salaryCurrency: z.string().nullable(),
  salaryPeriod: z.string().nullable(),
  salaryNegotiable: z.boolean(),
  city: z.string().nullable(),
  workFormat: z.string().nullable(),
  schedule: z.string().nullable(),
  flags: z.array(Flag),
  status: z.enum(["active", "expired", "removed"]),
  firstSeenAt: z.string(),
  lastCheckedAt: z.string(),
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
});

type VacancyRow = typeof vacancies.$inferSelect;
type MatchRow = typeof matches.$inferSelect;

const iso = (d: Date | null) => (d ? d.toISOString() : null);

const summary = (v: VacancyRow) => ({
  id: v.id,
  title: v.title,
  company: v.company,
  salaryMin: v.salaryMin,
  salaryMax: v.salaryMax,
  salaryCurrency: v.salaryCurrency,
  salaryPeriod: v.salaryPeriod,
  salaryNegotiable: v.salaryNegotiable,
  city: v.city,
  workFormat: v.workFormat,
  schedule: v.schedule,
  flags: v.flags,
  status: v.status,
  firstSeenAt: v.firstSeenAt.toISOString(),
  lastCheckedAt: v.lastCheckedAt.toISOString(),
});

const matchOut = (m: MatchRow) => ({
  id: m.id,
  score: m.score,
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

export const feedRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook("preHandler", requireUser);

  app.get(
    "/feed",
    {
      schema: {
        tags: ["feed"],
        querystring: z.object({
          tab: z.enum(["new", "saved", "applied", "skipped"]).default("new"),
          limit: z.coerce.number().int().min(1).max(50).default(20),
          offset: z.coerce.number().int().min(0).max(5000).default(0),
        }),
        response: {
          200: z.object({
            items: z.array(z.object({ match: MatchOut, vacancy: VacancySummary })),
            counts: z.object({ new: z.number(), saved: z.number(), applied: z.number(), skipped: z.number() }),
          }),
        },
      },
    },
    async (request) => {
      const user = currentUser(request);
      const { tab, limit, offset } = request.query;
      const decision = tab === "new" ? "none" : tab === "applied" ? "apply" : tab === "saved" ? "save" : "skip";
      const base = and(eq(matches.userId, user.id), isNull(matches.excludedBy), eq(matches.decision, decision));
      const where = tab === "new" ? and(base, eq(vacancies.status, "active")) : base;
      const rows = await db
        .select({ match: matches, vacancy: vacancies })
        .from(matches)
        .innerJoin(vacancies, eq(vacancies.id, matches.vacancyId))
        .where(where)
        .orderBy(...(tab === "new" ? [desc(matches.score), desc(vacancies.firstSeenAt)] : [desc(matches.decidedAt)]))
        .limit(limit)
        .offset(offset);
      const countRows = await db
        .select({ decision: matches.decision, n: sql<number>`count(*)::int` })
        .from(matches)
        .innerJoin(vacancies, eq(vacancies.id, matches.vacancyId))
        .where(
          and(
            eq(matches.userId, user.id),
            isNull(matches.excludedBy),
            sql`(${matches.decision} <> 'none' or ${vacancies.status} = 'active')`,
          ),
        )
        .groupBy(matches.decision);
      const n = (d: string) => countRows.find((c) => c.decision === d)?.n ?? 0;
      return {
        items: rows.map((r) => ({ match: matchOut(r.match), vacancy: summary(r.vacancy) })),
        counts: { new: n("none"), saved: n("save"), applied: n("apply"), skipped: n("skip") },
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
      const v = await db.query.vacancies.findFirst({ where: eq(vacancies.id, request.params.id) });
      if (!v || v.status === "removed") throw notFound("Vacancy");
      let m = await db.query.matches.findFirst({ where: and(eq(matches.userId, user.id), eq(matches.vacancyId, v.id)) });
      if (!m) {
        // Opened directly (e.g. a shared link): score it now so the candidate sees the fit and can decide.
        const r = scoreMatch(await buildProfile(user.id), v, config.USD_UZS_RATE);
        [m] = await db
          .insert(matches)
          .values({
            userId: user.id,
            vacancyId: v.id,
            score: r.score,
            level: r.level,
            reasons: r.reasons,
            gaps: r.gaps,
            unknowns: r.unknowns,
            excludedBy: r.excludedBy,
            notifiedAt: new Date(),
          })
          .onConflictDoNothing()
          .returning();
        m ??= await db.query.matches.findFirst({ where: and(eq(matches.userId, user.id), eq(matches.vacancyId, v.id)) });
      }
      const src = await db
        .select({ url: listings.url, postedAt: listings.postedAt, sourceTitle: sources.title, handle: sources.handle, kind: sources.kind })
        .from(vacancyListings)
        .innerJoin(listings, eq(listings.id, vacancyListings.listingId))
        .innerJoin(sources, eq(sources.id, listings.sourceId))
        .where(eq(vacancyListings.vacancyId, v.id));
      return {
        vacancy: {
          ...summary(v),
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
          sources: src.map((s) => ({
            url: s.kind === "manual" ? null : s.url,
            sourceTitle: s.kind === "telegram_channel" ? (s.sourceTitle ?? `@${s.handle}`) : s.sourceTitle,
            kind: s.kind,
            postedAt: iso(s.postedAt),
          })),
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
        const { application, created } = await createApplication(user.id, m.id);
        if (created) await enqueue("prepare-application", { applicationId: application.id });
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
