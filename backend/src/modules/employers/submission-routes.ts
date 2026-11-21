/**
 * The employer's applicant inbox under /api/v1/employer/companies/:companyId (EMPLOYER_ADMIN_PLAN.md M5 step 7).
 * Registered inside `employerRoutes`, so the EMPLOYER_SIDE flag and sign-in come first; every route checks membership
 * with `companyAccess` and looks rows up by their id and the company id together. Not-yours is 404.
 *
 * Responses carry only what the candidate sent (the snapshot) and what the company itself did. Response schemas list
 * every field, so anything else (the candidate's account id, fact ids, other data) is stripped on the way out.
 */
import { and, asc, count, desc, eq, gte, inArray, isNull, sql, type SQL } from "drizzle-orm";
import type { FastifyRequest } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { db } from "../../db/client.js";
import {
  applicantReviews,
  events,
  matches,
  postings,
  submissions,
  users,
  vacancies,
  type PostingContent,
  type CompanyRole,
  type ReviewBand,
  type SnapshotAnswer,
  type SubmissionStage,
} from "../../db/schema.js";
import { ApiError } from "../../http/errors.js";
import { currentUser } from "../../http/security.js";
import { escapeCsvCell } from "../../lib/csv.js";
import { renderCvPdf } from "../applications/pdf.js";
import { cvFileName } from "../applications/sending.js";
import { recordEvent } from "../events/service.js";
import { feedRules } from "../feed/shortlist.js";
import { ALL_ROLES, companyAccess, DECIDING_ROLES, isDeciding, type CompanyAccess } from "./access.js";
import { notesFor, type NoteView } from "./notes.js";
import { findVisibleSubmission, redactForInterviewer, visibleTo } from "./team.js";
import { buildChecklist, effectiveResult } from "./assistant/checklist.js";
import { rowSummary, setOverride } from "./assistant/review.js";
import { DETAILS_MAX, draftMessage, MESSAGE_PURPOSES } from "./assistant/message.js";
import { openedSince, SUGGESTED_MIN } from "./activity.js";
import { coarse } from "./reach.js";
import { InviteOut, inviteOut } from "./invite-routes.js";
import { invitesFor, nextInterview, withLiveInvite } from "./invites.js";
import { postingNotFound } from "./publish.js";
import { questionText } from "./questions.js";
import {
  ADDED_MAX_BYTES,
  ADDED_MAX_FILES,
  addApplicants,
  confirmRequired,
  deleteAdded,
  FILE_EXTENSIONS,
  fileTooLarge,
  originalFile,
  seenBefore,
  type AddedFile,
} from "./added.js";
import { EXPIRY_NOTICE_DAYS } from "./maintenance.js";
import { WAITING_AFTER_DAYS } from "./submission-notices.js";
import {
  ALL_REJECTION_REASONS,
  applicantRemoved,
  changeStages,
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

const Stage = z.enum(["new", "viewed", "shortlisted", "contacted", "interview", "offer", "hired", "rejected", "withdrawn", "closed"]);
const Filter = z.enum(["new", "shortlisted", "interview", "offer", "rejected", "closed", "all"]);
// Reasons a member can choose; every stored reason (with `vacancy_closed`, set by closing) can come back.
const RejectionReason = z.enum(REJECTION_REASONS);
const StoredReason = z.enum(ALL_REJECTION_REASONS);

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

const Band = z.enum(["all", "most", "some", "none", "no_checklist", "check"]);
const BandFilter = z.enum(["all", "most", "some", "none", "no_checklist", "check", "unreviewed"]);
const ReviewStatus = z.enum(["pending", "ready", "failed", "waiting_allowance", "unavailable"]);
const Result = z.enum(["meets", "partly", "not_shown", "interview"]);
const Count = z.number().int().nullable();

/**
 * The assistant's reading of an applicant on a list row (HIRING_PLAN.md H3 step 8). Counts are null until a checklist
 * answer exists, and for a flagged CV. `stale` while it answers the vacancy's earlier must-haves.
 */
export const ReviewRowOut = z.object({
  status: ReviewStatus,
  band: Band.nullable(),
  mustMet: Count,
  mustPartly: Count,
  mustTotal: Count,
  niceMet: Count,
  niceTotal: Count,
  summary: z.string().nullable(),
  stale: z.boolean(),
});

const ReviewItemOut = z.object({
  id: z.string(),
  kind: z.enum(["must", "nice"]),
  source: z.enum(["must_have", "nice_to_have", "experience", "language", "question"]),
  text: z.string(),
  // H9: the screening question a `question` line comes from (decided by the answer, not by the assistant).
  questionId: z.string().optional(),
  years: z.number().optional(),
  language: z.string().optional(),
  // The assistant's answer, and the one that counts (the employer's own check when there is one).
  result: Result,
  effective: Result,
  quote: z.string().nullable(),
  note: z.string().nullable(),
  adjusted: z.enum(["no_quote", "years_short", "answered_no", "not_asked"]).optional(),
  checkedBy: z.object({ verdict: z.enum(["meets", "not_met"]), name: z.string().nullable(), at: z.string() }).nullable(),
});

/** H9: one screening question as the applicant read it, and their answer ("yes"/"no" for yes/no questions). */
export const ScreeningAnswerOut = z.object({
  id: z.string(),
  type: z.enum(["standard", "yes_no", "text"]),
  key: z.string().nullable(),
  text: z.string(),
  mustBeYes: z.boolean(),
  answer: z.string(),
});

/** The full review on an applicant's page: the summary, every line with its quote, and who checked which line. */
export const ReviewOut = ReviewRowOut.extend({
  flags: z.array(z.string()),
  items: z.array(ReviewItemOut),
  reviewedAt: z.string().nullable(),
});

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
  // Null for applicants delivered before the assistant read CVs (they keep the skills coverage) and once the CV is gone.
  review: ReviewRowOut.nullable(),
  // HIRING_PLAN.md H6: applied on the platform, or added by a member (who, how, and whether the CV is read yet).
  source: z.enum(["platform", "added"]),
  added: z
    .object({
      by: z.string().nullable(),
      via: z.enum(["upload", "telegram"]).nullable(),
      read: z.enum(["reading", "read", "failed"]).nullable(),
    })
    .nullable(),
  // H9: answers to the vacancy's screening questions (text answers shortened on rows); empty when none were asked.
  // Named screening so it is never confused with a candidate's saved answers, which employers never see.
  screening: z.array(ScreeningAnswerOut),
  // H12: the member this applicant is assigned to (an id from the team list), or null.
  assigneeUserId: z.uuid().nullable(),
});

