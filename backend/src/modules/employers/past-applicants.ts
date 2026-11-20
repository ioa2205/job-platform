/**
 * Inviting past applicants to a new vacancy (HIRING_PLAN.md H10 step 4, decision D7). These people already sent this
 * company their CV; the company may ask them to look at a new vacancy. The candidate then applies the normal way.
 *
 * Who appears (all checked in one query, again at invite time):
 * - applied to this company on the platform before, with the snapshot still there and not withdrawn;
 * - never hired by this company;
 * - an active account that has not paused the assistant;
 * - allows invitations (the global setting, on by default) and has not opted out of this company;
 * - has not applied to, prepared an application for, or been invited to this vacancy;
 * - was not invited by this company in the last 14 days;
 * - an earlier vacancy title similar to this one (pg_trgm similarity at least 0.3).
 *
 * The top 20 by title similarity, one row per person (their most similar earlier application). Each row shows the
 * earlier vacancy, how far they got and the summary of their earlier review, when there is one. No AI call: the old
 * checklist belonged to another vacancy, and a person who applies gets a normal review.
 *
 * The response never carries the candidate's account id: rows are addressed by the earlier submission's id.
 */
import { sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db/client.js";
import { vacancyInvitations, type SubmissionStage } from "../../db/schema.js";
import { ApiError } from "../../http/errors.js";
import { recordEvent } from "../events/service.js";
import { notify } from "../notifications/service.js";
import type { Company } from "./access.js";
import type { Posting } from "./publish.js";

export const PAST_APPLICANTS_MAX = 20;
export const INVITE_BATCH_MAX = 20;
/** One invitation per person per company in this many days. */
export const INVITE_COOLDOWN_DAYS = 14;
export const TITLE_SIMILARITY_MIN = 0.3;
/** Invitation records are kept this long, then purged (numbers about the company's outreach only). */
export const INVITATIONS_KEEP_DAYS = 400;
/** Invite calls per company per hour. */
export const INVITE_CALLS_PER_HOUR = 10;

export const PastApplicant = z.object({
  submissionId: z.uuid(),
  fullName: z.string().nullable(),
  headline: z.string().nullable(),
  earlierTitle: z.string(),
  stage: z.enum(["new", "viewed", "shortlisted", "contacted", "interview", "offer", "rejected", "closed"]),
  appliedAt: z.string(),
  // The summary of their earlier review, in the company's working language; null without one.
  summary: z.string().nullable(),
});
export type PastApplicant = z.infer<typeof PastApplicant>;

type Row = {
  submission_id: string;
  user_id: string;
  full_name: string | null;
  headline: string | null;
  earlier_title: string;
  stage: SubmissionStage;
  applied_at: string;
  summary: string | null;
  similarity: number;
};

/** The eligible past applicants of the company for this posting, best title match first; `only` limits the ids. */
async function eligible(company: Company, posting: Posting, only?: string[]): Promise<Row[]> {
  const title = posting.content.title?.trim() ?? "";
  if (!title || !posting.vacancyId) return [];
  const ids = only
    ? sql`and s.id in (${sql.join(
        only.map((id) => sql`${id}::uuid`),
        sql`, `,
      )})`
    : sql``;
  const rows = await db.execute<Row>(sql`
    select distinct on (s.candidate_user_id)
      s.id as submission_id, s.candidate_user_id as user_id,
      s.snapshot->>'fullName' as full_name, s.snapshot->>'headline' as headline,
      v.title as earlier_title, s.stage, s.delivered_at::text as applied_at,
      case when r.status = 'ready' then r.summary end as summary,
      similarity(lower(v.title), lower(${title})) as similarity
    from submissions s
    join vacancies v on v.id = s.vacancy_id
    join users u on u.id = s.candidate_user_id
    left join preferences pr on pr.user_id = u.id
    left join applicant_reviews r on r.submission_id = s.id
    where s.company_id = ${company.id}
      and s.source = 'platform'
      and s.snapshot is not null
      and s.purged_at is null
      and s.stage not in ('withdrawn', 'hired')
      and s.vacancy_id <> ${posting.vacancyId}
      and (s.posting_id is null or s.posting_id <> ${posting.id})
      ${ids}
      and u.status = 'active' and u.paused = false
      and coalesce(pr.employer_invitations, true)
      and similarity(lower(v.title), lower(${title})) >= ${TITLE_SIMILARITY_MIN}
      and not exists (select 1 from invitation_opt_outs o where o.user_id = u.id and o.company_id = ${company.id})
      and not exists (
        select 1 from submissions h where h.company_id = ${company.id} and h.candidate_user_id = u.id and h.stage = 'hired')
      and not exists (
        select 1 from submissions a where a.candidate_user_id = u.id
        and (a.vacancy_id = ${posting.vacancyId} or a.posting_id = ${posting.id}))
      and not exists (select 1 from applications ap where ap.user_id = u.id and ap.vacancy_id = ${posting.vacancyId})
      and not exists (select 1 from vacancy_invitations i where i.posting_id = ${posting.id} and i.user_id = u.id)
      and not exists (
        select 1 from vacancy_invitations i where i.company_id = ${company.id} and i.user_id = u.id
        and i.created_at > now() - make_interval(days => ${INVITE_COOLDOWN_DAYS}))
    order by s.candidate_user_id, similarity desc, s.delivered_at desc`);
  return [...rows].sort((a, b) => b.similarity - a.similarity || b.applied_at.localeCompare(a.applied_at));
}

/** "Past applicants who may fit": only for a live vacancy; empty otherwise. */
export async function pastApplicants(company: Company, posting: Posting): Promise<PastApplicant[]> {
  if (posting.status !== "published") return [];
  const rows = (await eligible(company, posting)).slice(0, PAST_APPLICANTS_MAX);
  return rows.map((r) => ({
    submissionId: r.submission_id,
    fullName: r.full_name,
    headline: r.headline,
    earlierTitle: r.earlier_title,
    stage: r.stage as PastApplicant["stage"],
    appliedAt: new Date(r.applied_at).toISOString(),
    summary: r.summary,
  }));
}

export type InviteSkip = { submissionId: string; reason: "not_eligible" };

/**
 * Sends `employer_invitation` to each eligible person among the ids. Every id is checked again by the same query (so
 * another company's ids, or someone no longer eligible, are skipped as `not_eligible`), and each invitation is claimed
 * by the unique (posting, person) row under a per-person lock, so a repeated or concurrent call cannot invite twice.
 */
export async function invitePastApplicants(
  company: Company,
  posting: Posting,
  submissionIds: string[],
  invitedBy: string,
): Promise<{ invited: number; skipped: InviteSkip[] }> {
  if (posting.status !== "published" || !posting.vacancyId) {
    throw new ApiError(409, "invalid_transition", "Only a live vacancy can be shared with past applicants");
  }
  const ids = [...new Set(submissionIds)];
  const rows = await eligible(company, posting, ids);
  const bySubmission = new Map(rows.map((r) => [r.submission_id, r]));
  const skipped: InviteSkip[] = ids.filter((id) => !bySubmission.has(id)).map((submissionId) => ({ submissionId, reason: "not_eligible" }));
  let invited = 0;
  const seen = new Set<string>();
  for (const id of ids) {
    const row = bySubmission.get(id);
    if (!row) continue;
    // Two earlier applications of one person: one invitation.
    if (seen.has(row.user_id)) {
      skipped.push({ submissionId: id, reason: "not_eligible" });
      continue;
    }
    seen.add(row.user_id);
    const invitation = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`invite:${company.id}:${row.user_id}`}))`);
      const [recent] = await tx.execute<{ n: number }>(sql`
        select count(*)::int as n from vacancy_invitations
        where company_id = ${company.id} and user_id = ${row.user_id}
        and (posting_id = ${posting.id} or created_at > now() - make_interval(days => ${INVITE_COOLDOWN_DAYS}))`);
      if ((recent?.n ?? 0) > 0) return null;
      const [created] = await tx
        .insert(vacancyInvitations)
        .values({ companyId: company.id, postingId: posting.id, userId: row.user_id, fromSubmissionId: id, invitedBy })
        .onConflictDoNothing()
        .returning({ id: vacancyInvitations.id });
      return created ?? null;
    });
    if (!invitation) {
      skipped.push({ submissionId: id, reason: "not_eligible" });
      continue;
    }
    await notify(row.user_id, {
      kind: "employer_invitation",
      invitationId: invitation.id,
      companyId: company.id,
      vacancyId: posting.vacancyId,
      title: posting.content.title ?? "",
      company: company.name,
    });
    invited++;
  }
  await recordEvent({
    userId: invitedBy,
    actor: "employer",
    type: "posting.past_applicants_invited",
    entityType: "posting",
    entityId: posting.id,
    data: { companyId: company.id, invited, skipped: skipped.length },
  });
  return { invited, skipped };
}

/** Daily: invitation records older than 400 days. */
export async function purgeInvitations(now = new Date()): Promise<number> {
  const removed = await db
    .delete(vacancyInvitations)
    .where(
      sql`${vacancyInvitations.createdAt} < ${new Date(now.getTime() - INVITATIONS_KEEP_DAYS * 86_400_000).toISOString()}::timestamptz`,
    )
    .returning({ id: vacancyInvitations.id });
  return removed.length;
}
