/**
 * Admin · Employers (EMPLOYER_ADMIN_PLAN.md M2): every company, verification decisions and suspension.
 *
 * Registered inside `adminRoutes`, so it inherits `requireAdmin` and `no-store`. Admin tabs are available whatever
 * EMPLOYER_SIDE says. Every mutation records an `actor: "admin"` event with the company as the entity; the audit
 * log shows only whitelisted detail keys. The admin never sees candidates' CVs here: submissions are counts only.
 */
import { and, asc, desc, eq, ilike, inArray, isNotNull, isNull, or, sql, type SQL } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { db } from "../../db/client.js";
import {
  COMPANY_ROLES,
  companies,
  companyMembers,
  events,
  postings,
  submissions,
  users,
  type CompanyVerification,
} from "../../db/schema.js";
import { companyClaims } from "../employers/claims.js";
import { withdrawFromJobsChannel } from "../employers/jobs-channel.js";
import { defaultLimits, LIMIT_KEYS, limitsFor, LimitOverridesSchema, mergeOverrides, overridesOf } from "../employers/limits.js";
import { pauseCompanyPostings } from "../employers/publish.js";
import { imagesOut, removeLogo, removePhoto } from "../employers/brand-images.js";
import { sendPrivateImage } from "../employers/public-company.js";
import { assignSlug, setSlug } from "../employers/slug.js";
import { ApiError, notFound } from "../../http/errors.js";
import { currentUser } from "../../http/security.js";
import { recordEvent } from "../events/service.js";
import { notify } from "../notifications/service.js";
import { sanitizeAuditDetails } from "./audit.js";
import { maskPhone } from "./user-detail.js";
import { HEALTH_SORTS, healthColumns, healthOrder, HealthOut, healthOut, type Health } from "./health.js";
import { DaysSchema, nonNeg } from "./window.js";

export const PAGE_SIZE = 25;

/** Why a verification was refused. Shown to the owner, translated from the code. */
export const REFUSAL_REASONS = [
  "not_found_in_registry",
  "cannot_confirm_representative",
  "details_mismatch",
  "outside_scope",
  "other",
] as const;

/** Why a company was suspended. Shown to its members on the workspace banner, translated from the code. */
export const SUSPENSION_REASONS = ["fraud", "misleading_vacancies", "abuse", "impersonation", "other"] as const;

const Verification = z.enum(["unverified", "pending", "verified", "rejected"]);
const Kind = z.enum(["company", "agency", "individual"]);

const RequestOut = z.object({ legalName: z.string(), stir: z.string(), proof: z.string(), requestedAt: z.string() });

export const AdminCompanyRow = z.object({
  id: z.uuid(),
  name: z.string(),
  kind: Kind,
  city: z.string().nullable(),
  verification: Verification,
  suspended: z.boolean(),
  membersCount: nonNeg,
  livePostings: nonNeg,
  // HIRING_PLAN.md H6: applicants the company added from elsewhere (a count, never who).
  addedApplicants: nonNeg,
  createdAt: z.string(),
  duplicateStir: z.boolean(),
  // The owner's request, for the "Waiting for verification" queue. `requestedBy` stays out of every response.
  request: RequestOut.nullable(),
  // HIRING_PLAN.md H13: how the company treats applicants, in numbers (counts and shares only).
  health: HealthOut,
});