/** H12: one note of the team's thread, with the author's and mentioned colleagues' display names only. */
export const NoteOut = z.object({
  id: z.uuid(),
  authorName: z.string().nullable(),
  mine: z.boolean(),
  body: z.string(),
  mentions: z.array(z.object({ userId: z.uuid(), name: z.string().nullable() })),
  createdAt: z.string(),
});
export const noteOut = (n: NoteView) => ({
  id: n.id,
  authorName: n.authorName?.trim() || null,
  mine: n.mine,
  body: n.body,
  mentions: n.mentions,
  createdAt: n.createdAt.toISOString(),
});

export const SubmissionOut = SubmissionRowOut.extend({
  language: z.enum(["uz", "uz_cyrl", "ru", "en"]).nullable(),
  cv: EmployerCv.nullable(),
  message: z.object({ subject: z.string().nullable(), body: z.string() }).nullable(),
  coverage: Coverage.nullable(),
  contacts: z.array(z.object({ type: z.string(), value: z.string(), label: z.string().optional() })),
  rejectionReason: StoredReason.nullable(),
  firstViewedAt: z.string().nullable(),
  stageChangedAt: z.string(),
  // H12: the team's notes, oldest first. Removed with the CV.
  notes: z.array(NoteOut),
  // M6: every interview invitation to this applicant, newest first.
  invites: z.array(InviteOut),
  history: z.array(z.object({ at: z.string(), from: Stage.nullable(), to: Stage, by: z.string().nullable() })),
  review: ReviewOut.nullable(),
  // H6: an added applicant's original file (open or download it), null once removed and for platform applicants.
  original: z.object({ mediaType: z.string(), bytes: z.number().int() }).nullable(),
  // H6: this company's earlier rows with the same phone, email or Telegram handle; never another company's.
  seenBefore: z.array(z.object({ postingTitle: z.string(), stage: Stage, at: z.string(), source: z.enum(["platform", "added"]) })),
});

const Sort = z.enum(["fit", "newest", "oldest", "coverage"]);
type Sort = z.infer<typeof Sort>;
const ListOut = z.object({
  items: z.array(SubmissionRowOut),
  // The order used: a posting with must-haves defaults to fit, everything else to newest.
  sort: Sort,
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
  // fit: must-haves shown, then partly shown, then nice-to-haves, then who applied first. coverage is the M5 order.
  sort: Sort.optional(),
  // One band; unreviewed is everyone without a band yet (not read yet, applied before H3, AI off).
  band: BandFilter.optional(),
  // H9: answers to screening questions: `<questionId>:yes` or `<questionId>:no`, or `no` for everyone who answered no
  // to a question that must be answered yes.
  answer: z
    .string()
    .regex(/^(no|[a-z0-9]{4,16}:(yes|no))$/)
    .optional(),
  // H12: only the applicants assigned to the caller.
  assigned: z.enum(["me"]).optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
});
const CompanyListQuery = ListQuery.omit({ exact: true }).extend({ sort: z.enum(["newest", "oldest"]).optional() });
const ItemParams = SubmissionParams.extend({ itemId: z.string().regex(/^[0-9a-f]{12}$/) });

const iso = (d: Date | null) => (d ? d.toISOString() : null);
const reviewItemNotFound = () => new ApiError(404, "not_found", "This line is not in the applicant's checklist");

type ChecklistContent = Pick<PostingContent, "mustHaves" | "niceToHaves" | "experienceYearsMin" | "languagesRequired" | "questions">;

const addedByName = sql<string | null>`(select u.display_name from users u where u.id = ${submissions.addedBy})`;

