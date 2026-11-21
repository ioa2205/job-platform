/**
 * Admin · Moderation (EMPLOYER_ADMIN_PLAN.md M3 step 6): postings waiting for a person before candidates see them.
 *
 * Registered inside `adminRoutes` (requireAdmin, no-store). Approving publishes through the same step as an
 * employer's publish, without the verification gate and the risk check, because a person just did both. Refusing
 * needs a reason code, which the company's members see translated. Takedown and reports arrive in M4.
 */
import { and, asc, eq, inArray, ne, sql } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { db } from "../../db/client.js";
import { companies, companyMembers, postings, type PostingStatus } from "../../db/schema.js";
import { ApiError, notFound } from "../../http/errors.js";
import { currentUser } from "../../http/security.js";
import { currentCheck, riskySentences } from "../employers/assistant/check.js";
import { SuggestionOut } from "../employers/posting-assist.js";
import { postingChecks, riskOf } from "../employers/posting-content.js";
import { PostingContentOut } from "../employers/posting-routes.js";
import { postingChanged, publishPosting, type Posting } from "../employers/publish.js";
import { recordEvent } from "../events/service.js";
import { notify } from "../notifications/service.js";
import { nonNeg } from "./window.js";

/** Why a posting was refused. Shown to the company's members, translated from the code. */
export const POSTING_REFUSAL_REASONS = [
  "asks_for_money",
  "not_a_job",
  "misleading",
  "outside_scope",
  "duplicate",
  "incomplete",
  "other",
] as const;

const PAGE_SIZE = 25;

const ReviewItem = z.object({
  id: z.uuid(),
  status: z.enum(["draft", "pending_review", "published", "paused", "closed", "rejected"]),
  reviewReason: z.string().nullable(),
  content: PostingContentOut,
  flags: z.array(z.object({ code: z.string(), severity: z.enum(["info", "warning", "danger"]) })),
  checks: z.array(z.string()),
  // The assistant's pre-check of this version (HIRING_PLAN.md H2): its "important" items only; null when none ran.
  precheck: z.object({ ai: z.enum(["done", "unavailable", "budget_exceeded", "failed"]), items: z.array(SuggestionOut) }).nullable(),
  // Sentences of the description with warning signs or exclusionary wording, as written, to read first.
  highlights: z.array(z.string()),
  submittedAt: z.string(),
  company: z.object({
    id: z.uuid(),
    name: z.string(),
    kind: z.enum(["company", "agency", "individual"]),
    city: z.string().nullable(),
    verification: z.enum(["unverified", "pending", "verified", "rejected"]),
    suspended: z.boolean(),
    // Postings of this company an admin or the gate let through before. A first posting has 0.
    approvedBefore: nonNeg,
  }),
});

type Company = typeof companies.$inferSelect;

function precheckOf(p: Posting) {
  const check = currentCheck(p);
  if (!check) return null;
  // Everything important, including what the employer dismissed: the admin decides what matters.
  return { ai: check.ai, items: [...check.rules, ...check.model].filter((s) => s.severity === "important") };
}

function itemOut(p: Posting, c: Company, approvedBefore: number) {
  const risk = riskOf(p.content, c.name);
  return {
    id: p.id,
    status: p.status,
    reviewReason: p.reviewReason,
    content: p.content,
    flags: risk.flags,
    checks: postingChecks(p.content, c.name),
    precheck: precheckOf(p),
    highlights: riskySentences(p.content),
    submittedAt: p.updatedAt.toISOString(),
    company: {
      id: c.id,
      name: c.name,
      kind: c.kind,
      city: c.city,
      verification: c.verification,
      suspended: !!c.suspendedAt,
      approvedBefore,
    },
  };
}

// Correlated subquery: names the outer table explicitly, as Drizzle may render a bare column there.
const approvedBefore = sql<number>`(select count(*)::int from postings other
  where other.company_id = "postings"."company_id" and other.id <> "postings"."id" and other.published_at is not null)`.mapWith(Number);

/** Notifies every member: whoever wrote the posting may be a recruiter. A delivery failure keeps the decision. */
async function notifyMembers(posting: Posting, companyName: string, decision: "approved" | "rejected", reason: string | null) {
  const members = await db
    .select({ userId: companyMembers.userId })
    .from(companyMembers)
    // H12: owners and recruiters; interviewers do not work on vacancies.
    .where(and(eq(companyMembers.companyId, posting.companyId), inArray(companyMembers.role, ["owner", "recruiter"])));
  for (const { userId } of members) {
    await notify(userId, {
      kind: "employer_posting_reviewed",
      companyId: posting.companyId,
      postingId: posting.id,
      title: posting.content.title ?? "",
      companyName,
      decision,
      reason,
    });
  }
}

