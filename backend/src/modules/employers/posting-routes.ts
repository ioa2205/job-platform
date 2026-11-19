/**
 * Vacancy postings under /api/v1/employer/companies/:companyId/postings (EMPLOYER_ADMIN_PLAN.md M3 step 5).
 * Registered inside `employerRoutes`, so the EMPLOYER_SIDE flag and sign-in come first; every route then checks
 * membership with `companyAccess` and looks the posting up by its id and the company id together.
 */
import { and, desc, eq, sql } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { db } from "../../db/client.js";
import { postings, type PostingContent } from "../../db/schema.js";
import { ApiError } from "../../http/errors.js";
import { currentUser } from "../../http/security.js";
import { logger } from "../../logger.js";
import { recordEvent } from "../events/service.js";
import { deterministicExtract, extractVacancies, type ExtractionResult } from "../vacancies/extract.js";
import { companyAccess, type Company } from "./access.js";
import { employerAiAvailable, employerScope } from "./assistant/ai.js";
import { cleanContent, contentFromExtracted, PostingContentSchema, postingChecks, publishProblems } from "./posting-content.js";
import {
  closePosting,
  EXTEND_GRACE_DAYS,
  extendPosting,
  pausePosting,
  postingNotFound,
  publishPosting,
  type Actor,
  type Posting,
} from "./publish.js";

export const MAX_DRAFTS = 50;

const Status = z.enum(["draft", "pending_review", "published", "paused", "closed", "rejected"]);

/** The stored content as returned; mirrors PostingContentSchema without its input transforms. */
export const PostingContentOut = z.object({
  title: z.string().optional(),
  description: z.string().optional(),
  responsibilities: z.array(z.string()).optional(),
  requirements: z.array(z.string()).optional(),
  benefits: z.array(z.string()).optional(),
  skills: z.array(z.string()).optional(),
  languagesRequired: z.array(z.string()).optional(),
  salaryMin: z.number().nullable().optional(),
  salaryMax: z.number().nullable().optional(),
  salaryCurrency: z.enum(["UZS", "USD", "EUR", "RUB"]).nullable().optional(),
  salaryPeriod: z.enum(["month", "hour", "day", "week", "year", "project"]).nullable().optional(),
  salaryGross: z.boolean().nullable().optional(),
  salaryNegotiable: z.boolean().optional(),
  city: z.string().nullable().optional(),
  locationText: z.string().nullable().optional(),
  workFormat: z.enum(["office", "remote", "hybrid"]).nullable().optional(),
  schedule: z.enum(["full_time", "part_time", "shift", "flexible"]).nullable().optional(),
  experienceYearsMin: z.number().nullable().optional(),
  deadline: z.string().nullable().optional(),
  extraContacts: z.array(z.object({ type: z.enum(["phone", "telegram"]), value: z.string() })).optional(),
});

export const PostingOut = z.object({
  id: z.uuid(),
  companyId: z.uuid(),
  status: Status,
  // "claimed" when the company took over a vacancy the platform collected (M8).
  origin: z.enum(["direct", "claimed"]),
  content: PostingContentOut,
  vacancyId: z.uuid().nullable(),
  reviewReason: z.string().nullable(),
  closedReason: z.enum(["filled", "cancelled", "expired", "other"]).nullable(),
  publishedAt: z.string().nullable(),
  expiresAt: z.string().nullable(),
  lastConfirmedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  // What a candidate will notice (codes), and what still stops publishing (field codes).
  checks: z.array(z.string()),
  missing: z.array(z.string()),
  canExtend: z.boolean(),
});

const iso = (d: Date | null) => (d ? d.toISOString() : null);

export function postingOut(p: Posting, companyName: string, now = new Date()) {
  const canExtend =
    p.status === "published" ||
    (p.status === "closed" &&
      p.closedReason === "expired" &&
      !!p.expiresAt &&
      p.expiresAt.getTime() > now.getTime() - EXTEND_GRACE_DAYS * 86_400_000);
  return {
    id: p.id,
    companyId: p.companyId,
    status: p.status,
    origin: p.origin,
    content: p.content,
    vacancyId: p.vacancyId,
    reviewReason: p.reviewReason,
    closedReason: p.closedReason,
    publishedAt: iso(p.publishedAt),
    expiresAt: iso(p.expiresAt),
    lastConfirmedAt: iso(p.lastConfirmedAt),
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
    checks: postingChecks(p.content, companyName),
    missing: publishProblems(p.content, now),
    canExtend,
  };
}

const CompanyParams = z.object({ companyId: z.uuid() });
const PostingParams = z.object({ companyId: z.uuid(), postingId: z.uuid() });
const One = z.object({ posting: PostingOut });
const Published = z.object({ posting: PostingOut, outcome: z.enum(["published", "pending_review"]) });