export const rowColumns = {
  submission: submissions,
  title: vacancies.title,
  addedBy: addedByName,
  review: applicantReviews,
  // The parts of the vacancy the checklist is built from, to tell a review made against earlier must-haves.
  checklist: sql<ChecklistContent | null>`case when ${postings.id} is null then null else jsonb_build_object('mustHaves', ${postings.content}->'mustHaves', 'niceToHaves', ${postings.content}->'niceToHaves', 'experienceYearsMin', ${postings.content}->'experienceYearsMin', 'languagesRequired', ${postings.content}->'languagesRequired', 'questions', ${postings.content}->'questions') end`,
  mentioned: sql<number>`coalesce(jsonb_array_length(${submissions.snapshot}->'coverage'->'skills'->'mentioned'), 0)::int`,
  listed: sql<number>`(coalesce(jsonb_array_length(${submissions.snapshot}->'coverage'->'skills'->'mentioned'), 0) + coalesce(jsonb_array_length(${submissions.snapshot}->'coverage'->'skills'->'notMentioned'), 0))::int`,
};

type Review = typeof applicantReviews.$inferSelect;
type Row = {
  submission: Submission;
  title: string;
  addedBy: string | null;
  mentioned: number;
  listed: number;
  review: Review | null;
  checklist: ChecklistContent | null;
};

function reviewRowOut(review: Review | null, checklist: ChecklistContent | null, full = false) {
  if (!review) return null;
  const c = review.counts;
  const answered = review.items.length > 0 || review.band === "check";
  return {
    status: review.status,
    band: review.band,
    mustMet: c?.mustMet ?? null,
    mustPartly: c?.mustPartly ?? null,
    mustTotal: c?.mustTotal ?? null,
    niceMet: c?.niceMet ?? null,
    niceTotal: c?.niceTotal ?? null,
    summary: full ? review.summary : rowSummary(review.summary),
    stale: answered && !!checklist && review.requirementsHash !== buildChecklist(checklist).hash,
  };
}

export function rowOut(r: Row, invited: Set<string>, full = false) {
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
    // Nothing is shown once the CV is gone.
    review: s.snapshot ? reviewRowOut(r.review, r.checklist) : null,
    source: s.source,
    added:
      s.source === "added"
        ? { by: r.addedBy?.trim() || null, via: s.addedVia, read: s.snapshot ? (s.document?.status ?? null) : null }
        : null,
    screening: screeningOut(s.snapshot?.answers, full),
    assigneeUserId: s.assigneeUserId,
  };
}

/** Row answers are short: a text answer is cut to one line; the applicant's page has every word. */
export const ROW_ANSWER_MAX = 120;
function screeningOut(answers: SnapshotAnswer[] | undefined, full: boolean) {
  return (answers ?? []).map((a) => ({
    id: a.id,
    type: a.type,
    key: a.key,
    text: a.text,
    mustBeYes: a.mustBeYes,
    answer: full || a.answer.length <= ROW_ANSWER_MAX ? a.answer : `${a.answer.slice(0, ROW_ANSWER_MAX - 1).trimEnd()}…`,
  }));
}

export const joinReview = eq(applicantReviews.submissionId, submissions.id);
export const joinPosting = eq(postings.id, submissions.postingId);

/** Band order for the Overview stack: best shown first; unreviewed, then flagged, last (`BAND_RANK` in checklist.ts). */
export const bandRank = sql`case ${applicantReviews.band} when 'all' then 0 when 'most' then 1 when 'some' then 2 when 'none' then 3 when 'no_checklist' then 4 when 'check' then 6 else 5 end`;
const countOf = (key: string) => sql`(${applicantReviews.counts}->>${key})::int`;

/** The fit order (HIRING_PLAN.md H3 step 6, `compareFit`): reviewed rows first; flagged and unreviewed ones after. */
const fitOrder = [
  sql`(${applicantReviews.counts} is not null and coalesce(${applicantReviews.band}, '') <> 'check') desc`,
  sql`${countOf("mustMet")} desc nulls last`,
  sql`${countOf("mustPartly")} desc nulls last`,
  sql`${countOf("niceMet")} desc nulls last`,
  asc(submissions.deliveredAt),
  asc(submissions.id),
];

function orderFor(sort: Sort): SQL[] {
  if (sort === "fit") return fitOrder;
  if (sort === "oldest") return [asc(submissions.deliveredAt), asc(submissions.id)];
  if (sort === "coverage") return [desc(rowColumns.mentioned), desc(submissions.deliveredAt), desc(submissions.id)];
  return [desc(submissions.deliveredAt), desc(submissions.id)];
}

/** H9: one question's answer, or anyone who answered no to a must-be-yes question. Withdrawn people have no answers. */
function answerWhere(answer: string | undefined): SQL | undefined {
  if (!answer) return undefined;
  if (answer === "no") {
    return sql`exists (select 1 from jsonb_array_elements(coalesce(${submissions.snapshot}->'answers', '[]'::jsonb)) a where (a->>'mustBeYes')::boolean and a->>'answer' = 'no')`;
  }
  const [id, value] = answer.split(":");
  return sql`exists (select 1 from jsonb_array_elements(coalesce(${submissions.snapshot}->'answers', '[]'::jsonb)) a where a->>'id' = ${id} and a->>'type' = 'yes_no' and a->>'answer' = ${value})`;
}

function bandWhere(band: z.infer<typeof BandFilter> | undefined): SQL | undefined {
  if (!band) return undefined;
  return band === "unreviewed" ? isNull(applicantReviews.band) : eq(applicantReviews.band, band as ReviewBand);
}

type ListParams = Omit<z.infer<typeof ListQuery>, "sort"> & { sort: Sort };