export const moderationRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    "/postings",
    {
      schema: {
        tags: ["admin"],
        description:
          "Postings by state, 25 per page; by default those waiting for review, oldest first. Each shows the content as " +
          "candidates would see it, the warning signs, and the company's state.",
        querystring: z.object({
          status: z.enum(["pending_review", "published", "paused", "closed", "rejected"]).default("pending_review"),
          page: z.coerce.number().int().min(1).max(10000).default(1),
        }),
        response: {
          200: z.object({
            items: z.array(ReviewItem),
            total: nonNeg,
            page: z.number().int().positive(),
            pageSize: z.number().int().positive(),
          }),
        },
      },
    },
    async (request) => {
      const { status, page } = request.query;
      const where = eq(postings.status, status as PostingStatus);
      const [[total], rows] = await Promise.all([
        db
          .select({ n: sql<number>`count(*)::int` })
          .from(postings)
          .where(where),
        db
          .select({ posting: postings, company: companies, approvedBefore })
          .from(postings)
          .innerJoin(companies, eq(companies.id, postings.companyId))
          .where(where)
          .orderBy(status === "pending_review" ? asc(postings.updatedAt) : sql`${postings.updatedAt} desc`, asc(postings.id))
          .limit(PAGE_SIZE)
          .offset((page - 1) * PAGE_SIZE),
      ]);
      return {
        items: rows.map((r) => itemOut(r.posting, r.company, r.approvedBefore)),
        total: total?.n ?? 0,
        page,
        pageSize: PAGE_SIZE,
      };
    },
  );

  app.post(
    "/postings/:id/review",
    {
      schema: {
        tags: ["admin"],
        description:
          "Approve (publishes now) or refuse (needs a reason code) a posting waiting for review. Work abroad that is " +
          "not remote is refused as outside_scope. The company's members are notified.",
        params: z.object({ id: z.uuid() }),
        body: z.object({
          decision: z.enum(["approve", "reject"]),
          reason: z.enum(POSTING_REFUSAL_REASONS).optional(),
          // The `submittedAt` of the version the admin read. A posting edited since is refused with posting_changed.
          version: z.string().max(40),
        }),
        response: { 200: z.object({ posting: ReviewItem }) },
      },
    },
    async (request) => {
      const { decision, reason, version } = request.body;
      const admin = currentUser(request);
      if (decision === "reject" && !reason) throw new ApiError(400, "reason_required", "Choose why the posting is refused");
      const found = await db.query.postings.findFirst({ where: eq(postings.id, request.params.id) });
      if (!found) throw notFound("Posting");

      let posting: Posting;
      if (decision === "approve") {
        posting = (
          await publishPosting(
            found.companyId,
            found.id,
            { userId: admin.id, kind: "admin" },
            { from: ["pending_review"], skipGate: true, reviewedVersion: version },
          )
        ).posting;
      } else {
        const [refused] = await db
          .update(postings)
          .set({ status: "rejected", reviewReason: reason!, updatedAt: new Date() })
          .where(
            and(
              eq(postings.id, found.id),
              eq(postings.status, "pending_review"),
              sql`date_trunc('milliseconds', ${postings.updatedAt}) = ${version}::timestamptz`,
            ),
          )
          .returning();
        if (!refused) {
          if (found.status === "pending_review" && found.updatedAt.toISOString() !== version) throw postingChanged();
          throw new ApiError(409, "invalid_transition", "Only a posting waiting for review can be refused");
        }
        posting = refused;
      }
      await recordEvent({
        userId: admin.id,
        actor: "admin",
        type: "admin.posting_review",
        entityType: "posting",
        entityId: posting.id,
        data: { decision, ...(reason && decision === "reject" ? { reason } : {}), companyId: posting.companyId },
      });
      const company = (await db.query.companies.findFirst({ where: eq(companies.id, posting.companyId) }))!;
      await notifyMembers(posting, company.name, decision === "approve" ? "approved" : "rejected", decision === "reject" ? reason! : null);
      const [count] = await db
        .select({ n: sql<number>`count(*)::int` })
        .from(postings)
        .where(and(eq(postings.companyId, posting.companyId), ne(postings.id, posting.id), sql`${postings.publishedAt} is not null`));
      return { posting: itemOut(posting, company, count?.n ?? 0) };
    },
  );
};
