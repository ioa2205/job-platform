/**
 * Vacancy postings under /api/v1/employer/companies/:companyId/postings (EMPLOYER_ADMIN_PLAN.md M3 step 5).
 * Registered inside `employerRoutes`, so the EMPLOYER_SIDE flag and sign-in come first; every route then checks
 * membership with `companyAccess` and looks the posting up by its id and the company id together.
 */
import { and, desc, eq } from "drizzle-orm";
import type { FastifyRequest } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { db } from "../../db/client.js";
import { postings, type PostingContent } from "../../db/schema.js";
import { aiProvider } from "../../ai/index.js";
import type { AiPart } from "../../ai/types.js";
import { config } from "../../config.js";
import { ApiError, badRequest } from "../../http/errors.js";
import { sniffFileType } from "../../lib/storage.js";
import { currentUser } from "../../http/security.js";
import { recordEvent } from "../events/service.js";
import { companyAccess, type Company, DECIDING_ROLES } from "./access.js";
import { PostingCounts, postingCounts, postingSeries, SeriesDay } from "./activity.js";
import { employerAiAvailable } from "./assistant/ai.js";
import { dismissSuggestion, runCheck } from "./assistant/check.js";
import { draftFromNotes, MAX_PHOTOS, NOTES_MAX, NOTES_MIN, PHOTO_MAX_BYTES } from "./assistant/draft.js";
import { payHint } from "./assistant/pay-hint.js";
import { recheckAfterChange, reviewedOpenCount } from "./assistant/review.js";
import { takeCompanyQuota } from "./company-rate.js";
import { readPost, refuseTooManyDrafts } from "./drafts.js";
import {
  cleanContent,
  contentFromExtracted,
  PostingContentSchema,
  postingChecks,
  publishProblems,
  withRequirements,
} from "./posting-content.js";
import { AssistOut, assistFor, assistOut, CheckOut, checkOut, openSuggested, SUGGESTED_FIELDS } from "./posting-assist.js";
import {
  EXTEND_GRACE_DAYS,
  postingProblems,
  extendPosting,
  pausePosting,
  postingNotFound,
  publishPosting,
  type Actor,
  type Posting,
} from "./publish.js";
import { closePreview, closeVacancy } from "./closing.js";
import { QUESTION_KEYS } from "./questions.js";
import { shownDiagnostics } from "./diagnostics.js";

const Status = z.enum(["draft", "pending_review", "published", "paused", "closed", "rejected"]);

/** The stored content as returned; mirrors PostingContentSchema without its input transforms. */
export const PostingContentOut = z.object({
  title: z.string().optional(),
  description: z.string().optional(),
  responsibilities: z.array(z.string()).optional(),
  // Written by the server from mustHaves and niceToHaves; read-only.
  requirements: z.array(z.string()).optional(),
  mustHaves: z.array(z.string()).optional(),
  niceToHaves: z.array(z.string()).optional(),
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
  // H9: screening questions. Standard ones carry only their key; the editor shows their text in the reader's language.
  questions: z
    .array(
      z.object({
        id: z.string(),
        type: z.enum(["standard", "yes_no", "text"]),
        key: z.enum(QUESTION_KEYS).optional(),
        text: z.string().optional(),
        mustBeYes: z.boolean().optional(),
      }),
    )
    .optional(),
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
  // Field codes, plus "suggested" while the assistant's proposed lines are neither kept nor removed.
  missing: z.array(z.string()),
  canExtend: z.boolean(),
  // The writing assistant (HIRING_PLAN.md H2): suggested lines, what a draft left out, the current check.
  assist: AssistOut,
  // H12: who is responsible for it and the colleagues on its team (members' ids; names come from the team list).
  ownerUserId: z.uuid().nullable(),
  team: z.array(z.uuid()),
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
    missing: postingProblems(p, p.content, now),
    canExtend,
    assist: assistOut(p),
    ownerUserId: p.ownerUserId,
    team: p.team,
  };
}

