/**
 * Reach, translation and past applicants of one posting (HIRING_PLAN.md H10), under
 * /api/v1/employer/companies/:companyId/postings/:postingId. Registered inside `employerRoutes`, so the EMPLOYER_SIDE
 * flag and sign-in come first; every route checks membership with `companyAccess` and finds the posting by its id and
 * the company id together (404 otherwise). None of them calls a model.
 */
import { and, eq } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { db } from "../../db/client.js";
import { postings } from "../../db/schema.js";
import { currentUser } from "../../http/security.js";
import { companyAccess, DECIDING_ROLES } from "./access.js";
import { takeCompanyQuota } from "./company-rate.js";
import { INVITE_BATCH_MAX, INVITE_CALLS_PER_HOUR, invitePastApplicants, PastApplicant, pastApplicants } from "./past-applicants.js";
import { postingReach, REACH_PER_HOUR } from "./posting-reach.js";
import { postingNotFound, type Posting } from "./publish.js";
import { saveTranslation, TRANSLATION_LANGUAGES, TRANSLATION_LIMITS, translationOut } from "./translation.js";

const PostingParams = z.object({ companyId: z.uuid(), postingId: z.uuid() });

async function findPosting(companyId: string, postingId: string): Promise<Posting> {
  const row = await db.query.postings.findFirst({ where: and(eq(postings.id, postingId), eq(postings.companyId, companyId)) });
  if (!row) throw postingNotFound();
  return row;
}

const Text = z
  .string()
  .refine((v) => !v.includes("\0"), "Invalid text")
  .transform((v) => v.trim());
const Lines = z.array(Text.pipe(z.string().min(1).max(TRANSLATION_LIMITS.ITEM_MAX))).max(TRANSLATION_LIMITS.ITEMS_MAX);
const TranslationText = z.object({
  title: Text.pipe(z.string().min(1).max(TRANSLATION_LIMITS.TITLE_MAX)),
  description: Text.pipe(z.string().max(TRANSLATION_LIMITS.DESCRIPTION_MAX)),
  responsibilities: Lines,
  requirements: Lines,
  benefits: Lines,
});
const Language = z.enum(TRANSLATION_LANGUAGES);

export const TranslationOut = z.object({
  // The original's language; null when it is mixed or unknown (then nothing is translated).
  original: z.enum(["uz_latn", "uz_cyrl", "ru", "en"]).nullable(),
  targets: z.array(Language),
  entries: z.array(
    z.object({
      language: Language,
      title: z.string(),
      description: z.string(),
      responsibilities: z.array(z.string()),
      requirements: z.array(z.string()),
      benefits: z.array(z.string()),
      source: z.enum(["machine", "edited"]),
      outdated: z.boolean(),
      replacedEdit: z.boolean(),
      translatedAt: z.string(),
    }),
  ),
  aiAvailable: z.boolean(),
});