/** Who is asking: an interviewer sees only their applicants, without contacts (H12). */
export type Viewer = { userId: string; role: CompanyRole };
const viewerOf = (request: FastifyRequest, access: CompanyAccess): Viewer => ({ userId: currentUser(request).id, role: access.role });

async function list(where: SQL | undefined, companyId: string, query: ListParams, viewer: Viewer) {
  const stageWhere = query.exact
    ? eq(submissions.stage, query.exact)
    : query.stage === "all"
      ? undefined
      : inArray(submissions.stage, [...STAGE_FILTERS[query.stage as Exclude<StageFilter, "all">]]);
  const base = and(
    eq(submissions.companyId, companyId),
    where,
    visibleTo(viewer, viewer.userId),
    query.assigned === "me" ? eq(submissions.assigneeUserId, viewer.userId) : undefined,
  );
  const filtered = and(base, stageWhere, bandWhere(query.band), answerWhere(query.answer));
  const [rows, [total], counts] = await Promise.all([
    db
      .select(rowColumns)
      .from(submissions)
      .innerJoin(vacancies, eq(vacancies.id, submissions.vacancyId))
      .leftJoin(applicantReviews, joinReview)
      .leftJoin(postings, joinPosting)
      .where(filtered)
      .orderBy(...orderFor(query.sort))
      .limit(PAGE_SIZE)
      .offset((query.page - 1) * PAGE_SIZE),
    db.select({ n: count() }).from(submissions).leftJoin(applicantReviews, joinReview).where(filtered),
    db.select({ stage: submissions.stage, n: count() }).from(submissions).where(base).groupBy(submissions.stage),
  ]);
  const invited = await withLiveInvite(rows.map((r) => r.submission.id));
  const byStage = Object.fromEntries(counts.map((c) => [c.stage, c.n])) as Partial<Record<SubmissionStage, number>>;
  const grouped: Record<string, number> = { all: counts.reduce((sum, c) => sum + c.n, 0) };
  for (const [filter, stages] of Object.entries(STAGE_FILTERS)) grouped[filter] = stages.reduce((sum, st) => sum + (byStage[st] ?? 0), 0);
  return {
    items: rows.map((r) => rowOut(r, invited)),
    sort: query.sort,
    total: total?.n ?? 0,
    page: query.page,
    pageSize: PAGE_SIZE,
    counts: grouped,
  };
}

/** The full review with who checked which line (members' display names, as in the history). */
async function reviewDetail(row: Row) {
  const review = row.review;
  if (!review || !row.submission.snapshot) return null;
  const byIds = [...new Set(Object.values(review.overrides).map((o) => o.by))].filter((id): id is string => !!id);
  const names = new Map<string, string | null>(
    byIds.length
      ? (await db.select({ id: users.id, name: users.displayName }).from(users).where(inArray(users.id, byIds))).map((u) => [u.id, u.name])
      : [],
  );
  return {
    ...reviewRowOut(review, row.checklist, true)!,
    flags: review.flags,
    reviewedAt: iso(review.reviewedAt),
    items: review.items.map((item) => {
      const own = review.overrides[item.id];
      return {
        id: item.id,
        kind: item.kind,
        source: item.source,
        text: item.text,
        ...(item.years !== undefined ? { years: item.years } : {}),
        ...(item.language !== undefined ? { language: item.language } : {}),
        ...(item.questionId !== undefined ? { questionId: item.questionId } : {}),
        result: item.result,
        effective: effectiveResult(item, review.overrides),
        quote: item.quote,
        note: item.note,
        ...(item.adjusted ? { adjusted: item.adjusted } : {}),
        checkedBy: own ? { verdict: own.verdict, name: own.by ? (names.get(own.by) ?? null) : null, at: own.at } : null,
      };
    }),
  };
}

async function detail(submission: Submission, viewer: Viewer) {
  const deciding = isDeciding(viewer.role);
  const [[row], history, invites, seen, notes] = await Promise.all([
    db
      .select(rowColumns)
      .from(submissions)
      .innerJoin(vacancies, eq(vacancies.id, submissions.vacancyId))
      .leftJoin(applicantReviews, joinReview)
      .leftJoin(postings, joinPosting)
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
    // H6 matches people by their contacts, which an interviewer does not see.
    deciding ? seenBefore(submission) : Promise.resolve([]),
    notesFor(submission, viewer.userId),
  ]);
  const invited = new Set(invites.some((i) => i.status === "proposed" || i.status === "accepted") ? [submission.id] : []);
  const s = row!.submission;
  const snap = s.snapshot;
  // H12: an interviewer judges the work and does not contact the person: no contacts anywhere in what they read.
  const shown = snap && !deciding ? redactForInterviewer(snap.cv, snap.message ?? null) : null;
  return {
    ...rowOut(row!, invited, true),
    language: snap?.language ?? null,
    cv: shown ? shown.cv : (snap?.cv ?? null),
    message: shown ? shown.message : (snap?.message ?? null),
    coverage: snap?.coverage ?? null,
    contacts: deciding ? (snap?.cv.contacts ?? []) : [],
    rejectionReason: s.rejectionReason,
    firstViewedAt: iso(s.firstViewedAt),
    stageChangedAt: s.stageChangedAt.toISOString(),
    notes: notes.map(noteOut),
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
    review: await reviewDetail(row!),
    // Downloading files is for those who decide (D13).
    original: deciding && s.source === "added" && s.document ? { mediaType: s.document.mediaType, bytes: s.document.bytes } : null,
    seenBefore: seen,
  };
}

