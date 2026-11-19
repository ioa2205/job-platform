/**
 * The employer's applicant inbox under /api/v1/employer/companies/:companyId (EMPLOYER_ADMIN_PLAN.md M5 step 7).
 * Registered inside `employerRoutes`, so the EMPLOYER_SIDE flag and sign-in come first; every route checks membership
 * with `companyAccess` and looks rows up by their id and the company id together. Not-yours is 404.
 *
 * Responses carry only what the candidate sent (the snapshot) and what the company itself did. Response schemas list
 * every field, so anything else (the candidate's account id, fact ids, other data) is stripped on the way out.
 */
import { and, asc, count, desc, eq, gte, inArray, isNotNull, sql, type SQL } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { db } from "../../db/client.js";
import { events, matches, postings, submissions, users, vacancies, type SubmissionStage } from "../../db/schema.js";
import { currentUser } from "../../http/security.js";
import { escapeCsvCell } from "../../lib/csv.js";
import { renderCvPdf } from "../applications/pdf.js";
import { cvFileName } from "../applications/sending.js";
import { recordEvent } from "../events/service.js";
import { feedRules } from "../feed/shortlist.js";
import { companyAccess } from "./access.js";
import { openedSince, SUGGESTED_MIN } from "./activity.js";
import { coarse } from "./reach.js";
import { InviteOut, inviteOut } from "./invite-routes.js";
import { invitesFor, nextInterview, withLiveInvite } from "./invites.js";
import { postingNotFound } from "./publish.js";
import { EXPIRY_NOTICE_DAYS } from "./maintenance.js";
import { WAITING_AFTER_DAYS } from "./submission-notices.js";
import {
  applicantRemoved,
  changeStage,
  findSubmission,
  markViewed,
  REJECTION_REASONS,
  STAGE_FILTERS,
  STAGE_TARGETS,
  submissionNotFound,
  type StageFilter,
  type Submission,
} from "./submissions.js";

export const PAGE_SIZE = 25;
const DAY = 86_400_000;

const Stage = z.enum(["new", "viewed", "shortlisted", "contacted", "interview", "offer", "hired", "rejected", "withdrawn"]);
const Filter = z.enum(["new", "shortlisted", "interview", "offer", "rejected", "all"]);
const RejectionReason = z.enum(REJECTION_REASONS);

const Text = z.object({ text: z.string() });
const Entry = z.object({
  title: z.string(),
  company: z.string().nullable(),
  period: z.string().nullable(),
  location: z.string().nullable().optional(),
  url: z.string().nullable().optional(),
  bullets: z.array(Text),
});
/** The CV exactly as sent, without the candidate's internal fact references. */
const EmployerCv = z.object({
  fullName: z.string().nullable(),
  headline: z.string().nullable(),
  contacts: z.array(z.object({ type: z.string(), value: z.string(), label: z.string().optional() })),
  location: z.string().nullable().optional(),
  summary: Text.nullable(),
  experience: z.array(Entry),
  education: z.array(
    Text.extend({
      title: z.string().optional(),
      institution: z.string().nullable().optional(),
      period: z.string().nullable().optional(),
      details: z.array(z.string()).optional(),
    }),
  ),
  projects: z.array(Entry).optional(),
  volunteering: z.array(Entry).optional(),
  achievements: z.array(Text).optional(),
  skills: z.array(Text.extend({ category: z.string().optional() })),
  languages: z.array(Text),
  certificates: z.array(Text),
});
const Split = z.object({ mentioned: z.array(z.string()), notMentioned: z.array(z.string()) });
const Coverage = z.object({ skills: Split, languages: Split });

export const SubmissionRowOut = z.object({
  id: z.uuid(),
  postingId: z.uuid().nullable(),
  title: z.string(),
  stage: Stage,
  deliveredAt: z.string(),
  // Null once the candidate withdrew or the snapshot was removed.
  fullName: z.string().nullable(),
  headline: z.string().nullable(),
  skillsMentioned: z.number().int(),
  skillsListed: z.number().int(),
  hasInvite: z.boolean(),
});

export const SubmissionOut = SubmissionRowOut.extend({
  language: z.enum(["uz", "uz_cyrl", "ru", "en"]).nullable(),
  cv: EmployerCv.nullable(),
  message: z.object({ subject: z.string().nullable(), body: z.string() }).nullable(),
  coverage: Coverage.nullable(),
  contacts: z.array(z.object({ type: z.string(), value: z.string(), label: z.string().optional() })),
  rejectionReason: RejectionReason.nullable(),
  firstViewedAt: z.string().nullable(),
  stageChangedAt: z.string(),
  internalNotes: z.string().nullable(),
  // M6: every interview invitation to this applicant, newest first.
  invites: z.array(InviteOut),
  history: z.array(z.object({ at: z.string(), from: Stage.nullable(), to: Stage, by: z.string().nullable() })),
});