/** H10: what to change on a live vacancy, from the daily rules. */
const Diagnostics = z.object({
  computedAt: z.string(),
  items: z.array(
    z.object({
      code: z.enum([
        "few_fit",
        "pay_below_market",
        "pay_missing",
        "low_open_rate",
        "low_apply_rate",
        "language_gate",
        "too_many_must_haves",
        "slow_answers",
      ]),
      field: z.string().nullable(),
      params: z.record(z.string(), z.union([z.string(), z.number()])),
    }),
  ),
});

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

/** Per-company hourly limits of the writing assistant (HIRING_PLAN.md H2). */
export const ASSIST_LIMITS = { draft: 20, check: 30, payHint: 60 } as const;

type Photo = Extract<AiPart, { type: "image" }>;
const NotesSchema = z
  .string()
  .trim()
  .min(NOTES_MIN)
  .max(NOTES_MAX)
  .refine((v) => !v.includes("\0"), "Invalid text");

/**
 * The notes and photos of "Tell me in a few words": JSON `{ notes }`, or multipart with a `notes` field and up to two
 * `photos` (JPG, PNG or WebP by their content, 5 MB each). Photos are only sent to the model, never stored.
 */
async function readDraftInput(request: FastifyRequest): Promise<{ notes: string; photos: Photo[] }> {
  let notes: unknown;
  const photos: Photo[] = [];
  if (request.isMultipart()) {
    try {
      for await (const part of request.parts({ limits: { fileSize: PHOTO_MAX_BYTES, files: MAX_PHOTOS, fields: 3 } })) {
        if (part.type === "file") {
          const data = await part.toBuffer();
          const mediaType = sniffFileType(data);
          if (mediaType !== "image/jpeg" && mediaType !== "image/png" && mediaType !== "image/webp") {
            throw new ApiError(415, "unsupported_file", "Photos must be JPG, PNG or WebP images");
          }
          photos.push({ type: "image", mediaType, data: data.toString("base64") });
        } else if (part.fieldname === "notes") notes = part.value;
      }
    } catch (error) {
      const code = error instanceof Error && "code" in error ? String(error.code) : "";
      if (code === "FST_REQ_FILE_TOO_LARGE") throw new ApiError(413, "photo_too_large", "Choose photos smaller than 5 MB");
      if (code === "FST_FILES_LIMIT") throw badRequest("Attach at most 2 photos");
      throw error;
    }
  } else notes = (request.body as { notes?: unknown } | null)?.notes;
  const parsed = NotesSchema.safeParse(notes);
  if (!parsed.success) throw badRequest(`Write ${NOTES_MIN}–${NOTES_MAX} characters about the job`);
  return { notes: parsed.data, photos };
}

