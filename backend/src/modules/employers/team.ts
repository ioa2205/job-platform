/**
 * Working as a team (HIRING_PLAN.md H12): who sees which applicant, who hears about which vacancy, and the checks on
 * members named in a request.
 *
 * - **Interviewers** (D13) see only the applicants assigned to them, or on an interview they take part in (waiting
 *   or agreed), and the CV without contacts (`redactForInterviewer`). Owners and recruiters see the whole company.
 * - **A vacancy's audience** is its owner and team, among the members who still decide (owner or recruiter). When
 *   none of them does (nobody set, or they left or became interviewers), it is every owner and recruiter, so a
 *   vacancy is never left unheard. Interviewers are never in it: they get interview reminders and mentions only.
 */
import { and, eq, inArray, sql, type AnyColumn, type SQL } from "drizzle-orm";
import { db } from "../../db/client.js";
import { companyMembers, postings, submissions, type CompanyRole, type SubmissionSnapshot } from "../../db/schema.js";
import { ApiError } from "../../http/errors.js";
import { DECIDING_ROLES, isDeciding, type CompanyAccess } from "./access.js";
import { isMessengerLink, redactContacts } from "./assistant/blind.js";
import { findSubmission, submissionNotFound, type Submission } from "./submissions.js";

/** At most this many colleagues on one vacancy's team, and interviewers on one interview. */
export const TEAM_MAX = 20;
export const INTERVIEWERS_MAX = 10;

/** Invitation states in which an interviewer takes part (cancelled, declined and expired ones grant nothing). */
const LIVE_INVITE = sql.raw(`('proposed', 'accepted')`);

/** Applicants an interviewer may see: assigned to them, or on a waiting or agreed interview they take part in. */
export function interviewerSees(userId: string): SQL {
  return sql`(${submissions.assigneeUserId} = ${userId}::uuid or exists (select 1 from interview_invites iv where iv.submission_id = ${submissions.id} and ${userId}::uuid = any(iv.interviewer_ids) and iv.status in ${LIVE_INVITE}))`;
}

/** The applicants this member may see: everyone for deciders, an interviewer's own otherwise. */
export function visibleTo(access: Pick<CompanyAccess, "role">, userId: string): SQL | undefined {
  return isDeciding(access.role) ? undefined : interviewerSees(userId);
}

/** One applicant the member may see, by id and company id; anything else is 404, like another company's. */
export async function findVisibleSubmission(access: CompanyAccess, userId: string, submissionId: string): Promise<Submission> {
  const submission = await findSubmission(access.company.id, submissionId);
  if (isDeciding(access.role)) return submission;
  const [row] = await db
    .select({ id: submissions.id })
    .from(submissions)
    .where(and(eq(submissions.id, submission.id), eq(submissions.companyId, access.company.id), interviewerSees(userId)))
    .limit(1);
  if (!row) throw submissionNotFound();
  return submission;
}

/** Whether one member may see one applicant (for mentions: a note never points someone at a page they can't open). */
export async function memberSees(companyId: string, userId: string, role: CompanyRole, submissionId: string): Promise<boolean> {
  if (isDeciding(role)) return true;
  const [row] = await db
    .select({ id: submissions.id })
    .from(submissions)
    .where(and(eq(submissions.id, submissionId), eq(submissions.companyId, companyId), interviewerSees(userId)))
    .limit(1);
  return !!row;
}

type Cv = SubmissionSnapshot["cv"];

function redactDeep<T>(value: T): T {
  if (typeof value === "string") return redactContacts(value) as T;
  if (Array.isArray(value)) return value.map((v) => redactDeep(v)) as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value)) {
      // Work links (a portfolio, a repository) stay; a messenger link is a way to reach the person.
      if (key === "url") out[key] = typeof v === "string" && isMessengerLink(v) ? null : v;
      else out[key] = redactDeep(v);
    }
    return out as T;
  }
  return value;
}

/**
 * What an interviewer reads of a CV and message: everything the person sent about their work, without the contact
 * list, emails, phone numbers, Telegram handles or messenger links anywhere in the text.
 */
export function redactForInterviewer(cv: Cv, message: { subject: string | null; body: string } | null) {
  return {
    cv: { ...redactDeep({ ...cv, contacts: [] }), fullName: cv.fullName, contacts: [] },
    message: message ? { subject: message.subject ? redactContacts(message.subject) : null, body: redactContacts(message.body) } : null,
  };
}

/** The current members among `userIds`, with their roles. */
export async function rolesOf(companyId: string, userIds: readonly string[]): Promise<Map<string, CompanyRole>> {
  if (!userIds.length) return new Map();
  const rows = await db
    .select({ userId: companyMembers.userId, role: companyMembers.role })
    .from(companyMembers)
    .where(and(eq(companyMembers.companyId, companyId), inArray(companyMembers.userId, [...new Set(userIds)])));
  return new Map(rows.map((r) => [r.userId, r.role]));
}

export const notAMember = () => new ApiError(400, "not_a_member", "Choose people who are in the company's team");
export const notADecider = () =>
  new ApiError(400, "not_a_decider", "Only owners and recruiters can own a vacancy or be on its team");

/** Refuses ids that are not current members (or, with `deciding`, not owners or recruiters). Returns them unique. */
export async function checkMembers(companyId: string, userIds: readonly string[], options: { deciding?: boolean } = {}) {
  const unique = [...new Set(userIds)];
  const roles = await rolesOf(companyId, unique);
  for (const id of unique) {
    const role = roles.get(id);
    if (!role) throw notAMember();
    if (options.deciding && !isDeciding(role)) throw notADecider();
  }
  return unique;
}

/** Every owner and recruiter of the company. */
export async function deciderIds(companyId: string): Promise<string[]> {
  const rows = await db
    .select({ userId: companyMembers.userId })
    .from(companyMembers)
    .where(and(eq(companyMembers.companyId, companyId), inArray(companyMembers.role, [...DECIDING_ROLES])))
    .orderBy(companyMembers.createdAt);
  return rows.map((r) => r.userId);
}

/**
 * Who hears about one vacancy: its owner and team among the members who decide, or, when that leaves nobody (or
 * there is no vacancy), every owner and recruiter.
 */
export async function postingAudience(companyId: string, postingId: string | null): Promise<string[]> {
  const deciders = await deciderIds(companyId);
  if (!postingId) return deciders;
  const posting = await db.query.postings.findFirst({
    where: and(eq(postings.id, postingId), eq(postings.companyId, companyId)),
    columns: { ownerUserId: true, team: true },
  });
  if (!posting) return deciders;
  const wanted = new Set([posting.ownerUserId, ...posting.team].filter((id): id is string => !!id));
  const chosen = deciders.filter((id) => wanted.has(id));
  return chosen.length ? chosen : deciders;
}

/**
 * The same rule in SQL, for one member and a column holding a posting id: true when the posting's audience includes
 * them (or there is no posting). Used by the morning brief, which counts only the member's own vacancies.
 */
export function inAudience(postingId: AnyColumn | SQL, userId: string): SQL {
  return sql`(${postingId} is null or exists (select 1 from postings pa where pa.id = ${postingId} and (pa.owner_user_id = ${userId}::uuid or ${userId}::uuid = any(pa.team) or not exists (select 1 from company_members ma where ma.company_id = pa.company_id and ma.role in ('owner', 'recruiter') and (ma.user_id = pa.owner_user_id or ma.user_id = any(pa.team))))))`;
}