export const postingInsightRoutes: FastifyPluginAsyncZod = async (app) => {
  app.post(
    "/companies/:companyId/postings/:postingId/reach",
    {
      config: { rateLimit: { max: 240, timeWindow: "1 hour" } },
      schema: {
        tags: ["employer"],
        description:
          "Who the posting's saved content reaches (HIRING_PLAN.md H10): fits = active candidates who fit at level good or " +
          "better and no rule of theirs excludes it; activeThisWeek = of them, people active in the last 7 days. Both are " +
          "rounded down to tens and null below 10. status: ok; small_platform (too few profiles yet: both null); timeout " +
          "(the 3-second budget ran out: both null); incomplete (no title yet). Cached 10 minutes per content; 30 " +
          "computations an hour per company. No AI, nothing stored.",
        params: PostingParams,
        response: {
          200: z.object({
            status: z.enum(["ok", "small_platform", "timeout", "incomplete"]),
            fits: z.number().int().nullable(),
            activeThisWeek: z.number().int().nullable(),
          }),
        },
      },
    },
    async (request) => {
      const { company } = await companyAccess(request, request.params.companyId, { roles: DECIDING_ROLES });
      const posting = await findPosting(company.id, request.params.postingId);
      const reach = await postingReach(posting, company, { onCompute: () => takeCompanyQuota(company.id, "reach", REACH_PER_HOUR) });
      return { status: reach.status, fits: reach.fits, activeThisWeek: reach.activeThisWeek };
    },
  );

  app.get(
    "/companies/:companyId/postings/:postingId/translation",
    {
      schema: {
        tags: ["employer"],
        description:
          "The vacancy's second language (H10): Uzbek ↔ Russian, both for an English original. Entries appear after the " +
          "vacancy goes live (a background job translates it). outdated: the original changed since, so candidates don't " +
          "see it; replacedEdit: the original changed after an edit and this is a new machine translation to check.",
        params: PostingParams,
        response: { 200: TranslationOut },
      },
    },
    async (request) => {
      const { company } = await companyAccess(request, request.params.companyId, { roles: DECIDING_ROLES });
      const posting = await findPosting(company.id, request.params.postingId);
      return translationOut(posting, company);
    },
  );

  app.put(
    "/companies/:companyId/postings/:postingId/translation/:language",
    {
      config: { rateLimit: { max: 120, timeWindow: "1 hour" } },
      schema: {
        tags: ["employer"],
        description:
          "Saves the employer's translation (source edited: checked by the employer). Each list must have as many lines as " +
          "the original (translation_mismatch); the words go through the scam rules (translation_flagged); a language the " +
          "vacancy is not translated into is translation_language. A live vacancy shows it to candidates at once.",
        params: PostingParams.extend({ language: Language }),
        body: TranslationText,
        response: { 200: TranslationOut },
      },
    },
    async (request) => {
      const { company } = await companyAccess(request, request.params.companyId, { write: true, roles: DECIDING_ROLES });
      const posting = await findPosting(company.id, request.params.postingId);
      const saved = await saveTranslation(posting, company, request.params.language, request.body);
      return translationOut(saved, company);
    },
  );

  app.get(
    "/companies/:companyId/postings/:postingId/past-applicants",
    {
      config: { rateLimit: { max: 120, timeWindow: "1 hour" } },
      schema: {
        tags: ["employer"],
        description:
          "People who applied to this company before and may fit this live vacancy (H10): at most 20, best title match " +
          "first, each with the earlier vacancy, how far they got and the summary of their earlier review. Only people " +
          "who allow invitations, were not hired here, have not applied or been invited to this vacancy, and were not " +
          "invited by this company in the last 14 days. Empty unless the vacancy is live. No AI.",
        params: PostingParams,
        response: { 200: z.object({ items: z.array(PastApplicant) }) },
      },
    },
    async (request) => {
      const { company } = await companyAccess(request, request.params.companyId, { write: true, roles: DECIDING_ROLES });
      const posting = await findPosting(company.id, request.params.postingId);
      return { items: await pastApplicants(company, posting) };
    },
  );

  app.post(
    "/companies/:companyId/postings/:postingId/past-applicants/invite",
    {
      config: { rateLimit: { max: 30, timeWindow: "1 hour" } },
      schema: {
        tags: ["employer"],
        description:
          "Invites the chosen past applicants (at most 20 earlier submission ids) to apply: each gets employer_invitation. " +
          "Every id is checked again; anyone no longer eligible (or another company's id) is skipped as not_eligible. " +
          "Once per person and vacancy, at most once per person and company every 14 days; 10 calls an hour per company. " +
          "Only a live vacancy (invalid_transition otherwise).",
        params: PostingParams,
        body: z.object({ submissionIds: z.array(z.uuid()).min(1).max(INVITE_BATCH_MAX) }),
        response: {
          200: z.object({
            invited: z.number().int(),
            skipped: z.array(z.object({ submissionId: z.uuid(), reason: z.enum(["not_eligible"]) })),
          }),
        },
      },
    },
    async (request) => {
      const { company } = await companyAccess(request, request.params.companyId, { write: true, roles: DECIDING_ROLES });
      const posting = await findPosting(company.id, request.params.postingId);
      takeCompanyQuota(company.id, "invite-past", INVITE_CALLS_PER_HOUR);
      return invitePastApplicants(company, posting, request.body.submissionIds, currentUser(request).id);
    },
  );
};