const ListOut = z.object({
  items: z.array(SubmissionRowOut),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
  counts: z.record(z.string(), z.number().int()),
});

const CompanyParams = z.object({ companyId: z.uuid() });
const PostingParams = z.object({ companyId: z.uuid(), postingId: z.uuid() });
const SubmissionParams = z.object({ companyId: z.uuid(), submissionId: z.uuid() });
const ListQuery = z.object({
  stage: Filter.default("all"),
  // One exact stage, for the vacancy page's pipeline strip (HIRING_PLAN.md H1); takes the place of `stage`.
  exact: Stage.optional(),
  sort: z.enum(["newest", "coverage"]).default("newest"),
  page: z.coerce.number().int().min(1).max(1000).default(1),
});

const iso = (d: Date | null) => (d ? d.toISOString() : null);

const rowColumns = {
  submission: submissions,
  title: vacancies.title,
  mentioned: sql<number>`coalesce(jsonb_array_length(${submissions.snapshot}->'coverage'->'skills'->'mentioned'), 0)::int`,
  listed: sql<number>`(coalesce(jsonb_array_length(${submissions.snapshot}->'coverage'->'skills'->'mentioned'), 0) + coalesce(jsonb_array_length(${submissions.snapshot}->'coverage'->'skills'->'notMentioned'), 0))::int`,
};

type Row = { submission: Submission; title: string; mentioned: number; listed: number };

function rowOut(r: Row, invited: Set<string>) {
  const s = r.submission;
  return {
    id: s.id,
    postingId: s.postingId,
    title: r.title,
    stage: s.stage,
    deliveredAt: s.deliveredAt.toISOString(),
    fullName: s.snapshot?.fullName ?? null,
    headline: s.snapshot?.headline ?? null,
    skillsMentioned: r.mentioned,
    skillsListed: r.listed,
    // An interview invitation waiting for an answer or accepted.
    hasInvite: invited.has(s.id),
  };
}

async function list(where: SQL | undefined, companyId: string, query: z.infer<typeof ListQuery>) {
  const stageWhere = query.exact
    ? eq(submissions.stage, query.exact)
    : query.stage === "all"
      ? undefined
      : inArray(submissions.stage, [...STAGE_FILTERS[query.stage as Exclude<StageFilter, "all">]]);
  const base = and(eq(submissions.companyId, companyId), where);
  const [rows, [total], counts] = await Promise.all([
    db
      .select(rowColumns)
      .from(submissions)
      .innerJoin(vacancies, eq(vacancies.id, submissions.vacancyId))
      .where(and(base, stageWhere))
      .orderBy(...(query.sort === "coverage" ? [desc(rowColumns.mentioned)] : []), desc(submissions.deliveredAt), desc(submissions.id))
      .limit(PAGE_SIZE)
      .offset((query.page - 1) * PAGE_SIZE),
    db.select({ n: count() }).from(submissions).where(and(base, stageWhere)),
    db.select({ stage: submissions.stage, n: count() }).from(submissions).where(base).groupBy(submissions.stage),
  ]);
  const invited = await withLiveInvite(rows.map((r) => r.submission.id));
  const byStage = Object.fromEntries(counts.map((c) => [c.stage, c.n])) as Partial<Record<SubmissionStage, number>>;
  const grouped: Record<string, number> = { all: counts.reduce((sum, c) => sum + c.n, 0) };
  for (const [filter, stages] of Object.entries(STAGE_FILTERS)) grouped[filter] = stages.reduce((sum, st) => sum + (byStage[st] ?? 0), 0);
  return { items: rows.map((r) => rowOut(r, invited)), total: total?.n ?? 0, page: query.page, pageSize: PAGE_SIZE, counts: grouped };
}

