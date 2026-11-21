/**
 * Daily care of postings (EMPLOYER_ADMIN_PLAN.md M3 step 7), applicants (M5 step 11) and interview invitations (M6),
 * run by the `employer-maintenance` job.
 * Idempotent and based only on stored times, so a run after the service slept catches up and a second run changes
 * nothing.
 */
import { and, eq, gt, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { db } from "../../db/client.js";
import { companyMembers, postings, submissions, vacancies } from "../../db/schema.js";
import { notify } from "../notifications/service.js";
import { expireInvites } from "./invites.js";
import { expireOffers } from "./offers.js";
import { markJobsChannelClosed } from "./jobs-channel.js";
import { purgeActivity } from "./activity.js";
import { purgeReports } from "./reports.js";
import { refreshDiagnostics } from "./diagnostics.js";
import { assignMissingSlugs } from "./slug.js";
import { purgeInvitations } from "./past-applicants.js";
import { closeWaitingApplicants } from "./closing.js";
import { purgeSnapshots, remindWaiting, WAITING_STAGES } from "./submissions.js";

export const EXPIRY_NOTICE_DAYS = 3;

export async function runEmployerMaintenance(now = new Date()): Promise<{ closed: number; warned: number }> {
  // Live postings whose time ran out (or whose vacancy the daily expiry already ended) close with reason "expired".
  const closedRows = await db.transaction(async (tx) => {
    const rows = await tx
      .update(postings)
      .set({ status: "closed", closedReason: "expired", closedAt: now, updatedAt: now })
      .where(
        and(
          eq(postings.status, "published"),
          or(
            lte(postings.expiresAt, now),
            // A vacancy an admin removed (M4) keeps its posting published, so the admin can restore it.
            sql`exists (select 1 from vacancies v where v.id = ${postings.vacancyId} and v.status = 'expired')`,
          ),
        ),
      )
      .returning({ id: postings.id, vacancyId: postings.vacancyId });
    const ids = rows.map((r) => r.vacancyId).filter((id): id is string => !!id);
    if (ids.length) {
      await tx
        .update(vacancies)
        .set({ status: "expired" })
        .where(and(inArray(vacancies.id, ids), eq(vacancies.status, "active")));
    }
    return rows;
  });
  await markJobsChannelClosed(closedRows.map((r) => r.id));
  const closed = closedRows.length;

  // One warning per posting, claimed before sending so two runs cannot both send it.
  const soon = new Date(now.getTime() + EXPIRY_NOTICE_DAYS * 86_400_000);
  const due = await db
    .update(postings)
    .set({ expiryNotifiedAt: now })
    .where(
      and(eq(postings.status, "published"), isNull(postings.expiryNotifiedAt), gt(postings.expiresAt, now), lte(postings.expiresAt, soon)),
    )
    .returning();
  for (const posting of due) {
    // H4: the warning says how many are still waiting and what happens to them if the vacancy closes.
    const [waiting] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(submissions)
      .where(and(eq(submissions.postingId, posting.id), inArray(submissions.stage, [...WAITING_STAGES])));
    const members = await db
      .select({ userId: companyMembers.userId })
      .from(companyMembers)
      .where(eq(companyMembers.companyId, posting.companyId));
    for (const { userId } of members) {
      await notify(userId, {
        kind: "employer_posting_expiring",
        companyId: posting.companyId,
        postingId: posting.id,
        title: posting.content.title ?? "",
        expiresAt: posting.expiresAt!.toISOString(),
        waiting: waiting?.n ?? 0,
      });
    }
  }
  return { closed, warned: due.length };
}

/**
 * M5: companies with applicants waiting more than three days hear about them, and old snapshots are removed. H1: old
 * vacancy views and link counts are removed too. H4: applicants still waiting 14 days after their vacancy closed move
 * to `closed` (before the reminder, so nobody is reminded about them).
 */
export async function runApplicantMaintenance(now = new Date()): Promise<{
  closedWaiting: number;
  reminded: number;
  purged: number;
  invitesExpired: number;
  offersExpired: number;
  activityPurged: { views: number; linkOpens: number };
  reportsPurged: number;
  invitationsPurged: number;
  diagnosed: number;
  slugsAssigned: number;
}> {
  const closedWaiting = await closeWaitingApplicants(now);
  return {
    closedWaiting,
    reminded: await remindWaiting(now),
    purged: await purgeSnapshots(now),
    invitesExpired: await expireInvites(now),
    offersExpired: await expireOffers(now),
    activityPurged: await purgeActivity(now),
    // H8: weekly reports are numbers only and kept 400 days.
    reportsPurged: await purgeReports(now),
    // H10: invitation records are kept 400 days; live vacancies get their diagnoses again.
    invitationsPurged: await purgeInvitations(now),
    diagnosed: await refreshDiagnostics(now),
    // H11: verified companies from before public pages get their address.
    slugsAssigned: await assignMissingSlugs(),
  };
}
