/**
 * The company card candidates see beside an employer's vacancy (EMPLOYER_ADMIN_PLAN.md M7 step 1), also used by the
 * anonymous public vacancy page. Only the company's public profile: never members, legal name, STIR or phone.
 */
import { and, eq, gte, isNotNull, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db/client.js";
import { type companies, submissions } from "../../db/schema.js";

export const CompanyCard = z.object({
  name: z.string(),
  kind: z.enum(["company", "agency", "individual"]),
  about: z.string().nullable(),
  size: z.string().nullable(),
  city: z.string().nullable(),
  website: z.string().nullable(),
  telegram: z.string().nullable(),
  // Checked by a person (an admin approved the verification request). No scam flags is not verification.
  verified: z.boolean(),
  // When the company joined the platform.
  since: z.string(),
  // Median whole days from delivery to the candidate's first answer (D19); null until there is enough to say it honestly.
  replyDays: z.number().int().nonnegative().nullable(),
  // HIRING_PLAN.md H11, D12: "answers about N in 10 applicants" (0–10); null below 10 countable applicants.
  answerRate: z.number().int().min(0).max(10).nullable(),
  // H11: the logo (verified companies only) and the public page's address, when there is one.
  logoUrl: z.string().nullable(),
  slug: z.string().nullable(),
});
export type CompanyCard = z.infer<typeof CompanyCard>;

type CompanyRow = typeof companies.$inferSelect;

/** Submissions delivered in this window count toward the reply time. */
export const REPLY_WINDOW_DAYS = 90;
/** Fewer answered applications than this say nothing reliable about a company. */
export const REPLY_MIN_SAMPLE = 5;
const CACHE_MS = 3_600_000;

const replyCache = new Map<string, { at: number; value: number | null }>();
const answerCache = new Map<string, { at: number; value: number | null }>();

/** Tests change submissions directly; they clear the hour-long caches with this. */
export function clearReplyDaysCache(): void {
  replyCache.clear();
  answerCache.clear();
}

/** H11: applicants delivered in this window count toward the answer rate… */
export const ANSWER_WINDOW_DAYS = 90;
/** …once they had this long to be answered, or their vacancy closed. */
export const ANSWER_GRACE_DAYS = 14;
/** Fewer countable applicants than this say nothing reliable (D12). */
export const ANSWER_MIN_SAMPLE = 10;

/**
 * The share of the company's platform applicants who heard back (D19: contacted, invited, offered, hired or not
 * selected), in tenths: "answers about N in 10". Counted over applicants delivered in the last 90 days who were
 * delivered at least 14 days ago or whose vacancy has closed, leaving out withdrawals; null below 10 of them. Cached
 * per company for an hour.
 */
export async function answerRate(companyId: string, now = Date.now()): Promise<number | null> {
  const hit = answerCache.get(companyId);
  if (hit && now - hit.at < CACHE_MS) return hit.value;
  const since = new Date(now - ANSWER_WINDOW_DAYS * 86_400_000);
  const due = new Date(now - ANSWER_GRACE_DAYS * 86_400_000);
  const [row] = await db
    .select({
      counted: sql<number>`count(*)::int`,
      answered: sql<number>`count(*) filter (where ${submissions.answeredAt} is not null)::int`,
    })
    .from(submissions)
    .where(
      and(
        eq(submissions.companyId, companyId),
        eq(submissions.source, "platform"),
        ne(submissions.stage, "withdrawn"),
        gte(submissions.deliveredAt, since),
        sql`(${submissions.deliveredAt} <= ${due.toISOString()}::timestamptz or exists (
          select 1 from postings p where p.id = ${submissions.postingId} and p.closed_at is not null
        ))`,
      ),
    );
  const value = row && row.counted >= ANSWER_MIN_SAMPLE ? Math.round((row.answered / row.counted) * 10) : null;
  answerCache.set(companyId, { at: now, value });
  return value;
}

/** The logo's public address: only a verified company with a page shows one (D14: no trust signals for others). */
export function logoUrl(company: Pick<CompanyRow, "verification" | "slug" | "logo">): string | null {
  return company.verification === "verified" && company.slug && company.logo
    ? `/api/v1/public/companies/${company.slug}/logo?v=${company.logo.version}`
    : null;
}

/**
 * Median whole days from `deliveredAt` to `answeredAt` (HIRING_PLAN.md D19: the candidate heard back) over the
 * company's submissions delivered in the last 90 days, only when at least 5 of them were answered. Cached per company for one hour in memory.
 */
export async function replyDays(companyId: string, now = Date.now()): Promise<number | null> {
  const hit = replyCache.get(companyId);
  if (hit && now - hit.at < CACHE_MS) return hit.value;
  const since = new Date(now - REPLY_WINDOW_DAYS * 86_400_000);
  const [row] = await db
    .select({
      answered: sql<number>`count(*)::int`,
      median: sql<
        number | null
      >`percentile_disc(0.5) within group (order by floor(extract(epoch from (${submissions.answeredAt} - ${submissions.deliveredAt})) / 86400))`,
    })
    .from(submissions)
    // Platform applicants only (H6): the public reply time is about people who applied here.
    .where(
      and(
        eq(submissions.companyId, companyId),
        gte(submissions.deliveredAt, since),
        isNotNull(submissions.answeredAt),
        eq(submissions.source, "platform"),
      ),
    );
  const value = row && row.answered >= REPLY_MIN_SAMPLE && row.median !== null ? Math.max(0, Number(row.median)) : null;
  replyCache.set(companyId, { at: now, value });
  return value;
}

export async function companyCard(company: CompanyRow): Promise<CompanyCard> {
  return {
    name: company.name,
    kind: company.kind,
    about: company.about,
    size: company.size,
    city: company.city,
    website: company.website,
    telegram: company.telegram,
    verified: company.verification === "verified",
    since: company.createdAt.toISOString(),
    replyDays: await replyDays(company.id),
    answerRate: await answerRate(company.id),
    logoUrl: logoUrl(company),
    slug: company.verification === "verified" ? company.slug : null,
  };
}