async function findPosting(companyId: string, postingId: string): Promise<Posting> {
  const row = await db.query.postings.findFirst({ where: and(eq(postings.id, postingId), eq(postings.companyId, companyId)) });
  if (!row) throw postingNotFound();
  return row;
}

const notEditable = () => new ApiError(409, "invalid_transition", "A closed or refused posting cannot be changed");

/**
 * Reads a pasted post: the rule parser first, a model only when that finds nothing (zero or one AI call). No model
 * configured, an exhausted allowance or a model error all mean "fill the form yourself", never an error.
 */
/**
 * Rules first; at most one AI call, in the employer budget (the company's cap and the global employer allowance,
 * never the member's own candidate allowance). With `EMPLOYER_AI=off` only the rules run.
 */
async function readPost(text: string, company: Company, userId: string): Promise<ExtractionResult | null> {
  const input = { text, images: [], url: null };
  const rules = deterministicExtract(input);
  if (rules) return rules;
  if (!employerAiAvailable(company)) return null;
  try {
    return await extractVacancies(input, userId, { reason: "employer_posting", ...employerScope(company) });
  } catch (err) {
    logger.info({ err: err instanceof Error ? err.message : err }, "Pasted post could not be read");
    return null;
  }
}

export const postingRoutes: FastifyPluginAsyncZod = async (app) => {
  const actorOf = (request: Parameters<typeof currentUser>[0]): Actor => ({ userId: currentUser(request).id, kind: "employer" });
  const out = (p: Posting, company: Company) => postingOut(p, company.name);

  app.post(
    "/companies/:companyId/postings/parse",
    {
      config: { rateLimit: { max: 10, timeWindow: "1 hour" } },
      schema: {
        tags: ["employer"],
        description:
          "Fills the posting form from a pasted post. content is null when the text is not a vacancy or could not be " +
          "read; more is how many other vacancies the text contained. Uses at most one AI call.",
        params: CompanyParams,
        body: z.object({ text: z.string().trim().min(1).max(20000) }),
        response: { 200: z.object({ content: PostingContentOut.nullable(), more: z.number().int().min(0) }) },
      },
    },
    async (request) => {
      const { company } = await companyAccess(request, request.params.companyId, { write: true });
      const result = await readPost(request.body.text, company, currentUser(request).id);
      const found = result?.kind === "vacancy" ? result.vacancies : [];
      if (!found.length) return { content: null, more: 0 };
      return { content: contentFromExtracted(found[0]!, request.body.text), more: found.length - 1 };
    },
  );

  app.get(
    "/companies/:companyId/postings",
    {
      schema: {
        tags: ["employer"],
        params: CompanyParams,
        querystring: z.object({ status: Status.optional() }),
        response: { 200: z.object({ items: z.array(PostingOut) }) },
      },
    },
    async (request) => {
      const { company } = await companyAccess(request, request.params.companyId);
      const rows = await db
        .select()
        .from(postings)
        .where(and(eq(postings.companyId, company.id), request.query.status ? eq(postings.status, request.query.status) : undefined))
        .orderBy(desc(postings.updatedAt), desc(postings.id))
        .limit(200);
      return { items: rows.map((p) => out(p, company)) };
    },
  );

  app.post(
    "/companies/:companyId/postings",
    {
      config: { rateLimit: { max: 60, timeWindow: "1 hour" } },
      schema: {
        tags: ["employer"],
        description: "Creates a draft. The content may be incomplete; drafts are never shown to candidates.",
        params: CompanyParams,
        body: z.object({
          content: PostingContentSchema.default({}),
          sourceText: z.string().trim().max(20000).nullable().optional(),
        }),
        response: { 201: One },
      },
    },
    async (request, reply) => {
      const { company } = await companyAccess(request, request.params.companyId, { write: true });
      const [drafts] = await db
        .select({ n: sql<number>`count(*)::int` })
        .from(postings)
        .where(and(eq(postings.companyId, company.id), eq(postings.status, "draft")));
      if ((drafts?.n ?? 0) >= MAX_DRAFTS) throw new ApiError(409, "too_many_drafts", "Finish or delete some drafts first");
      const [created] = await db
        .insert(postings)
        .values({
          companyId: company.id,
          createdBy: currentUser(request).id,
          content: cleanContent(request.body.content),
          sourceText: request.body.sourceText || null,
        })
        .returning();
      await recordEvent({
        userId: currentUser(request).id,
        actor: "employer",
        type: "posting.created",
        entityType: "posting",
        entityId: created!.id,
        data: { companyId: company.id },
      });
      return reply.status(201).send({ posting: out(created!, company) });
    },
  );

  app.get(
    "/companies/:companyId/postings/:postingId",
    { schema: { tags: ["employer"], params: PostingParams, response: { 200: One } } },
    async (request) => {
      const { company } = await companyAccess(request, request.params.companyId);
      return { posting: out(await findPosting(company.id, request.params.postingId), company) };
    },
  );

  app.patch(
    "/companies/:companyId/postings/:postingId",
    {
      config: { rateLimit: { max: 600, timeWindow: "1 hour" } },
      schema: {
        tags: ["employer"],
        description:
          "Saves the content. A draft may be incomplete. A live posting needs complete content and goes through the " +
          "publishing checks again (it may go back to review); paused and waiting postings need complete content and " +
          "keep their state. Closed and refused postings cannot be changed.",
        params: PostingParams,
        body: z.object({ content: PostingContentSchema }),
        response: { 200: One },
      },
    },
    async (request) => {
      const { company } = await companyAccess(request, request.params.companyId, { write: true });
      const posting = await findPosting(company.id, request.params.postingId);
      const content: PostingContent = cleanContent(request.body.content);
      if (posting.status === "closed" || posting.status === "rejected") throw notEditable();
      if (posting.status === "published") {
        const result = await publishPosting(company.id, posting.id, actorOf(request), { from: ["published"], content });
        return { posting: out(result.posting, company) };
      }
      if (posting.status !== "draft") {
        const problems = publishProblems(content);
        if (problems.length) {
          throw new ApiError(422, "posting_incomplete", "Fill in the missing parts before saving", { fields: problems });
        }
      }
      const [updated] = await db
        .update(postings)
        .set({ content, updatedAt: new Date() })
        .where(and(eq(postings.id, posting.id), eq(postings.companyId, company.id), eq(postings.status, posting.status)))
        .returning();
      if (!updated) throw new ApiError(409, "invalid_transition", "The posting changed meanwhile. Reload it.");
      return { posting: out(updated, company) };
    },
  );

  app.delete(
    "/companies/:companyId/postings/:postingId",
    { schema: { tags: ["employer"], description: "Deletes a draft. Other postings are closed instead.", params: PostingParams } },
    async (request, reply) => {
      const { company } = await companyAccess(request, request.params.companyId, { write: true });
      const [deleted] = await db
        .delete(postings)
        .where(and(eq(postings.id, request.params.postingId), eq(postings.companyId, company.id), eq(postings.status, "draft")))
        .returning({ id: postings.id });
      if (!deleted) {
        await findPosting(company.id, request.params.postingId);
        throw new ApiError(409, "invalid_transition", "Only a draft can be deleted");
      }
      return reply.status(204).send();
    },
  );

  const transition = (
    path: string,
    description: string,
    run: (companyId: string, postingId: string, actor: Actor, body: { reason?: "filled" | "cancelled" | "other" }) => Promise<Posting>,
    body?: z.ZodType,
  ) =>
    app.post(
      `/companies/:companyId/postings/:postingId/${path}`,
      {
        config: { rateLimit: { max: 120, timeWindow: "1 hour" } },
        schema: { tags: ["employer"], description, params: PostingParams, ...(body ? { body } : {}), response: { 200: One } },
      },
      async (request) => {
        const { company } = await companyAccess(request, request.params.companyId, { write: true });
        const posting = await run(company.id, request.params.postingId, actorOf(request), (request.body ?? {}) as { reason?: never });
        return { posting: out(posting, company) };
      },
    );

  for (const [path, from] of [
    ["publish", ["draft"]],
    ["resume", ["paused"]],
  ] as const) {
    app.post(
      `/companies/:companyId/postings/:postingId/${path}`,
      {
        config: { rateLimit: { max: 120, timeWindow: "1 hour" } },
        schema: {
          tags: ["employer"],
          description:
            "Goes live, or waits for an admin: always when the text shows risk signs, and while the company is not " +
            "verified. Refused for a suspended company (company_suspended), at the live-vacancy limit (posting_limit) " +
            "and when something required is missing (posting_incomplete, details.fields).",
          params: PostingParams,
          response: { 200: Published },
        },
      },
      async (request) => {
        const { company } = await companyAccess(request, request.params.companyId, { write: true });
        const result = await publishPosting(company.id, request.params.postingId, actorOf(request), { from: [...from] });
        return { posting: out(result.posting, company), outcome: result.outcome };
      },
    );
  }

  transition("pause", "A live vacancy leaves the feed until it is resumed.", (c, p, a) => pausePosting(c, p, a));
  transition(
    "close",
    "Closes the posting for good. Its vacancy leaves the feed.",
    (c, p, a, body) => closePosting(c, p, a, body.reason!),
    z.object({ reason: z.enum(["filled", "cancelled", "other"]) }),
  );
  transition("extend", "Still hiring: 30 more days for a live vacancy, or reopens one that expired in the last 14 days.", (c, p, a) =>
    extendPosting(c, p, a),
  );
};
