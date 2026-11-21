/**
 * Telling employers about applicants (EMPLOYER_ADMIN_PLAN.md M5 step 11). New applicants are announced one by one up
 * to `NEW_APPLICANT_DAILY_CAP` per company per local day; the next one sends a single "applicants waiting" summary and
 * the rest of the day stays quiet. The stored notifications never carry the candidate's name; since H5 the Telegram
 * card does (decision D3), and only `instant` members get cards (`applicant-cards.ts`).
 */
import { and, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { db } from "../../db/client.js";
import { companyMembers, submissions, type CompanyRole, type MemberNotify } from "../../db/schema.js";
import { startOfLocalDay } from "../assistant/service.js";
import { notify } from "../notifications/service.js";
import { DECIDING_ROLES } from "./access.js";
import { postingAudience } from "./team.js";

export const NEW_APPLICANT_DAILY_CAP = 10;
/** An applicant is "waiting" after this many days at `new` or `viewed`. */
export const WAITING_AFTER_DAYS = 3;

/**
 * The company's owners and recruiters (H12: interviewers hear only about their interviews and mentions), or only
 * those whose Telegram setting is one of `notify`.
 */
export async function memberIds(
  companyId: string,
  notify?: MemberNotify[],
  roles: readonly CompanyRole[] = DECIDING_ROLES,
): Promise<string[]> {
  const rows = await db
    .select({ userId: companyMembers.userId })
    .from(companyMembers)
    .where(
      and(
        eq(companyMembers.companyId, companyId),
        inArray(companyMembers.role, [...roles]),
        notify ? inArray(companyMembers.notify, notify) : undefined,
      ),
    );
  return rows.map((r) => r.userId);
}

/** Applicants at `new` or `viewed` (optionally only those older than `olderThanDays`), and the oldest one's age in days. */
export async function waitingApplicants(
  companyId: string,
  now = new Date(),
  olderThanDays = 0,
): Promise<{ waiting: number; oldestDays: number }> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int`, oldest: sql<Date | null>`min(${submissions.deliveredAt})` })
    .from(submissions)
    .where(
      and(
        eq(submissions.companyId, companyId),
        inArray(submissions.stage, ["new", "viewed"]),
        lte(submissions.deliveredAt, new Date(now.getTime() - olderThanDays * 86_400_000)),
      ),
    );
  const oldest = row?.oldest ? new Date(row.oldest) : null;
  return { waiting: row?.n ?? 0, oldestDays: oldest ? Math.max(0, Math.floor((now.getTime() - oldest.getTime()) / 86_400_000)) : 0 };
}

export async function notifyNewApplicant(
  ref: { companyId: string; postingId: string | null; submissionId: string; title: string },
  now = new Date(),
): Promise<"announced" | "summary" | "quiet"> {
  const [today] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(submissions)
    .where(and(eq(submissions.companyId, ref.companyId), gte(submissions.deliveredAt, startOfLocalDay(now))));
  const n = today?.n ?? 0;
  if (n > NEW_APPLICANT_DAILY_CAP + 1) return "quiet";
  // H12: the vacancy's owner and team (every owner and recruiter when that leaves nobody).
  const members = await postingAudience(ref.companyId, ref.postingId);
  if (n <= NEW_APPLICANT_DAILY_CAP) {
    for (const userId of members) await notify(userId, { kind: "employer_new_applicant", ...ref });
    return "announced";
  }
  const { waiting, oldestDays } = await waitingApplicants(ref.companyId, now);
  for (const userId of members)
    await notify(userId, { kind: "employer_applicants_waiting", companyId: ref.companyId, waiting, oldestDays });
  return "summary";
}