async function detail(submission: Submission) {
  const [[row], history, invites] = await Promise.all([
    db
      .select(rowColumns)
      .from(submissions)
      .innerJoin(vacancies, eq(vacancies.id, submissions.vacancyId))
      .where(eq(submissions.id, submission.id))
      .limit(1),
    db
      .select({ at: events.createdAt, data: events.data, by: users.displayName })
      .from(events)
      .leftJoin(users, eq(users.id, events.userId))
      .where(and(eq(events.entityType, "submission"), eq(events.entityId, submission.id), eq(events.type, "submission.stage_changed")))
      .orderBy(asc(events.createdAt), asc(events.id))
      .limit(100),
    invitesFor(submission.id),
  ]);
  const invited = new Set(invites.some((i) => i.status === "proposed" || i.status === "accepted") ? [submission.id] : []);
  const s = row!.submission;
  const snap = s.snapshot;
  return {
    ...rowOut(row!, invited),
    language: snap?.language ?? null,
    cv: snap?.cv ?? null,
    message: snap?.message ?? null,
    coverage: snap?.coverage ?? null,
    contacts: snap?.cv.contacts ?? [],
    rejectionReason: s.rejectionReason,
    firstViewedAt: iso(s.firstViewedAt),
    stageChangedAt: s.stageChangedAt.toISOString(),
    internalNotes: s.internalNotes,
    invites: invites.map(inviteOut),
    history: [
      { at: s.deliveredAt.toISOString(), from: null, to: "new" as const, by: null },
      ...history.map((h) => ({
        at: h.at.toISOString(),
        from: (h.data.from as SubmissionStage | undefined) ?? null,
        to: h.data.to as SubmissionStage,
        by: h.by,
      })),
    ],
  };
}

const contactOf = (snapshot: Submission["snapshot"], type: string) => snapshot?.cv.contacts.find((c) => c.type === type)?.value ?? "";