/**
 * Limits counted per company rather than per member (HIRING_PLAN.md H4): one event per call, counted over the last
 * hour after membership was checked, so nobody outside the company can use up its allowance.
 */
export async function refuseOverCompanyLimit(companyId: string, type: string, max: number, now = new Date()): Promise<void> {
  const [row] = await db
    .select({ n: count() })
    .from(events)
    .where(
      and(
        eq(events.type, type),
        eq(events.entityType, "company"),
        eq(events.entityId, companyId),
        gte(events.createdAt, new Date(now.getTime() - 3_600_000)),
      ),
    );
  if ((row?.n ?? 0) >= max) throw new ApiError(429, "rate_limited", "Too many requests. Please wait a moment.");
}

const BULK_EVENT = "employer.bulk_answered";
const BULK_PER_HOUR = 30;
const MESSAGE_EVENT = "employer.message_drafted";
const MESSAGE_PER_HOUR = 60;
/** The review mode's queue holds at most this many people; the rest wait for the next pass. */
const QUEUE_MAX = 200;

const contactOf = (snapshot: Submission["snapshot"], type: string) => snapshot?.cv.contacts.find((c) => c.type === type)?.value ?? "";

export const submissionRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    "/companies/:companyId/postings/:postingId/submissions",
    {
      schema: {
        tags: ["employer"],
        description:
          "Applicants to one posting. sort: fit (must-haves the CV shows, then partly shown, then nice-to-haves, then who " +
          "applied first; the default when the vacancy has must-haves), newest (the default otherwise), oldest, or coverage " +
          "(listed skills mentioned). Sorting never hides anyone. band filters by the assistant's band (unreviewed: no band " +
          "yet). stage filters by group: new (new and viewed), shortlisted (shortlisted and contacted), interview, offer " +
          "(offer and hired), rejected (rejected and withdrawn), closed (the vacancy closed before a decision), all. exact " +
          "filters by one stage instead. counts has every group.",
        params: PostingParams,
        querystring: ListQuery,
        response: { 200: ListOut },
      },
    },
    async (request) => {
      const access = await companyAccess(request, request.params.companyId, { roles: DECIDING_ROLES });
      const { company } = access;
      const posting = await db.query.postings.findFirst({
        where: and(eq(postings.id, request.params.postingId), eq(postings.companyId, company.id)),
        columns: { id: true, content: true },
      });
      if (!posting) throw postingNotFound();
      const sort = request.query.sort ?? (buildChecklist(posting.content).items.some((i) => i.kind === "must") ? "fit" : "newest");
      return list(eq(submissions.postingId, posting.id), company.id, { ...request.query, sort }, viewerOf(request, access));
    },
  );

  app.get(
    "/companies/:companyId/postings/:postingId/submissions/queue",
    {
      schema: {
        tags: ["employer"],
        description:
          "Review mode's order: the ids of new and viewed applicants to one posting, those waiting more than three days " +
          "first (oldest first), then the fit order (must-haves shown, partly shown, nice-to-haves, who applied first). " +
          "At most 200; total counts them all.",
        params: PostingParams,
        response: { 200: z.object({ ids: z.array(z.uuid()), total: z.number().int() }) },
      },
    },
    async (request) => {
      const { company } = await companyAccess(request, request.params.companyId, { roles: DECIDING_ROLES });
      const posting = await db.query.postings.findFirst({
        where: and(eq(postings.id, request.params.postingId), eq(postings.companyId, company.id)),
        columns: { id: true },
      });
      if (!posting) throw postingNotFound();
      const waitedSince = new Date(Date.now() - WAITING_AFTER_DAYS * DAY).toISOString();
      const waited = sql`(${submissions.deliveredAt} <= ${waitedSince}::timestamptz)`;
      const where = and(
        eq(submissions.companyId, company.id),
        eq(submissions.postingId, posting.id),
        inArray(submissions.stage, [...STAGE_FILTERS.new]),
      );
      const [rows, [total]] = await Promise.all([
        db
          .select({ id: submissions.id })
          .from(submissions)
          .leftJoin(applicantReviews, joinReview)
          .where(where)
          .orderBy(sql`${waited} desc`, sql`case when ${waited} then ${submissions.deliveredAt} end asc nulls last`, ...fitOrder)
          .limit(QUEUE_MAX),
        db.select({ n: count() }).from(submissions).where(where),
      ]);
      return { ids: rows.map((r) => r.id), total: total?.n ?? 0 };
    },
  );

  app.get(
    "/companies/:companyId/submissions",
    {
      schema: {
        tags: ["employer"],
        description:
          "Applicants to every posting of the company, newest (default) or oldest first. Same stage and band filters as a " +
          "posting's list; the fit order only makes sense inside one vacancy.",
        params: CompanyParams,
        querystring: CompanyListQuery,
        response: { 200: ListOut },
      },
    },
    async (request) => {
      const access = await companyAccess(request, request.params.companyId, { roles: ALL_ROLES });
      return list(undefined, access.company.id, { ...request.query, sort: request.query.sort ?? "newest" }, viewerOf(request, access));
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
      const access = await companyAccess(request, request.params.companyId, { roles: ALL_ROLES });
      const viewer = viewerOf(request, access);
      let submission = await findVisibleSubmission(access, viewer.userId, request.params.submissionId);
      // A suspended company can still read its inbox, but changes nothing, not even "viewed". An interviewer's
      // reading is not the company's answer, so it leaves the stage alone (H12).
      if (!access.company.suspendedAt && isDeciding(access.role)) submission = await markViewed(submission, viewer.userId);
      return { submission: await detail(submission, viewer) };
    },
  );

  app.post(
    "/companies/:companyId/submissions/:submissionId/stage",
    {
      config: { rateLimit: { max: 600, timeWindow: "1 hour" } },
      schema: {
        tags: ["employer"],
        description:
          "Moves an applicant. rejected needs rejectionReason; rejected, hired, withdrawn and closed are final. Contacted, " +
          "interview, offer and rejected are shown to the candidate and they are told.",
        params: SubmissionParams,
        body: z.object({ stage: z.enum(STAGE_TARGETS), rejectionReason: RejectionReason.optional() }),
        response: { 200: z.object({ submission: SubmissionOut }) },
      },
    },
    async (request) => {
      const access = await companyAccess(request, request.params.companyId, { write: true, roles: DECIDING_ROLES });
      const submission = await findSubmission(access.company.id, request.params.submissionId);
      const updated = await changeStage(submission, request.body.stage, request.body.rejectionReason, currentUser(request).id);
      return { submission: await detail(updated, viewerOf(request, access)) };
    },
  );

  app.post(
    "/companies/:companyId/submissions/bulk",
    {
      config: { rateLimit: { max: 120, timeWindow: "1 hour" } },
      schema: {
        tags: ["employer"],
        description:
          "Answers many applicants at once (1-100 ids). Every row goes through the same change as one at a time, with its " +
          "own event and the same message to the candidate. Per id: ok, or a code: not_found (no such applicant in this " +
          "company, including another company's ids), final (already rejected, hired, withdrawn or closed; skipped), " +
          "invalid_transition (changed meanwhile). rejected needs rejectionReason. At most 30 calls per hour per company " +
          "(429 rate_limited).",
        params: CompanyParams,
        body: z.object({
          ids: z.array(z.uuid()).min(1).max(100),
          stage: z.enum(STAGE_TARGETS),
          rejectionReason: RejectionReason.optional(),
        }),
        response: {
          200: z.object({ results: z.array(z.object({ id: z.uuid(), ok: z.boolean(), code: z.string().optional() })) }),
        },
      },
    },
    async (request) => {
      const { company } = await companyAccess(request, request.params.companyId, { write: true, roles: DECIDING_ROLES });
      const { ids, stage, rejectionReason } = request.body;
      if (stage === "rejected" && !rejectionReason) throw new ApiError(400, "reason_required", "Choose a reason");
      await refuseOverCompanyLimit(company.id, BULK_EVENT, BULK_PER_HOUR);
      const userId = currentUser(request).id;
      // Counted before the work, so two calls at once both count.
      await recordEvent({
        userId,
        actor: "employer",
        type: BULK_EVENT,
        entityType: "company",
        entityId: company.id,
        data: { stage, count: ids.length, ...(rejectionReason ? { reason: rejectionReason } : {}) },
      });
      return { results: await changeStages(company.id, ids, stage, rejectionReason, userId) };
    },
  );

  app.post(
    "/companies/:companyId/submissions/:submissionId/message",
    {
      config: { rateLimit: { max: 120, timeWindow: "1 hour" } },
      schema: {
        tags: ["employer"],
        description:
          "A ready message to the applicant, for the employer to send from their own Telegram or read out on a call. " +
          "purpose: invite_to_talk, ask_for_document, ask_availability, not_selected, offer_call, after_no_show; details: " +
          "up to 200 characters of the employer's own words (a document, a time). Written in the language of what the " +
          "applicant sent, with the company name, the vacancy title and the applicant's name as written. source: ai, or " +
          "template without AI. Nothing is stored or sent. At most 60 per hour per company (429 rate_limited).",
        params: SubmissionParams,
        body: z.object({
          purpose: z.enum(MESSAGE_PURPOSES),
          details: z
            .string()
            .max(DETAILS_MAX)
            .refine((v) => !v.includes("\0"), "Invalid text")
            .optional(),
        }),
        response: { 200: z.object({ text: z.string(), source: z.enum(["ai", "template"]) }) },
      },
    },
    async (request) => {
      const { company } = await companyAccess(request, request.params.companyId, { write: true, roles: DECIDING_ROLES });
      const submission = await findSubmission(company.id, request.params.submissionId);
      const snapshot = submission.snapshot;
      if (!snapshot) throw applicantRemoved();
      await refuseOverCompanyLimit(company.id, MESSAGE_EVENT, MESSAGE_PER_HOUR);
      const userId = currentUser(request).id;
      await recordEvent({
        userId,
        actor: "employer",
        type: MESSAGE_EVENT,
        entityType: "company",
        entityId: company.id,
        data: { submissionId: submission.id, purpose: request.body.purpose },
      });
      const vacancy = await db.query.vacancies.findFirst({ where: eq(vacancies.id, submission.vacancyId), columns: { title: true } });
      return draftMessage(company, userId, {
        purpose: request.body.purpose,
        details: request.body.details?.trim() || null,
        language: snapshot.language,
        name: snapshot.fullName,
        company: company.name,
        title: vacancy?.title ?? "",
      });
    },
  );

  app.put(
    "/companies/:companyId/submissions/:submissionId/review/items/:itemId",
    {
      config: { rateLimit: { max: 600, timeWindow: "1 hour" } },
      schema: {
        tags: ["employer"],
        description:
          "The employer's own check of one checklist line: meets (I checked: has it), not_met (I checked: doesn't have it) " +
          "or clear. It replaces the assistant's answer in the counts, band and order, shows who checked, and survives " +
          "re-checks while the line's text is unchanged. 404 when the line is not in this applicant's checklist.",
        params: ItemParams,
        body: z.object({ verdict: z.enum(["meets", "not_met", "clear"]) }),
        response: { 200: z.object({ submission: SubmissionOut }) },
      },
    },
    async (request) => {
      const access = await companyAccess(request, request.params.companyId, { write: true, roles: DECIDING_ROLES });
      const { company } = access;
      const submission = await findSubmission(company.id, request.params.submissionId);
      if (!submission.snapshot) throw applicantRemoved();
      const userId = currentUser(request).id;
      if (!(await setOverride(submission.id, request.params.itemId, request.body.verdict, userId))) throw reviewItemNotFound();
      await recordEvent({
        userId,
        actor: "employer",
        type: "employer.review_overridden",
        entityType: "submission",
        entityId: submission.id,
        data: { companyId: company.id, itemId: request.params.itemId, verdict: request.body.verdict },
      });
      return { submission: await detail(submission, viewerOf(request, access)) };
    },
  );

  app.post(
    "/companies/:companyId/submissions/:submissionId/review/report",
    {
      config: { rateLimit: { max: 60, timeWindow: "1 hour" } },
      schema: {
        tags: ["employer"],
        description:
          "Reports a wrong checklist answer to the platform. Only ids and codes are recorded (company, applicant, line, " +
          "prompt version), never the CV or the answer; Admin -> AI counts these per 100 reviews.",
        params: SubmissionParams,
        body: z.object({ itemId: z.string().regex(/^[0-9a-f]{12}$/) }),
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      const { company } = await companyAccess(request, request.params.companyId, { roles: DECIDING_ROLES });
      const submission = await findSubmission(company.id, request.params.submissionId);
      if (!submission.snapshot) throw applicantRemoved();
      const review = await db.query.applicantReviews.findFirst({
        where: eq(applicantReviews.submissionId, submission.id),
        columns: { items: true, model: true, promptVersion: true },
      });
      if (!review?.items.some((i) => i.id === request.body.itemId)) throw reviewItemNotFound();
      await recordEvent({
        userId: currentUser(request).id,
        actor: "employer",
        type: "employer.review_reported",
        entityType: "submission",
        entityId: submission.id,
        data: { companyId: company.id, itemId: request.body.itemId, promptVersion: review.promptVersion, model: review.model },
      });
      return reply.status(204).send(null);
    },
  );

  app.post(
    "/companies/:companyId/postings/:postingId/applicants",
    {
      config: { rateLimit: { max: 60, timeWindow: "1 hour" } },
      schema: {
        tags: ["employer"],
        consumes: ["multipart/form-data"],
        description:
          "Adds applicants who sent their CVs elsewhere (HIRING_PLAN.md H6): multipart with 1-10 `files` (PDF, DOCX, JPG, " +
          "PNG or WebP by their content, 10 MB each) and the field `confirm=true` (these people sent their CVs for this " +
          "vacancy; 400 confirm_required otherwise). Each file becomes one applicant at new, read in the background and " +
          "then checked like a platform applicant. Only for a live or paused vacancy (409 posting_not_open). At most " +
          "addedPerDay a local day per company (429 added_limit). We never message these people.",
        params: PostingParams,
        response: { 201: z.object({ ids: z.array(z.uuid()) }) },
      },
    },
    async (request, reply) => {
      const { company } = await companyAccess(request, request.params.companyId, { write: true, roles: DECIDING_ROLES });
      const files: AddedFile[] = [];
      let confirm = false;
      if (!request.isMultipart()) throw new ApiError(400, "bad_request", "Attach the CVs as files");
      try {
        for await (const part of request.parts({ limits: { fileSize: ADDED_MAX_BYTES, files: ADDED_MAX_FILES, fields: 3 } })) {
          if (part.type === "file") files.push({ data: await part.toBuffer() });
          else if (part.fieldname === "confirm") confirm = part.value === "true";
        }
      } catch (error) {
        const code = error instanceof Error && "code" in error ? String(error.code) : "";
        if (code === "FST_REQ_FILE_TOO_LARGE") throw fileTooLarge();
        if (code === "FST_FILES_LIMIT") throw new ApiError(400, "bad_request", "Add at most 10 CVs at a time");
        throw error;
      }
      if (!confirm) throw confirmRequired();
      const ids = await addApplicants(company, request.params.postingId, files, currentUser(request).id, "upload");
      return reply.status(201).send({ ids });
    },
  );

  app.get(
    "/companies/:companyId/submissions/:submissionId/original",
    {
      config: { rateLimit: { max: 120, timeWindow: "1 hour" } },
      schema: {
        tags: ["employer"],
        description:
          "The original file of an applicant the employer added, as an attachment (private, no-store). 409 not_added for " +
          "platform applicants (their CV is cv.pdf); 404 once the file was removed.",
        params: SubmissionParams,
      },
    },
    async (request, reply) => {
      const { company } = await companyAccess(request, request.params.companyId, { roles: DECIDING_ROLES });
      const submission = await findSubmission(company.id, request.params.submissionId);
      const file = await originalFile(submission);
      await recordEvent({
        userId: currentUser(request).id,
        actor: "employer",
        type: "employer.original_downloaded",
        entityType: "submission",
        entityId: submission.id,
        data: { companyId: company.id },
      });
      const name = `cv.${FILE_EXTENSIONS[file.mediaType]}`;
      reply
        .header("content-type", file.mediaType)
        .header("content-disposition", `attachment; filename="${name}"`)
        .header("cache-control", "private, no-store")
        .header("x-content-type-options", "nosniff");
      return reply.send(file.data);
    },
  );

  app.delete(
    "/companies/:companyId/submissions/:submissionId",
    {
      config: { rateLimit: { max: 300, timeWindow: "1 hour" } },
      schema: {
        tags: ["employer"],
        description:
          "Deletes an applicant the employer added: the row, the assistant's review, notes and the stored file. Owners and " +
          "recruiters only. 409 not_added for platform applicants (only the candidate can withdraw those).",
        params: SubmissionParams,
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      const { company } = await companyAccess(request, request.params.companyId, { write: true, roles: DECIDING_ROLES });
      const submission = await findSubmission(company.id, request.params.submissionId);
      await deleteAdded(submission, currentUser(request).id);
      return reply.status(204).send(null);
    },
  );

  app.get(
    "/companies/:companyId/submissions/:submissionId/cv.pdf",
    {
      config: { rateLimit: { max: 120, timeWindow: "1 hour" } },
      schema: { tags: ["employer"], description: "The applicant's CV as sent, as a PDF.", params: SubmissionParams },
    },
    async (request, reply) => {
      const { company } = await companyAccess(request, request.params.companyId, { roles: DECIDING_ROLES });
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
        description:
          "A posting's applicants as CSV: name, phone, email, Telegram, stage, applied date, must-haves shown (for example " +
          "4/5, empty when not read), source, and one column per screening question with each answer. Formula-safe.",
        params: PostingParams,
      },
    },
    async (request, reply) => {
      const { company } = await companyAccess(request, request.params.companyId, { roles: DECIDING_ROLES });
      const posting = await db.query.postings.findFirst({
        where: and(eq(postings.id, request.params.postingId), eq(postings.companyId, company.id)),
        columns: { id: true, content: true },
      });
      if (!posting) throw postingNotFound();
      // H9: the vacancy's current questions, in English like the other headers (custom ones as the employer wrote them).
      const questions = posting.content.questions ?? [];
      const rows = await db
        .select({ s: submissions, counts: applicantReviews.counts, band: applicantReviews.band })
        .from(submissions)
        .leftJoin(applicantReviews, joinReview)
        .where(and(eq(submissions.companyId, company.id), eq(submissions.postingId, posting.id)))
        .orderBy(desc(submissions.deliveredAt));
      const header = [
        "Name",
        "Phone",
        "Email",
        "Telegram",
        "Stage",
        "Applied",
        "Must-haves shown",
        "Source",
        ...questions.map((q) => questionText(q, "en")),
      ].map(escapeCsvCell);
      const lines = rows.map(({ s, counts, band }) =>
        [
          s.snapshot?.fullName ?? "",
          contactOf(s.snapshot, "phone"),
          contactOf(s.snapshot, "email"),
          contactOf(s.snapshot, "telegram"),
          s.stage,
          s.deliveredAt.toISOString().slice(0, 10),
          s.snapshot && counts && band !== "check" && counts.mustTotal > 0 ? `${counts.mustMet}/${counts.mustTotal}` : "",
          // H6: applied on the platform, or added by a member.
          s.source,
          ...questions.map((q) => s.snapshot?.answers?.find((a) => a.id === q.id)?.answer ?? ""),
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
          "applicants (those waiting more than three days first, oldest first; then by the must-haves their CV shows; " +
          "then oldest first), the next accepted interview, the last 7 days (suggestedTo: people whose feed suggested " +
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
      const { company } = await companyAccess(request, request.params.companyId, { roles: DECIDING_ROLES });
      const now = new Date();
      const since = new Date(now.getTime() - 7 * DAY);
      const mine = eq(submissions.companyId, company.id);
      const rules = feedRules();
      const waitedSince = new Date(now.getTime() - WAITING_AFTER_DAYS * DAY).toISOString();
      const waited = sql`(${submissions.deliveredAt} <= ${waitedSince}::timestamptz)`;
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
          .leftJoin(applicantReviews, joinReview)
          .leftJoin(postings, joinPosting)
          .where(and(mine, eq(submissions.stage, "new")))
          .orderBy(
            sql`${waited} desc`,
            sql`case when ${waited} then 0 else ${bandRank} end`,
            asc(submissions.deliveredAt),
            asc(submissions.id),
          )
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