const AssistAction = z.discriminatedUnion("action", [
  // Keep one suggested line (field and index), every one in a list (field), or all of them (neither).
  z.object({
    action: z.literal("keep"),
    field: z.enum(SUGGESTED_FIELDS).optional(),
    index: z.number().int().min(0).max(30).optional(),
  }),
  // Remove one suggested line from the content.
  z.object({ action: z.literal("remove"), field: z.enum(SUGGESTED_FIELDS), index: z.number().int().min(0).max(30) }),
  // The "I left out…" notes were read.
  z.object({ action: z.literal("clear_left_out") }),
]);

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
      const { company } = await companyAccess(request, request.params.companyId, { write: true, roles: DECIDING_ROLES });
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
        description:
          "The company's postings, most recently changed first, each with its counts (HIRING_PLAN.md H1): applicants " +
          "(withdrawn left out), new, waiting more than three days, by stage, suggestedTo (null below 10, rounded down), " +
          "openedBy, linkOpens, answeredShare (null below 5 applicants), medianAnswerDays (null below 5 answered), daysLeft.",
        querystring: z.object({ status: Status.optional() }),
        response: { 200: z.object({ items: z.array(PostingOut.extend({ counts: PostingCounts })) }) },
      },
    },
    async (request) => {
      const { company } = await companyAccess(request, request.params.companyId, { roles: DECIDING_ROLES });
      const rows = await db
        .select()
        .from(postings)
        .where(and(eq(postings.companyId, company.id), request.query.status ? eq(postings.status, request.query.status) : undefined))
        .orderBy(desc(postings.updatedAt), desc(postings.id))
        .limit(200);
      const counts = await postingCounts(company.id, rows);
      return { items: rows.map((p) => ({ ...out(p, company), counts: counts.get(p.id)! })) };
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
      const { company } = await companyAccess(request, request.params.companyId, { write: true, roles: DECIDING_ROLES });
      await refuseTooManyDrafts(company.id);
      const [created] = await db
        .insert(postings)
        .values({
          companyId: company.id,
          createdBy: currentUser(request).id,
          ownerUserId: currentUser(request).id,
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
    {
      schema: {
        tags: ["employer"],
        description:
          "One posting with the same counts as the list, and series: the last 30 days (oldest first) of signed-in opens, " +
          "link opens and applications. reviewable: open applicants the assistant would check again if the must-haves " +
          "changed (at most 200; 0 without AI), for the editor's warning. diagnostics (H10): for a live vacancy, the first " +
          "two of the daily rule-based diagnoses (code, the editor field to change, params); null before the first run.",
        params: PostingParams,
        response: {
          200: One.extend({
            counts: PostingCounts,
            series: z.array(SeriesDay),
            reviewable: z.number().int(),
            diagnostics: Diagnostics.nullable(),
          }),
        },
      },
    },
    async (request) => {
      const { company } = await companyAccess(request, request.params.companyId, { roles: DECIDING_ROLES });
      const posting = await findPosting(company.id, request.params.postingId);
      const [counts, series, reviewable] = await Promise.all([
        postingCounts(company.id, [posting]),
        postingSeries(company.id, posting),
        employerAiAvailable(company) ? reviewedOpenCount(company.id, posting.id) : 0,
      ]);
      return {
        posting: out(posting, company),
        counts: counts.get(posting.id)!,
        series,
        reviewable,
        diagnostics: shownDiagnostics(posting),
      };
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
          "keep their state. Closed and refused postings cannot be changed. When the must-haves, nice-to-haves, years " +
          "or languages change, open applicants are checked again against them (rechecking: how many were queued).",
        params: PostingParams,
        body: z.object({ content: PostingContentSchema }),
        response: { 200: One.extend({ rechecking: z.number().int() }) },
      },
    },
    async (request) => {
      const { company } = await companyAccess(request, request.params.companyId, { write: true, roles: DECIDING_ROLES });
      const posting = await findPosting(company.id, request.params.postingId);
      const content: PostingContent = cleanContent(request.body.content);
      if (posting.status === "closed" || posting.status === "rejected") throw notEditable();
      // HIRING_PLAN.md H3 step 3: a changed checklist re-checks open applicants (never final ones; at most 200).
      const recheck = (saved: Posting) => recheckAfterChange(company, saved.id, posting.content, saved.content);
      if (posting.status === "published") {
        const result = await publishPosting(company.id, posting.id, actorOf(request), { from: ["published"], content });
        return { posting: out(result.posting, company), rechecking: await recheck(result.posting) };
      }
      if (posting.status !== "draft") {
        const problems = publishProblems(content);
        if (problems.length) {
          throw new ApiError(422, "posting_incomplete", "Fill in the missing parts before saving", { fields: problems });
        }
      }
      const [updated] = await db
        .update(postings)
        .set({ content, assist: assistFor(posting.assist, content), updatedAt: new Date() })
        .where(and(eq(postings.id, posting.id), eq(postings.companyId, company.id), eq(postings.status, posting.status)))
        .returning();
      if (!updated) throw new ApiError(409, "invalid_transition", "The posting changed meanwhile. Reload it.");
      return { posting: out(updated, company), rechecking: await recheck(updated) };
    },
  );

  app.delete(
    "/companies/:companyId/postings/:postingId",
    { schema: { tags: ["employer"], description: "Deletes a draft. Other postings are closed instead.", params: PostingParams } },
    async (request, reply) => {
      const { company } = await companyAccess(request, request.params.companyId, { write: true, roles: DECIDING_ROLES });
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
        const { company } = await companyAccess(request, request.params.companyId, { write: true, roles: DECIDING_ROLES });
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
        const { company } = await companyAccess(request, request.params.companyId, { write: true, roles: DECIDING_ROLES });
        const result = await publishPosting(company.id, request.params.postingId, actorOf(request), { from: [...from] });
        return { posting: out(result.posting, company), outcome: result.outcome };
      },
    );
  }

  app.post(
    "/companies/:companyId/postings/draft",
    {
      config: { rateLimit: { max: 30, timeWindow: "1 hour" } },
      schema: {
        tags: ["employer"],
        description:
          '"Tell me in a few words": creates a draft written by the assistant from the notes (10–2,000 characters) and up ' +
          "to 2 photos of a notice (multipart field `photos`; or JSON `{ notes }`). Facts come only from the notes; " +
          "proposed lines come back in assist.suggested and must be kept or removed before publishing; exclusionary " +
          "criteria are left out and listed in assist.leftOut. Without AI the notes become the description " +
          "(drafted: false, with the reason). 20 an hour per company.",
        params: CompanyParams,
        consumes: ["multipart/form-data", "application/json"],
        response: {
          201: z.object({
            posting: PostingOut,
            drafted: z.boolean(),
            reason: z.enum(["unavailable", "budget_exceeded", "failed"]).nullable(),
          }),
        },
      },
    },
    async (request, reply) => {
      const { company } = await companyAccess(request, request.params.companyId, { write: true, roles: DECIDING_ROLES });
      const input = await readDraftInput(request);
      await refuseTooManyDrafts(company.id);
      takeCompanyQuota(company.id, "draft", ASSIST_LIMITS.draft);
      const userId = currentUser(request).id;
      // A model that cannot read images still writes from the notes.
      const photos = aiProvider()?.supportsImages ? input.photos : [];
      const result = await draftFromNotes(company, userId, input.notes, photos);
      const [created] = await db
        .insert(postings)
        .values({
          companyId: company.id,
          createdBy: userId,
          ownerUserId: userId,
          content: result.ok ? result.content : cleanContent({ description: input.notes }),
          sourceText: result.ok && result.transcript ? `${input.notes}\n\n${result.transcript}`.slice(0, 20000) : input.notes,
          assist: result.ok && (result.assist.suggested.length || result.assist.leftOut.length) ? result.assist : null,
        })
        .returning();
      await recordEvent({
        userId,
        actor: "employer",
        type: "posting.created",
        entityType: "posting",
        entityId: created!.id,
        data: { companyId: company.id, via: "notes", drafted: result.ok, photos: photos.length },
      });
      return reply.status(201).send({ posting: out(created!, company), drafted: result.ok, reason: result.ok ? null : result.reason });
    },
  );

  app.get(
    "/companies/:companyId/postings/pay-hint",
    {
      config: { rateLimit: { max: 120, timeWindow: "1 hour" } },
      schema: {
        tags: ["employer"],
        description:
          "What similar vacancies of other companies paid in the last 90 days, monthly so'm: the city with at least 8 " +
          "salaries, else the whole country with at least 8, else null. usdUzsRate converts to the posting's currency. " +
          "No AI. 60 an hour per company.",
        params: CompanyParams,
        querystring: z.object({ title: z.string().trim().max(120), city: z.string().trim().max(80).optional() }),
        response: {
          200: z.object({
            hint: z
              .object({
                scope: z.enum(["city", "country"]),
                sample: z.number().int(),
                p25: z.number(),
                median: z.number(),
                p75: z.number(),
              })
              .nullable(),
            usdUzsRate: z.number(),
          }),
        },
      },
    },
    async (request) => {
      const { company } = await companyAccess(request, request.params.companyId, { roles: DECIDING_ROLES });
      takeCompanyQuota(company.id, "pay-hint", ASSIST_LIMITS.payHint);
      const hint = await payHint({ title: request.query.title, city: request.query.city, companyId: company.id });
      return { hint, usdUzsRate: config.USD_UZS_RATE };
    },
  );

  app.post(
    "/companies/:companyId/postings/:postingId/check",
    {
      config: { rateLimit: { max: 60, timeWindow: "1 hour" } },
      schema: {
        tags: ["employer"],
        description:
          "The assistant's check before publishing: rule codes (no AI) and one model call per content version, cached " +
          "until the content changes. Suggestions never block publishing. 30 an hour per company.",
        params: PostingParams,
        response: { 200: CheckOut },
      },
    },
    async (request) => {
      const { company } = await companyAccess(request, request.params.companyId, { write: true, roles: DECIDING_ROLES });
      const posting = await findPosting(company.id, request.params.postingId);
      if (posting.status === "closed" || posting.status === "rejected") throw notEditable();
      takeCompanyQuota(company.id, "check", ASSIST_LIMITS.check);
      const check = await runCheck(posting, company, currentUser(request).id, { aiAvailable: employerAiAvailable(company) });
      return checkOut(check);
    },
  );

  app.post(
    "/companies/:companyId/postings/:postingId/check/:suggestionId/dismiss",
    {
      config: { rateLimit: { max: 300, timeWindow: "1 hour" } },
      schema: {
        tags: ["employer"],
        description: "Hides one suggestion for this content version. 404 when the content changed since the check.",
        params: PostingParams.extend({ suggestionId: z.string().min(1).max(160) }),
        response: { 200: CheckOut },
      },
    },
    async (request) => {
      const { company } = await companyAccess(request, request.params.companyId, { write: true, roles: DECIDING_ROLES });
      const posting = await findPosting(company.id, request.params.postingId);
      const check = await dismissSuggestion(posting, request.params.suggestionId);
      if (!check) throw new ApiError(404, "not_found", "Suggestion not found");
      return checkOut(check);
    },
  );

  app.post(
    "/companies/:companyId/postings/:postingId/assist",
    {
      config: { rateLimit: { max: 300, timeWindow: "1 hour" } },
      schema: {
        tags: ["employer"],
        description:
          "Keep or remove the assistant's suggested lines of a draft (keep: one, a whole list, or all), or clear the " +
          "notes about what it left out. Removing changes the content.",
        params: PostingParams,
        body: AssistAction,
        response: { 200: One },
      },
    },
    async (request) => {
      const { company } = await companyAccess(request, request.params.companyId, { write: true, roles: DECIDING_ROLES });
      const body = request.body;
      const updated = await db.transaction(async (tx) => {
        const [posting] = await tx
          .select()
          .from(postings)
          .where(and(eq(postings.id, request.params.postingId), eq(postings.companyId, company.id)))
          .for("update");
        if (!posting) throw postingNotFound();
        if (posting.status !== "draft") throw new ApiError(409, "invalid_transition", "Only a draft has suggested lines");
        const open = openSuggested(posting);
        let content = posting.content;
        let suggested = open;
        if (body.action === "keep") {
          suggested = open.filter(
            (s) => (body.field !== undefined && s.field !== body.field) || (body.index !== undefined && s.index !== body.index),
          );
        } else if (body.action === "remove") {
          const target = open.find((s) => s.field === body.field && s.index === body.index);
          if (!target) throw new ApiError(404, "not_found", "Suggested line not found");
          content = withRequirements({ ...content, [body.field]: (content[body.field] ?? []).filter((_, i) => i !== body.index) });
          suggested = open.filter((s) => s !== target);
        }
        const assist = {
          ...posting.assist,
          suggested: suggested.map(({ field, text }) => ({ field, text })),
          leftOut: body.action === "clear_left_out" ? [] : (posting.assist?.leftOut ?? []),
        };
        const [row] = await tx
          .update(postings)
          .set({ assist: assistFor(assist, content), ...(content !== posting.content ? { content, updatedAt: new Date() } : {}) })
          .where(eq(postings.id, posting.id))
          .returning();
        return row!;
      });
      return { posting: out(updated, company) };
    },
  );

  app.post(
    "/companies/:companyId/postings/:postingId/duplicate",
    {
      config: { rateLimit: { max: 60, timeWindow: "1 hour" } },
      schema: {
        tags: ["employer"],
        description: '"Post again": a closed posting becomes a new draft with the same text; the deadline is cleared.',
        params: PostingParams,
        response: { 201: One },
      },
    },
    async (request, reply) => {
      const { company } = await companyAccess(request, request.params.companyId, { write: true, roles: DECIDING_ROLES });
      const source = await findPosting(company.id, request.params.postingId);
      if (source.status !== "closed") throw new ApiError(409, "invalid_transition", "Only a closed vacancy can be posted again");
      await refuseTooManyDrafts(company.id);
      const userId = currentUser(request).id;
      const [created] = await db
        .insert(postings)
        .values({
          companyId: company.id,
          createdBy: userId,
          ownerUserId: userId,
          team: source.team,
          content: withRequirements({ ...source.content, deadline: null }),
          sourceText: source.sourceText,
        })
        .returning();
      await recordEvent({
        userId,
        actor: "employer",
        type: "posting.created",
        entityType: "posting",
        entityId: created!.id,
        data: { companyId: company.id, via: "duplicate", from: source.id },
      });
      return reply.status(201).send({ posting: out(created!, company) });
    },
  );

  transition("pause", "A live vacancy leaves the feed until it is resumed.", (c, p, a) => pausePosting(c, p, a));
  const Kept = z.object({ id: z.uuid(), fullName: z.string().nullable(), stage: z.enum(["interview", "offer"]) });

  app.get(
    "/companies/:companyId/postings/:postingId/close-preview",
    {
      schema: {
        tags: ["employer"],
        description:
          "What closing would touch, for the close dialog: waiting (new, viewed, shortlisted or contacted), kept (people at " +
          "interview or offer, never changed automatically; at most 100) and interviews (proposed or accepted invitations " +
          "that cancelInterviews would cancel). waiting counts platform applicants only; added counts the waiting people the " +
          "employer added (HIRING_PLAN.md H6), whom tellWaiting moves too, without any message: the employer tells them.",
        params: PostingParams,
        response: {
          200: z.object({ waiting: z.number().int(), added: z.number().int(), kept: z.array(Kept), interviews: z.number().int() }),
        },
      },
    },
    async (request) => {
      const { company } = await companyAccess(request, request.params.companyId, { roles: DECIDING_ROLES });
      return closePreview(company.id, request.params.postingId);
    },
  );

  app.post(
    "/companies/:companyId/postings/:postingId/close",
    {
      config: { rateLimit: { max: 120, timeWindow: "1 hour" } },
      schema: {
        tags: ["employer"],
        description:
          "Closes the posting for good; its vacancy leaves the feed. tellWaiting: everyone new, viewed, shortlisted or " +
          "contacted is told now (Not a fit with position_filled for filled, vacancy_closed otherwise). Without it, they " +
          "move to closed 14 days later. People the employer added move the same way but hear nothing from us. People at " +
          "interview or offer are never changed; kept lists them. " +
          "cancelInterviews: proposed and accepted interview invitations are cancelled and the candidates told. Both " +
          "default to false.",
        params: PostingParams,
        body: z.object({
          reason: z.enum(["filled", "cancelled", "other"]),
          tellWaiting: z.boolean().default(false),
          cancelInterviews: z.boolean().default(false),
        }),
        response: {
          200: One.extend({ told: z.number().int(), kept: z.array(Kept), interviewsCancelled: z.number().int() }),
        },
      },
    },
    async (request) => {
      const { company } = await companyAccess(request, request.params.companyId, { write: true, roles: DECIDING_ROLES });
      const result = await closeVacancy(company.id, request.params.postingId, actorOf(request), request.body);
      return { ...result, posting: out(result.posting, company) };
    },
  );
  transition("extend", "Still hiring: 30 more days for a live vacancy, or reopens one that expired in the last 14 days.", (c, p, a) =>
    extendPosting(c, p, a),
  );
};