const AdminCompanyDetail = z.object({
  company: AdminCompanyRow.extend({
    legalName: z.string().nullable(),
    stir: z.string().nullable(),
    industry: z.string().nullable(),
    size: z.string().nullable(),
    about: z.string().nullable(),
    website: z.string().nullable(),
    telegram: z.string().nullable(),
    phone: z.string().nullable(),
    market: z.string(),
    verifiedAt: z.string().nullable(),
    verifiedByName: z.string().nullable(),
    reviewReason: z.string().nullable(),
    suspendedAt: z.string().nullable(),
    suspendedReason: z.string().nullable(),
    // HIRING_PLAN.md H11: the public page's address and the company's images (by id and version).
    slug: z.string().nullable(),
    images: z.object({
      logo: z.object({ version: z.string() }).nullable(),
      photos: z.array(z.object({ id: z.uuid(), version: z.string() })),
    }),
  }),
  members: z.array(
    z.object({
      userId: z.uuid(),
      displayName: z.string().nullable(),
      role: z.enum(COMPANY_ROLES),
      phoneMasked: z.string().nullable(),
      telegramUsername: z.string().nullable(),
      joinedAt: z.string(),
    }),
  ),
  // Filled once postings (M3) and applications on the platform (M5) exist. Counts only, never content.
  postings: z.record(z.string(), nonNeg),
  submissions: z.record(z.string(), nonNeg),
  // M8: collected vacancies the company took over, newest first (at most 50), with what proved them.
  claims: z.array(
    z.object({
      postingId: z.uuid(),
      vacancyId: z.uuid(),
      title: z.string(),
      proof: z.enum(["telegram", "phone"]),
      claimedAt: z.string(),
      claimedByName: z.string().nullable(),
      postingStatus: z.enum(["draft", "pending_review", "published", "paused", "closed", "rejected"]),
      unclaimedAt: z.string().nullable(),
    }),
  ),
  history: z.array(
    z.object({
      id: z.uuid(),
      at: z.string(),
      actor: z.enum(["admin", "employer"]),
      actorName: z.string().nullable(),
      type: z.string(),
      details: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.array(z.string())])),
      // The admin's internal note on a verification decision. Admin-only; never in the audit log.
      note: z.string().nullable(),
    }),
  ),
});

type Row = z.infer<typeof AdminCompanyRow>;
type CompanyRecord = typeof companies.$inferSelect;

const iso = (d: Date | null) => (d ? d.toISOString() : null);

function rowOut(
  c: CompanyRecord,
  extra: { membersCount: number; duplicateStir: boolean; livePostings: number; addedApplicants: number; health: Health },
): Row {
  return {
    id: c.id,
    name: c.name,
    kind: c.kind,
    city: c.city,
    verification: c.verification,
    suspended: !!c.suspendedAt,
    membersCount: extra.membersCount,
    livePostings: extra.livePostings,
    addedApplicants: extra.addedApplicants,
    createdAt: c.createdAt.toISOString(),
    duplicateStir: extra.duplicateStir,
    request: c.verificationRequest
      ? {
          legalName: c.verificationRequest.legalName,
          stir: c.verificationRequest.stir,
          proof: c.verificationRequest.proof,
          requestedAt: c.verificationRequest.requestedAt,
        }
      : null,
    health: extra.health,
  };
}

// Correlated subqueries name the outer table explicitly: Drizzle may render a bare column name there.
const membersCount = sql<number>`(select count(*)::int from company_members m where m.company_id = "companies"."id")`.mapWith(Number);
const livePostings = sql<number>`(select count(*)::int from postings p
  where p.company_id = "companies"."id" and p.status = 'published')`.mapWith(Number);
const addedApplicants = sql<number>`(select count(*)::int from submissions s
  where s.company_id = "companies"."id" and s.source = 'added')`.mapWith(Number);
// The same STIR on another company is shown, not refused: a group of companies or a re-registration can share it.
const duplicateStir = sql<boolean>`("companies"."stir" is not null and exists (
  select 1 from companies other where other.stir = "companies"."stir" and other.id <> "companies"."id"
))`.mapWith(Boolean);

async function companyRows(where: SQL | undefined, order: SQL[], limit: number, offset = 0) {
  const rows = await db
    .select({ company: companies, membersCount, duplicateStir, livePostings, addedApplicants, ...healthColumns })
    .from(companies)
    .where(where)
    .orderBy(...order)
    .limit(limit)
    .offset(offset);
  return rows.map((r) => ({ record: r.company, row: rowOut(r.company, { ...r, health: healthOut(r) }) }));
}

async function companyRow(id: string) {
  const [found] = await companyRows(eq(companies.id, id), [asc(companies.id)], 1);
  if (!found) throw notFound("Company");
  return found;
}

const isUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

