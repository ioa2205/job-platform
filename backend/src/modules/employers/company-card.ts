/**
 * The company card candidates see beside an employer's vacancy (EMPLOYER_ADMIN_PLAN.md M7 step 1), also used by the
 * anonymous public vacancy page. Only the company's public profile: never members, legal name, STIR or phone.
 */
import { and, eq, gte, isNotNull, sql } from "drizzle-orm";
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
});
export type CompanyCard = z.infer<typeof CompanyCard>;

type CompanyRow = typeof companies.$inferSelect;

/** Submissions delivered in this window count toward the reply time. */
export const REPLY_WINDOW_DAYS = 90;
/** Fewer answered applications than this say nothing reliable about a company. */
export const REPLY_MIN_SAMPLE = 5;
const CACHE_MS = 3_600_000;

const replyCache = new Map<string, { at: number; value: number | null }>();

/** Tests change submissions directly; they clear the hour-long cache with this. */
export function clearReplyDaysCache(): void {
  replyCache.clear();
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
  };
}