export const submissionRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    "/companies/:companyId/postings/:postingId/submissions",
    {
      schema: {
        tags: ["employer"],
        description:
          "Applicants to one posting, newest first or by how many of the listed skills their CV mentions. stage filters by " +
          "group: new (new and viewed), shortlisted (shortlisted and contacted), interview, offer (offer and hired), " +
          "rejected (rejected and withdrawn), all. exact filters by one stage instead. counts has every group.",
        params: PostingParams,
        querystring: ListQuery,
        response: { 200: ListOut },
      },
    },
    async (request) => {
      const { company } = await companyAccess(request, request.params.companyId);
      const posting = await db.query.postings.findFirst({
        where: and(eq(postings.id, request.params.postingId), eq(postings.companyId, company.id)),
        columns: { id: true },
      });
      if (!posting) throw postingNotFound();
      return list(eq(submissions.postingId, posting.id), company.id, request.query);
    },
  );

  app.get(
    "/companies/:companyId/submissions",
    {
      schema: {
        tags: ["employer"],
        description: "Applicants to every posting of the company, newest first. Same filters as a posting's list.",
        params: CompanyParams,
        querystring: ListQuery.omit({ sort: true, exact: true }),
        response: { 200: ListOut },
      },
    },
    async (request) => {
      const { company } = await companyAccess(request, request.params.companyId);
      return list(undefined, company.id, { ...request.query, sort: "newest" });
    },
  );

  app.get(
    "/companies/:companyId/submissions/:submissionId",
    {
      schema: {
        tags: ["employer"],
        description:
          "One applicant: exactly what they sent, what the CV mentions of the vacancy's skills, the stage and its history, " +
          "and the company's private notes. The first time any member opens it, new becomes viewed.",
        params: SubmissionParams,
        response: { 200: z.object({ submission: SubmissionOut }) },
      },
    },
    async (request) => {
      const { company } = await companyAccess(request, request.params.companyId);
      let submission = await findSubmission(company.id, request.params.submissionId);
      // A suspended company can still read its inbox, but changes nothing, not even "viewed".
      if (!company.suspendedAt) submission = await markViewed(submission, currentUser(request).id);
      return { submission: await detail(submission) };
    },
  );

  app.post(
    "/companies/:companyId/submissions/:submissionId/stage",
    {
      config: { rateLimit: { max: 600, timeWindow: "1 hour" } },
      schema: {
        tags: ["employer"],
        description:
          "Moves an applicant. rejected needs rejectionReason; rejected, hired and withdrawn are final. Contacted, " +
          "interview, offer and rejected are shown to the candidate and they are told.",
        params: SubmissionParams,
        body: z.object({ stage: z.enum(STAGE_TARGETS), rejectionReason: RejectionReason.optional() }),
        response: { 200: z.object({ submission: SubmissionOut }) },
      },
    },
    async (request) => {
      const { company } = await companyAccess(request, request.params.companyId, { write: true });
      const submission = await findSubmission(company.id, request.params.submissionId);
      const updated = await changeStage(submission, request.body.stage, request.body.rejectionReason, currentUser(request).id);
      return { submission: await detail(updated) };
    },
  );

  app.put(
    "/companies/:companyId/submissions/:submissionId/notes",
    {
      config: { rateLimit: { max: 600, timeWindow: "1 hour" } },
      schema: {
        tags: ["employer"],
        description:
          "The company's private notes about an applicant. Never shown to the candidate. Cleared when the candidate " +
          "withdraws or the CV is purged; after that, 409 applicant_removed.",
        params: SubmissionParams,
        body: z.object({
          internalNotes: z
            .string()
            .max(2000)
            .refine((v) => !v.includes("\0"), "Invalid text"),
        }),
        response: { 200: z.object({ submission: SubmissionOut }) },
      },
    },
    async (request) => {
      const { company } = await companyAccess(request, request.params.companyId, { write: true });
      const submission = await findSubmission(company.id, request.params.submissionId);
      const notes = request.body.internalNotes.trim();
      // Checked in the same statement as the write, so a withdrawal in between cannot leave notes behind.
      const [updated] = await db
        .update(submissions)
        .set({ internalNotes: notes || null, updatedAt: new Date() })
        .where(and(eq(submissions.id, submission.id), eq(submissions.companyId, company.id), isNotNull(submissions.snapshot)))
        .returning();
      if (!updated) throw applicantRemoved();
      await recordEvent({
        userId: currentUser(request).id,
        actor: "employer",
        type: "submission.notes_updated",
        entityType: "submission",
        entityId: submission.id,
        data: { companyId: company.id },
      });
      return { submission: await detail(updated) };
    },
  );

  app.get(
    "/companies/:companyId/submissions/:submissionId/cv.pdf",
    {
      config: { rateLimit: { max: 120, timeWindow: "1 hour" } },
      schema: { tags: ["employer"], description: "The applicant's CV as sent, as a PDF.", params: SubmissionParams },
    },
    async (request, reply) => {
      const { company } = await companyAccess(request, request.params.companyId);
      const submission = await findSubmission(company.id, request.params.submissionId);
      if (!submission.snapshot) throw submissionNotFound();
      const pdf = await renderCvPdf(submission.snapshot.cv, submission.snapshot.language, "ats");
      await recordEvent({
        userId: currentUser(request).id,
        actor: "employer",
        type: "employer.cv_downloaded",
        entityType: "submission",
        entityId: submission.id,
        data: { companyId: company.id },
      });
      const name = encodeURIComponent(cvFileName(submission.snapshot.fullName));
      reply
        .header("content-type", "application/pdf")
        .header("content-disposition", `attachment; filename="${name}"; filename*=UTF-8''${name}`)
        .header("cache-control", "private, no-store");
      return reply.send(pdf);
    },
  );

  app.get(
    "/companies/:companyId/postings/:postingId/submissions.csv",
    {
      config: { rateLimit: { max: 10, timeWindow: "1 hour" } },
      schema: {
        tags: ["employer"],
        description: "A posting's applicants as CSV: name, phone, email, Telegram, stage, applied date. Formula-safe.",
        params: PostingParams,
      },
    },
    async (request, reply) => {
      const { company } = await companyAccess(request, request.params.companyId);
      const posting = await db.query.postings.findFirst({
        where: and(eq(postings.id, request.params.postingId), eq(postings.companyId, company.id)),
        columns: { id: true },
      });
      if (!posting) throw postingNotFound();
      const rows = await db
        .select()
        .from(submissions)
        .where(and(eq(submissions.companyId, company.id), eq(submissions.postingId, posting.id)))
        .orderBy(desc(submissions.deliveredAt));
      const header = ["Name", "Phone", "Email", "Telegram", "Stage", "Applied"];
      const lines = rows.map((s) =>
        [
          s.snapshot?.fullName ?? "",
          contactOf(s.snapshot, "phone"),
          contactOf(s.snapshot, "email"),
          contactOf(s.snapshot, "telegram"),
          s.stage,
          s.deliveredAt.toISOString().slice(0, 10),
        ]
          .map(escapeCsvCell)
          .join(","),
      );
      await recordEvent({
        userId: currentUser(request).id,
        actor: "employer",
        type: "employer.applicants_exported",
        entityType: "posting",
        entityId: posting.id,
        data: { companyId: company.id, rows: rows.length },
      });
      reply
        .header("content-type", "text/csv; charset=utf-8")
        .header("content-disposition", `attachment; filename="applicants.csv"`)
        .header("cache-control", "private, no-store");
      // The byte order mark lets spreadsheet programs read Cyrillic and Uzbek letters correctly.
      return reply.send(`\uFEFF${[header.join(","), ...lines].join("\r\n")}`);
    },
  );

  app.get(
    "/companies/:companyId/overview",
    {
      schema: {
        tags: ["employer"],
        description:
          "The hiring workspace's first screen: new applicants and those waiting more than three days, up to five new " +
          "applicants oldest first, the next accepted interview, the last 7 days (suggestedTo: people whose feed suggested " +
          "a live vacancy of the company, null below 10 and rounded down; openedBy: people who opened one; applied, " +
          "shortlisted, interviews) and the postings' state.",
        params: CompanyParams,
        response: {
          200: z.object({
            newApplicants: z.number().int(),
            waiting: z.number().int(),
            stack: z.array(SubmissionRowOut),
            nextInterview: z.object({ submissionId: z.uuid(), startsAt: z.string(), fullName: z.string().nullable() }).nullable(),
            funnel7d: z.object({
              suggestedTo: z.number().int().nullable(),
              openedBy: z.number().int(),
              applied: z.number().int(),
              shortlisted: z.number().int(),
              interviews: z.number().int(),
            }),
            postings: z.object({ live: z.number().int(), pending: z.number().int(), expiringSoon: z.number().int() }),
          }),
        },
      },
    },
    async (request) => {
      const { company } = await companyAccess(request, request.params.companyId);
      const now = new Date();
      const since = new Date(now.getTime() - 7 * DAY);
      const mine = eq(submissions.companyId, company.id);
      const rules = feedRules();
      const [[counts], stack, [shown], [funnel], [posted], upcoming, opened] = await Promise.all([
        db
          .select({
            fresh: sql<number>`count(*) filter (where ${submissions.stage} = 'new')::int`,
            waiting: sql<number>`count(*) filter (where ${submissions.stage} in ('new', 'viewed') and ${submissions.deliveredAt} <= ${new Date(now.getTime() - WAITING_AFTER_DAYS * DAY).toISOString()}::timestamptz)::int`,
          })
          .from(submissions)
          .where(mine),
        db
          .select(rowColumns)
          .from(submissions)
          .innerJoin(vacancies, eq(vacancies.id, submissions.vacancyId))
          .where(and(mine, eq(submissions.stage, "new")))
          .orderBy(asc(submissions.deliveredAt), asc(submissions.id))
          .limit(5),
        db
          .select({ n: sql<number>`count(distinct ${matches.userId})::int` })
          .from(matches)
          .innerJoin(vacancies, eq(vacancies.id, matches.vacancyId))
          .where(and(eq(vacancies.companyId, company.id), gte(matches.createdAt, since), rules.live, rules.eligible, rules.shortlist)),
        db
          .select({
            applied: count(),
            shortlisted: sql<number>`count(*) filter (where ${submissions.stage} in ('shortlisted', 'contacted', 'interview', 'offer', 'hired'))::int`,
            interviews: sql<number>`count(*) filter (where ${submissions.stage} in ('interview', 'offer', 'hired'))::int`,
          })
          .from(submissions)
          .where(and(mine, gte(submissions.deliveredAt, since))),
        db
          .select({
            live: sql<number>`count(*) filter (where ${postings.status} = 'published')::int`,
            pending: sql<number>`count(*) filter (where ${postings.status} = 'pending_review')::int`,
            expiringSoon: sql<number>`count(*) filter (where ${postings.status} = 'published' and ${postings.expiresAt} > ${now.toISOString()}::timestamptz and ${postings.expiresAt} <= ${new Date(now.getTime() + EXPIRY_NOTICE_DAYS * DAY).toISOString()}::timestamptz)::int`,
          })
          .from(postings)
          .where(eq(postings.companyId, company.id)),
        nextInterview(company.id, now),
        openedSince(company.id, since),
      ]);
      const invited = await withLiveInvite(stack.map((r) => r.submission.id));
      return {
        newApplicants: counts?.fresh ?? 0,
        waiting: counts?.waiting ?? 0,
        stack: stack.map((r) => rowOut(r, invited)),
        nextInterview: upcoming,
        funnel7d: {
          // A count derived from candidates' feeds: hidden below 10 and rounded down (principle 7).
          suggestedTo: coarse(shown?.n ?? 0, SUGGESTED_MIN),
          openedBy: opened,
          applied: funnel?.applied ?? 0,
          shortlisted: funnel?.shortlisted ?? 0,
          interviews: funnel?.interviews ?? 0,
        },
        postings: { live: posted?.live ?? 0, pending: posted?.pending ?? 0, expiringSoon: posted?.expiringSoon ?? 0 },
      };
    },
  );
};