function listWhere(filters: { verification?: CompanyVerification; suspended?: boolean; q: string }): SQL | undefined {
  const parts: SQL[] = [];
  if (filters.verification) parts.push(eq(companies.verification, filters.verification));
  if (filters.suspended !== undefined) parts.push(filters.suspended ? isNotNull(companies.suspendedAt) : isNull(companies.suspendedAt));
  const q = filters.q.trim();
  if (q) {
    const pattern = `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
    const digits = q.replace(/[\s-]/g, "");
    const match = or(
      ilike(companies.name, pattern),
      ilike(companies.legalName, pattern),
      /^\d{9}$/.test(digits) ? eq(companies.stir, digits) : undefined,
      isUuid(q) ? eq(companies.id, q) : undefined,
    );
    if (match) parts.push(match);
  }
  return parts.length ? and(...parts) : undefined;
}

/** Notifies every owner of the company. A delivery failure must not undo the decision. */
async function notifyOwners(company: CompanyRecord, verification: Exclude<CompanyVerification, "pending">, reason: string | null) {
  const owners = await db
    .select({ userId: companyMembers.userId })
    .from(companyMembers)
    .where(and(eq(companyMembers.companyId, company.id), eq(companyMembers.role, "owner")));
  for (const { userId } of owners) {
    await notify(userId, { kind: "employer_company_reviewed", companyId: company.id, companyName: company.name, verification, reason });
  }
}

const invalidTransition = (message: string) => new ApiError(409, "invalid_transition", message);

const BoolParam = z.enum(["true", "false"]).transform((v) => v === "true");
const IdParams = z.object({ id: z.uuid() });

/** A company's limits (HIRING_PLAN.md H0): what applies, the configured defaults, and the admin's overrides. */
const LimitsShape = z.object({ livePostings: z.number(), aiDailyUsd: z.number(), addedPerDay: z.number() });
const CompanyLimitsOut = z.object({ effective: LimitsShape, defaults: LimitsShape, overrides: LimitsShape.partial() });
const nullable = <T extends z.ZodType>(schema: T) => schema.nullable().optional();
const LimitsBody = z
  .object({
    livePostings: nullable(LimitOverridesSchema.shape.livePostings.unwrap()),
    aiDailyUsd: nullable(LimitOverridesSchema.shape.aiDailyUsd.unwrap()),
    addedPerDay: nullable(LimitOverridesSchema.shape.addedPerDay.unwrap()),
  })
  .strict();

function limitsView(company: typeof companies.$inferSelect) {
  return { effective: limitsFor(company), defaults: defaultLimits(company), overrides: overridesOf(company) };
}

/** Applications answered within this many days count as answered in time on the summary. */
export const ANSWER_DAYS = 7;

const EmployerSummary = z.object({
  days: z.number().int().positive(),
  companies: z.object({ unverified: nonNeg, pending: nonNeg, verified: nonNeg, rejected: nonNeg, suspended: nonNeg }),
  liveDirectPostings: nonNeg,
  platformApplications: nonNeg,
  // Of the applications delivered in the period at least 7 days ago, the share answered within 7 days (D19).
  answeredWithin7d: z.number().min(0).max(1).nullable(),
  // Median whole days from delivery to the candidate's first answer (D19), over the period's answered applications.
  medianDaysToFirstAction: nonNeg.nullable(),
});

export async function employerSummary(days: number, now = new Date()): Promise<z.infer<typeof EmployerSummary>> {
  const from = new Date(now.getTime() - days * 86_400_000);
  const answeredBy = new Date(now.getTime() - ANSWER_DAYS * 86_400_000);
  const [byVerification, [live], [subs]] = await Promise.all([
    db
      .select({
        verification: companies.verification,
        n: sql<number>`count(*)::int`,
        suspended: sql<number>`count(*) filter (where ${companies.suspendedAt} is not null)::int`,
      })
      .from(companies)
      .groupBy(companies.verification),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(postings)
      .innerJoin(companies, eq(companies.id, postings.companyId))
      .where(and(eq(postings.status, "published"), isNull(companies.suspendedAt))),
    db
      .select({
        applied: sql<number>`count(*)::int`,
        due: sql<number>`count(*) filter (where ${submissions.deliveredAt} <= ${answeredBy.toISOString()}::timestamptz)::int`,
        inTime: sql<number>`count(*) filter (where ${submissions.deliveredAt} <= ${answeredBy.toISOString()}::timestamptz
          and ${submissions.answeredAt} <= ${submissions.deliveredAt} + ${ANSWER_DAYS} * interval '1 day')::int`,
        median: sql<number | null>`percentile_disc(0.5) within group (order by floor(extract(epoch from
          (${submissions.answeredAt} - ${submissions.deliveredAt})) / 86400)) filter (where ${submissions.answeredAt} is not null)`,
      })
      .from(submissions)
      .where(
        sql`${submissions.source} = 'platform' and ${submissions.deliveredAt} > ${from.toISOString()}::timestamptz and ${submissions.deliveredAt} <= ${now.toISOString()}::timestamptz`,
      ),
  ]);
  const count = (v: CompanyVerification) => byVerification.find((r) => r.verification === v)?.n ?? 0;
  return {
    days,
    companies: {
      unverified: count("unverified"),
      pending: count("pending"),
      verified: count("verified"),
      rejected: count("rejected"),
      suspended: byVerification.reduce((sum, r) => sum + r.suspended, 0),
    },
    liveDirectPostings: live?.n ?? 0,
    platformApplications: subs?.applied ?? 0,
    answeredWithin7d: subs && subs.due > 0 ? subs.inTime / subs.due : null,
    medianDaysToFirstAction: subs?.median === null || subs?.median === undefined ? null : Math.max(0, Number(subs.median)),
  };
}

export const employerAdminRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    "/employers/summary",
    {
      schema: {
        tags: ["admin"],
        description:
          "Employer side at a glance (EMPLOYER_ADMIN_PLAN.md M7): companies by verification, live direct postings, and for " +
          "applications delivered on the platform in the last `days`: how many, the share answered within 7 days, and the " +
          "median days until the candidate first heard back (D19). Counts only; no company or candidate is named.",
        querystring: z.object({ days: DaysSchema }),
        response: { 200: EmployerSummary },
      },
    },
    async (request) => employerSummary(request.query.days),
  );

  app.get(
    "/companies",
    {
      schema: {
        tags: ["admin"],
        description:
          "Every company, 25 per page. With verification=pending the oldest request comes first; otherwise the newest " +
          "company. q searches the name and legal name, an exact 9-digit STIR or a company id. sort orders by a health " +
          "column instead (HIRING_PLAN.md H13), worst first: the lowest answer rate, the most people waiting, CV " +
          "downloads and exports, reports, AI spending, or the most recent member activity.",
        querystring: z.object({
          verification: Verification.optional(),
          suspended: BoolParam.optional(),
          q: z.string().trim().max(100).default(""),
          page: z.coerce.number().int().min(1).max(10000).default(1),
          sort: z.enum(HEALTH_SORTS).optional(),
        }),
        response: {
          200: z.object({
            items: z.array(AdminCompanyRow),
            total: nonNeg,
            page: z.number().int().positive(),
            pageSize: z.number().int().positive(),
          }),
        },
      },
    },
    async (request) => {
      const { verification, suspended, q, page, sort } = request.query;
      const where = listWhere({ verification, suspended, q });
      const order = sort
        ? [healthOrder(sort), desc(companies.createdAt), asc(companies.id)]
        : verification === "pending"
          ? [sql`${companies.verificationRequest}->>'requestedAt' asc`, asc(companies.id)]
          : [desc(companies.createdAt), asc(companies.id)];
      const [[total], rows] = await Promise.all([
        db
          .select({ n: sql<number>`count(*)::int` })
          .from(companies)
          .where(where),
        companyRows(where, order, PAGE_SIZE, (page - 1) * PAGE_SIZE),
      ]);
      return { items: rows.map((r) => r.row), total: total?.n ?? 0, page, pageSize: PAGE_SIZE };
    },
  );

  app.get(
    "/companies/:id",
    {
      schema: {
        tags: ["admin"],
        description:
          "One company: profile, verification request, members (masked phone, Telegram username), counts of postings and " +
          "applications, and the last 20 admin and employer events. Recorded as admin.company_viewed.",
        params: IdParams,
        response: { 200: AdminCompanyDetail },
      },
    },
    async (request) => {
      const { record: c, row } = await companyRow(request.params.id);
      const [members, history, verifier, postingCounts, submissionCounts, claims] = await Promise.all([
        db
          .select({
            userId: companyMembers.userId,
            displayName: users.displayName,
            role: companyMembers.role,
            phone: users.phone,
            telegramUsername: users.telegramUsername,
            joinedAt: companyMembers.createdAt,
          })
          .from(companyMembers)
          .innerJoin(users, eq(users.id, companyMembers.userId))
          .where(eq(companyMembers.companyId, c.id))
          .orderBy(sql`case when ${companyMembers.role} = 'owner' then 0 else 1 end`, asc(companyMembers.createdAt)),
        db
          .select({
            id: events.id,
            at: events.createdAt,
            actor: events.actor,
            actorName: sql<string | null>`coalesce(${users.displayName}, ${users.telegramUsername})`,
            type: events.type,
            data: events.data,
          })
          .from(events)
          .leftJoin(users, eq(users.id, events.userId))
          .where(and(eq(events.entityType, "company"), eq(events.entityId, c.id), inArray(events.actor, ["admin", "employer"])))
          .orderBy(desc(events.createdAt), desc(events.id))
          .limit(20),
        c.verifiedBy ? db.select({ name: users.displayName }).from(users).where(eq(users.id, c.verifiedBy)).limit(1) : Promise.resolve([]),
        db
          .select({ status: postings.status, n: sql<number>`count(*)::int` })
          .from(postings)
          .where(eq(postings.companyId, c.id))
          .groupBy(postings.status),
        db
          .select({ stage: submissions.stage, n: sql<number>`count(*)::int` })
          .from(submissions)
          .where(eq(submissions.companyId, c.id))
          .groupBy(submissions.stage),
        companyClaims(c.id),
      ]);
      await recordEvent({
        userId: currentUser(request).id,
        actor: "admin",
        type: "admin.company_viewed",
        entityType: "company",
        entityId: c.id,
      });
      return {
        company: {
          ...row,
          legalName: c.legalName,
          stir: c.stir,
          industry: c.industry,
          size: c.size,
          about: c.about,
          website: c.website,
          telegram: c.telegram,
          phone: c.phone,
          market: c.market,
          verifiedAt: iso(c.verifiedAt),
          verifiedByName: verifier[0]?.name ?? null,
          reviewReason: c.reviewReason,
          suspendedAt: iso(c.suspendedAt),
          suspendedReason: c.suspendedReason,
          slug: c.slug,
          images: imagesOut(c),
        },
        members: members.map((m) => ({
          userId: m.userId,
          displayName: m.displayName,
          role: m.role,
          phoneMasked: maskPhone(m.phone),
          telegramUsername: m.telegramUsername,
          joinedAt: m.joinedAt.toISOString(),
        })),
        postings: Object.fromEntries(postingCounts.map((p) => [p.status, p.n])),
        submissions: Object.fromEntries(submissionCounts.map((s) => [s.stage, s.n])),
        claims,
        history: history.map((e) => ({
          id: e.id,
          at: e.at.toISOString(),
          actor: e.actor as "admin" | "employer",
          actorName: e.actorName,
          type: e.type,
          details: sanitizeAuditDetails(e.data),
          note: e.actor === "admin" && typeof e.data.note === "string" ? e.data.note : null,
        })),
      };
    },
  );

  app.post(
    "/companies/:id/verification",
    {
      schema: {
        tags: ["admin"],
        description:
          "Verify or refuse a company, or set a verified company back to unverified. A refusal needs a reason code; " +
          "the note is internal. Every owner is notified.",
        params: IdParams,
        body: z.object({
          decision: z.enum(["verified", "rejected", "unverified"]),
          reason: z.enum(REFUSAL_REASONS).optional(),
          note: z.string().trim().max(300).optional(),
        }),
        response: { 200: z.object({ company: AdminCompanyRow }) },
      },
    },
    async (request) => {
      const { decision, reason, note } = request.body;
      const admin = currentUser(request);
      if (decision === "rejected" && !reason) throw new ApiError(400, "reason_required", "Choose why the company is refused");
      const now = new Date();
      // Each decision is allowed only from the states listed, checked in the same statement as the change.
      const from: CompanyVerification[] =
        decision === "verified" ? ["unverified", "pending", "rejected"] : decision === "rejected" ? ["pending"] : ["verified"];
      const values =
        decision === "verified"
          ? { verification: decision, verifiedAt: now, verifiedBy: admin.id, reviewReason: null }
          : decision === "rejected"
            ? { verification: decision, verifiedAt: null, verifiedBy: null, reviewReason: reason! }
            : { verification: decision, verifiedAt: null, verifiedBy: null, reviewReason: null };
      const [updated] = await db
        .update(companies)
        .set({ ...values, updatedAt: now })
        .where(and(eq(companies.id, request.params.id), inArray(companies.verification, from)))
        .returning();
      if (!updated) {
        await companyRow(request.params.id); // 404 for an unknown company
        throw invalidTransition(`A company cannot be set to ${decision} from its current state`);
      }
      await recordEvent({
        userId: admin.id,
        actor: "admin",
        type: "admin.company_verification",
        entityType: "company",
        entityId: updated.id,
        data: { decision, verification: decision, ...(reason ? { reason } : {}), ...(note ? { note } : {}) },
      });
      // H11 (D14): a verified company gets its public page's address once; it keeps it when verified again.
      if (decision === "verified") await assignSlug(updated.id);
      await notifyOwners(updated, decision, decision === "rejected" ? reason! : null);
      // The channel says "verified employer"; it must not keep saying so.
      if (decision === "unverified") await withdrawFromJobsChannel({ companyId: updated.id });
      return { company: (await companyRow(updated.id)).row };
    },
  );

  app.post(
    "/companies/:id/suspension",
    {
      schema: {
        tags: ["admin"],
        description:
          "Suspend or restore a company. Suspending needs a reason code and blocks every change by its members " +
          "(company_suspended); its vacancies leave the feed at once and live postings become paused. Restoring does " +
          "not republish anything.",
        params: IdParams,
        body: z.object({ suspended: z.boolean(), reason: z.enum(SUSPENSION_REASONS).optional() }),
        response: { 200: z.object({ company: AdminCompanyRow }) },
      },
    },
    async (request) => {
      const { suspended, reason } = request.body;
      if (suspended && !reason) throw new ApiError(400, "reason_required", "Choose why the company is suspended");
      const now = new Date();
      const updated = await db.transaction(async (tx) => {
        const [row] = await tx
          .update(companies)
          .set(
            suspended
              ? { suspendedAt: now, suspendedReason: reason!, updatedAt: now }
              : { suspendedAt: null, suspendedReason: null, updatedAt: now },
          )
          .where(and(eq(companies.id, request.params.id), suspended ? isNull(companies.suspendedAt) : isNotNull(companies.suspendedAt)))
          .returning();
        // The company's vacancies leave the feed in the same transaction; live postings become paused (M3).
        if (row && suspended) await pauseCompanyPostings(tx, row.id);
        return row;
      });
      if (!updated) {
        await companyRow(request.params.id);
        throw invalidTransition(suspended ? "The company is already suspended" : "The company is not suspended");
      }
      if (suspended) await withdrawFromJobsChannel({ companyId: updated.id });
      await recordEvent({
        userId: currentUser(request).id,
        actor: "admin",
        type: "admin.company_suspension",
        entityType: "company",
        entityId: updated.id,
        data: { suspended, ...(reason ? { reason } : {}) },
      });
      return { company: (await companyRow(updated.id)).row };
    },
  );
  app.patch(
    "/companies/:id/slug",
    {
      schema: {
        tags: ["admin"],
        description:
          "Changes the address of a company's public page, /c/<slug> (HIRING_PLAN.md H11): 3–50 lower-case Latin letters, " +
          "digits and dashes; 409 slug_taken when another company has it. Old links stop working. Recorded in the audit log.",
        params: IdParams,
        body: z.object({ slug: z.string().trim().toLowerCase().max(60) }),
        response: { 200: z.object({ slug: z.string() }) },
      },
    },
    async (request) => {
      const { previous, slug } = await setSlug(request.params.id, request.body.slug);
      if (previous !== slug) {
        await recordEvent({
          userId: currentUser(request).id,
          actor: "admin",
          type: "admin.company_slug_changed",
          entityType: "company",
          entityId: request.params.id,
          data: { slug },
        });
      }
      return { slug };
    },
  );

  app.get(
    "/companies/:id/logo",
    { schema: { tags: ["admin"], description: "A company's logo, for checking it (never cached).", params: IdParams } },
    async (request, reply) => {
      const company = await db.query.companies.findFirst({ where: eq(companies.id, request.params.id) });
      if (!company?.logo) throw notFound("Logo");
      return sendPrivateImage(reply, company.logo);
    },
  );

  app.get(
    "/companies/:id/photos/:photoId",
    {
      schema: { tags: ["admin"], description: "One of a company's photos (never cached).", params: IdParams.extend({ photoId: z.uuid() }) },
    },
    async (request, reply) => {
      const company = await db.query.companies.findFirst({ where: eq(companies.id, request.params.id) });
      const photo = company?.photos.find((p) => p.id === request.params.photoId);
      if (!photo) throw notFound("Photo");
      return sendPrivateImage(reply, photo);
    },
  );

  app.delete(
    "/companies/:id/logo",
    {
      schema: {
        tags: ["admin"],
        description: "Removes a company's logo (HIRING_PLAN.md H11). Recorded in the audit log.",
        params: IdParams,
        response: { 200: z.object({ removed: z.boolean() }) },
      },
    },
    async (request) => {
      await companyRow(request.params.id);
      const { removed } = await removeLogo(request.params.id);
      if (removed) {
        await recordEvent({
          userId: currentUser(request).id,
          actor: "admin",
          type: "admin.company_image_removed",
          entityType: "company",
          entityId: request.params.id,
          data: { image: "logo" },
        });
      }
      return { removed };
    },
  );

  app.delete(
    "/companies/:id/photos/:photoId",
    {
      schema: {
        tags: ["admin"],
        description: "Removes one of a company's photos (HIRING_PLAN.md H11). Recorded in the audit log.",
        params: IdParams.extend({ photoId: z.uuid() }),
        response: { 200: z.object({ removed: z.boolean() }) },
      },
    },
    async (request) => {
      await companyRow(request.params.id);
      await removePhoto(request.params.id, request.params.photoId);
      await recordEvent({
        userId: currentUser(request).id,
        actor: "admin",
        type: "admin.company_image_removed",
        entityType: "company",
        entityId: request.params.id,
        data: { image: "photo" },
      });
      return { removed: true };
    },
  );

  app.get(
    "/employers/:id/limits",
    {
      schema: {
        tags: ["admin"],
        description: "A company's limits: what applies now, the configured defaults and the admin's overrides.",
        params: IdParams,
        response: { 200: z.object({ limits: CompanyLimitsOut }) },
      },
    },
    async (request) => {
      const company = await db.query.companies.findFirst({ where: eq(companies.id, request.params.id) });
      if (!company) throw notFound("Company");
      return { limits: limitsView(company) };
    },
  );

  app.patch(
    "/employers/:id/limits",
    {
      schema: {
        tags: ["admin"],
        description:
          "Changes a company's limits (HIRING_PLAN.md H0): live postings, its daily AI allowance in USD (0 turns its AI " +
          "features into their fallbacks) and CVs it may add per day. A number sets an override, null returns to the " +
          "default, a missing key leaves it. Recorded in the audit log.",
        params: IdParams,
        body: LimitsBody,
        response: { 200: z.object({ limits: CompanyLimitsOut }) },
      },
    },
    async (request) => {
      const result = await db.transaction(async (tx) => {
        const [current] = await tx.select().from(companies).where(eq(companies.id, request.params.id)).for("update");
        if (!current) throw notFound("Company");
        const { overrides, changed } = mergeOverrides(overridesOf(current), request.body);
        if (!changed.length) return { company: current, changed };
        const [row] = await tx
          .update(companies)
          .set({ limits: overrides, updatedAt: new Date() })
          .where(eq(companies.id, current.id))
          .returning();
        return { company: row!, changed };
      });
      if (result.changed.length) {
        const overrides = overridesOf(result.company);
        await recordEvent({
          userId: currentUser(request).id,
          actor: "admin",
          type: "company.limits_changed",
          entityType: "company",
          entityId: result.company.id,
          // Numbers and key names only. A key in `fields` without a value went back to its default.
          data: { fields: result.changed, ...Object.fromEntries(LIMIT_KEYS.filter((k) => k in overrides).map((k) => [k, overrides[k]])) },
        });
      }
      return { limits: limitsView(result.company) };
    },
  );
};
