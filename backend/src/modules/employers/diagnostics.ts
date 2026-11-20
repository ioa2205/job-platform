/**
 * What to change on a live vacancy (HIRING_PLAN.md H10 step 2). Rules only, no AI.
 *
 * - Computed by the daily `employer-maintenance` job for postings live for at least 3 days and stored in
 *   `postings.diagnostics`; opening the vacancy page only reads them.
 * - Each diagnosis is a code, the editor field to change and its numbers, in the plan's order. The vacancy page shows
 *   the first two.
 * - Numbers that come from candidates' profiles (how many fit, who lists a language) are never shown below 10 people
 *   and are rounded (`coarse`, shares rounded down to tens of percent), as principle 7 says.
 */
import { and, eq, inArray, lte, sql } from "drizzle-orm";
import { config } from "../../config.js";
import { db } from "../../db/client.js";
import { companies, postings, submissions, type PostingContent, type PostingDiagnostic } from "../../db/schema.js";
import { toMonthlyUzs } from "../../lib/salary.js";
import { logger } from "../../logger.js";
import { postingCounts, suggestedRaw, type PostingCounts } from "./activity.js";
import { MUST_HAVES_ADVISED } from "./assistant/check.js";
import { payHint, type PayHint } from "./assistant/pay-hint.js";
import { postingReach, REACH_FLOOR, type ReachPool } from "./posting-reach.js";
import { coarse } from "./reach.js";

const DAY = 86_400_000;
/** A vacancy is diagnosed once it has been live this long. */
export const DIAGNOSE_AFTER_DAYS = 3;
/** The vacancy page shows this many, in order. */
export const DIAGNOSTICS_SHOWN = 2;

export const THRESHOLDS = {
  fewFit: 10,
  openRate: 0.1,
  openRateMinSuggested: 30,
  applyRate: 0.05,
  applyRateMinOpened: 30,
  languageShare: 0.3,
  languageMinPool: 30,
  slowAnswerDays: 5,
} as const;

/** Everything the rules read about one posting. */
export type DiagnoseInput = {
  content: PostingContent;
  /** The reach pool; null when unknown (a small platform or the time budget ran out): those rules are skipped. */
  pool: ReachPool | null;
  market: PayHint | null;
  /** People whose feed suggests the vacancy now (raw, never shown). */
  suggested: number;
  opened: number;
  /** Applications on the platform, withdrawn ones left out. */
  applied: number;
  medianAnswerDays: number | null;
};

/** A share as whole tens of percent, rounded down (0, 10, 20 …). */
const tens = (share: number) => Math.floor(share * 10) * 10;

/** Every diagnosis that applies, in the plan's order. Pure. */
export function diagnose(input: DiagnoseInput): PostingDiagnostic[] {
  const out: PostingDiagnostic[] = [];
  const c = input.content;
  const t = THRESHOLDS;
  if (input.pool && input.pool.fits < t.fewFit) out.push({ code: "few_fit", field: "mustHaves", params: {} });
  const amount = c.salaryMax ?? c.salaryMin ?? null;
  if (amount != null && input.market) {
    const monthly = toMonthlyUzs(amount, c.salaryCurrency ?? null, c.salaryPeriod ?? "month", config.USD_UZS_RATE);
    if (monthly !== null && monthly < input.market.p25) {
      out.push({ code: "pay_below_market", field: "salary", params: { median: input.market.median, sample: input.market.sample } });
    }
  }
  if (c.salaryMin == null && c.salaryMax == null) out.push({ code: "pay_missing", field: "salary", params: {} });
  if (input.suggested >= t.openRateMinSuggested && input.opened / input.suggested < t.openRate) {
    out.push({
      code: "low_open_rate",
      field: "title",
      params: { suggested: coarse(input.suggested, REACH_FLOOR) ?? 0, share: tens(input.opened / input.suggested) },
    });
  }
  if (input.opened >= t.applyRateMinOpened && input.applied / input.opened < t.applyRate) {
    out.push({ code: "low_apply_rate", field: "description", params: { opened: input.opened, applied: input.applied } });
  }
  if (input.pool && input.pool.languagePool >= t.languageMinPool) {
    for (const [language, listed] of Object.entries(input.pool.languageListed)) {
      const share = listed / input.pool.languagePool;
      if (share < t.languageShare) {
        out.push({ code: "language_gate", field: "languagesRequired", params: { language, share: tens(share) } });
        break;
      }
    }
  }
  const must = c.mustHaves?.length ?? 0;
  if (must > MUST_HAVES_ADVISED)
    out.push({ code: "too_many_must_haves", field: "mustHaves", params: { count: must, advised: MUST_HAVES_ADVISED } });
  if (input.medianAnswerDays !== null && input.medianAnswerDays > t.slowAnswerDays) {
    out.push({ code: "slow_answers", field: null, params: { days: input.medianAnswerDays } });
  }
  return out;
}

async function platformApplied(postingIds: string[]): Promise<Map<string, number>> {
  if (!postingIds.length) return new Map();
  const rows = await db
    .select({ postingId: sql<string>`${submissions.postingId}`, n: sql<number>`count(*)::int` })
    .from(submissions)
    .where(and(inArray(submissions.postingId, postingIds), eq(submissions.source, "platform"), sql`${submissions.stage} <> 'withdrawn'`))
    .groupBy(submissions.postingId);
  return new Map(rows.map((r) => [r.postingId, r.n]));
}

/**
 * The daily step: every posting live for at least 3 days gets its diagnoses again. A failure for one posting is logged
 * (ids only) and the others continue. Returns how many postings were diagnosed.
 */
export async function refreshDiagnostics(now = new Date()): Promise<number> {
  const rows = await db
    .select({ posting: postings, company: companies })
    .from(postings)
    .innerJoin(companies, eq(companies.id, postings.companyId))
    .where(
      and(
        eq(postings.status, "published"),
        lte(postings.publishedAt, new Date(now.getTime() - DIAGNOSE_AFTER_DAYS * DAY)),
        sql`${companies.suspendedAt} is null`,
      ),
    )
    .limit(2000);
  let done = 0;
  const byCompany = new Map<string, typeof rows>();
  for (const r of rows) byCompany.set(r.company.id, [...(byCompany.get(r.company.id) ?? []), r]);
  for (const [companyId, list] of byCompany) {
    const ps = list.map((r) => r.posting);
    const [counts, suggested, applied] = await Promise.all([
      postingCounts(companyId, ps, now),
      suggestedRaw(
        companyId,
        ps.flatMap((p) => (p.vacancyId ? [p.vacancyId] : [])),
      ),
      platformApplied(ps.map((p) => p.id)),
    ]);
    for (const { posting, company } of list) {
      try {
        const c: PostingCounts = counts.get(posting.id)!;
        const [reach, market] = await Promise.all([
          postingReach(posting, company, { now }),
          payHint({ title: posting.content.title ?? "", city: posting.content.city, companyId }, now),
        ]);
        const items = diagnose({
          content: posting.content,
          pool: reach.pool,
          market,
          suggested: (posting.vacancyId && suggested.get(posting.vacancyId)) || 0,
          opened: c.openedBy,
          applied: applied.get(posting.id) ?? 0,
          medianAnswerDays: c.medianAnswerDays,
        });
        await db
          .update(postings)
          .set({ diagnostics: { computedAt: now.toISOString(), items } })
          .where(and(eq(postings.id, posting.id), eq(postings.companyId, companyId)));
        done++;
      } catch (err) {
        logger.warn({ err: err instanceof Error ? err.message : String(err), postingId: posting.id }, "Could not diagnose a posting");
      }
    }
  }
  return done;
}

/** What the vacancy page shows: the first two diagnoses of a live posting, or nothing. */
export function shownDiagnostics(posting: { status: string; diagnostics: { computedAt: string; items: PostingDiagnostic[] } | null }) {
  if (posting.status !== "published" || !posting.diagnostics) return null;
  return { computedAt: posting.diagnostics.computedAt, items: posting.diagnostics.items.slice(0, DIAGNOSTICS_SHOWN) };
}
