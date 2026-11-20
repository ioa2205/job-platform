/**
 * Publishing a posting (EMPLOYER_ADMIN_PLAN.md M3 step 4) and the other changes of its state.
 *
 * A published posting has an `active` vacancy with `companyId` set, so the existing pipeline (matching, feed,
 * alerts, Autopilot) treats it like any other vacancy. Every other state keeps the vacancy `expired`, and
 * `employerVacancyLive` hides it from candidates. State changes lock the company row, so two members cannot pass
 * the live-posting limit at the same time.
 */
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { config } from "../../config.js";
import { db } from "../../db/client.js";
import {
  companies,
  postings,
  vacancies,
  type ApplyMethod,
  type PostingClosedReason,
  type PostingContent,
  type PostingStatus,
} from "../../db/schema.js";
import { ApiError } from "../../http/errors.js";
import { enqueue } from "../../jobs/queue.js";
import { logger } from "../../logger.js";
import { notifyAdminsOfReview } from "../admin/review-alerts.js";
import { recordEvent } from "../events/service.js";
import { vacancyValues } from "../vacancies/pipeline.js";
import type { Company } from "./access.js";
import { markJobsChannelClosed, postToJobsChannel } from "./jobs-channel.js";
import { limitsFor } from "./limits.js";
import { translateSoon } from "./translation.js";
import { openSuggested } from "./posting-assist.js";
import { deadlineDate, publishProblems, riskOf, toVacancy, type PublishProblem } from "./posting-content.js";

export type Posting = typeof postings.$inferSelect;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export const POSTING_TTL_DAYS = 30;
export const EXTEND_GRACE_DAYS = 14;
/** Postings that count against the company's limit: live, or waiting to go live. */
export const ACTIVE_STATUSES: PostingStatus[] = ["published", "pending_review"];

export type Actor = { userId: string; kind: "employer" | "admin" };

const invalidTransition = (message: string) => new ApiError(409, "invalid_transition", message);
export const postingNotFound = () => new ApiError(404, "not_found", "Posting not found");
export const postingChanged = () =>
  new ApiError(409, "posting_changed", "The employer changed this posting after you opened it. Reload and check it again.");

export async function lockCompany(tx: Tx, companyId: string): Promise<Company> {
  const [company] = await tx.select().from(companies).where(eq(companies.id, companyId)).for("update");
  if (!company) throw new ApiError(404, "not_found", "Company not found");
  return company;
}

async function lockPosting(tx: Tx, companyId: string, postingId: string): Promise<Posting> {
  const [row] = await tx
    .select()
    .from(postings)
    .where(and(eq(postings.id, postingId), eq(postings.companyId, companyId)))
    .for("update");
  if (!row) throw postingNotFound();
  return row;
}

export async function checkLimit(tx: Tx, company: Company, postingId: string | null): Promise<void> {
  const [row] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(postings)
    .where(
      and(
        eq(postings.companyId, company.id),
        inArray(postings.status, ACTIVE_STATUSES),
        postingId ? ne(postings.id, postingId) : undefined,
      ),
    );
  const limit = limitsFor(company).livePostings;
  if ((row?.n ?? 0) >= limit) {
    throw new ApiError(409, "posting_limit", `This company can have at most ${limit} live vacancies`, { limit });
  }
}

/**
 * An admin's takedown (EMPLOYER_ADMIN_PLAN.md M4) holds until an admin restores the vacancy: nothing the employer does
 * may make a removed vacancy active again. Pausing and closing stay possible; they leave it removed.
 */
async function refuseRemoved(tx: Tx, vacancyId: string | null) {
  if (!vacancyId) return;
  const [row] = await tx.select({ status: vacancies.status }).from(vacancies).where(eq(vacancies.id, vacancyId));
  if (row?.status === "removed") {
    throw new ApiError(409, "vacancy_removed", "A moderator removed this vacancy. It cannot be published again.");
  }
}

/** `postings.reviewReason` of a published posting whose vacancy an admin removed; cleared when it is restored. */
export const TAKEN_DOWN = "taken_down";

function refuseSuspended(company: Company) {
  if (company.suspendedAt) throw new ApiError(403, "company_suspended", "This company is suspended. Changes are not possible.");
}

/** The posting's vacancy leaves the feed; it stays in the database for history and links. */
async function expireVacancy(tx: Tx, vacancyId: string | null) {
  if (!vacancyId) return;
  await tx
    .update(vacancies)
    .set({ status: "expired" })
    .where(and(eq(vacancies.id, vacancyId), eq(vacancies.status, "active")));
}

export function expiryFor(content: PostingContent, now: Date): Date {
  const window = new Date(now.getTime() + POSTING_TTL_DAYS * 86_400_000);
  const deadline = deadlineDate(content.deadline);
  return deadline && deadline < window ? deadline : window;
}

/**
 * A claimed vacancy (M8) keeps the ways to apply its original posts gave that the form cannot hold (email, a link, a
 * form, HeadHunter); phones and Telegram usernames are the employer's to edit as extra contacts.
 */
function keptFromClaim(original: ApplyMethod[]): ApplyMethod[] {
  return original.filter((m) => m.type !== "platform" && m.type !== "phone" && m.type !== "telegram");
}

/** Writes the vacancy for a posting that goes live: a new row, or the linked one updated in place (same id). */
async function writeVacancy(tx: Tx, posting: Posting, content: PostingContent, company: Company, now: Date): Promise<string> {
  const { vacancy, rawText } = toVacancy(content, posting.id, company.name);
  if (posting.claimedFrom) vacancy.applyMethods = [...vacancy.applyMethods, ...keptFromClaim(posting.claimedFrom.vacancy.applyMethods)];
  const expiresAt = expiryFor(content, now);
  const values = {
    ...vacancyValues(vacancy, { postedAt: now, rawText, extractedBy: "employer", market: company.market }, now),
    description: content.description!.trim(),
    companyId: company.id,
    expiresAt,
    status: "active" as const,
  };
  if (posting.vacancyId) {
    const { firstSeenAt: _keepFirstSeen, ...update } = values;
    const [updated] = await tx.update(vacancies).set(update).where(eq(vacancies.id, posting.vacancyId)).returning({ id: vacancies.id });
    if (updated) return updated.id;
  }
  const [inserted] = await tx.insert(vacancies).values(values).returning({ id: vacancies.id });
  return inserted!.id;
}

export type PublishResult = { posting: Posting; outcome: "published" | "pending_review" };

/**
 * What stops a posting from going live: the content's missing parts, plus `suggested` while lines the assistant
 * proposed are neither kept nor removed (HIRING_PLAN.md H2 step 3). An admin's approval skips the second part only
 * because such a posting can never reach the review queue.
 */
export function postingProblems(
  posting: Pick<Posting, "assist">,
  content: PostingContent,
  now = new Date(),
): (PublishProblem | "suggested")[] {
  const problems: (PublishProblem | "suggested")[] = publishProblems(content, now);
  if (openSuggested({ content, assist: posting.assist }).length) problems.push("suggested");
  return problems;
}

/**
 * Publishes a posting, or sends it to an admin. Refuses a suspended company (403) and a company at its limit (409).
 * Risk flags send any posting to review; postings of companies that are not verified wait for review while
 * EMPLOYER_REVIEW_UNVERIFIED is on. `skipGate` is the admin's approval: both checks were done by a person.
 */
export async function publishPosting(
  companyId: string,
  postingId: string,
  actor: Actor,
  opts: { from: PostingStatus[]; content?: PostingContent; skipGate?: boolean; reviewedVersion?: string; now?: Date },
): Promise<PublishResult> {
  const now = opts.now ?? new Date();
  const result = await db.transaction(async (tx) => {
    const company = await lockCompany(tx, companyId);
    const posting = await lockPosting(tx, companyId, postingId);
    if (!opts.from.includes(posting.status)) throw invalidTransition(`A ${posting.status} posting cannot be published`);
    // An admin approves the version they read; an edit made meanwhile needs a new look (checked under the lock).
    if (opts.reviewedVersion !== undefined && posting.updatedAt.toISOString() !== opts.reviewedVersion) throw postingChanged();
    refuseSuspended(company);
    await refuseRemoved(tx, posting.vacancyId);
    const content = opts.content ?? posting.content;
    const problems = opts.skipGate ? publishProblems(content, now) : postingProblems(posting, content, now);
    if (problems.length) {
      throw new ApiError(422, "posting_incomplete", "Fill in the missing parts before publishing", { fields: problems });
    }
    await checkLimit(tx, company, posting.id);

    const risky = riskOf(content, company.name).needsReview;
    const reviewReason = opts.skipGate
      ? null
      : risky
        ? "risk_flags"
        : company.verification === "verified" || !config.EMPLOYER_REVIEW_UNVERIFIED
          ? null
          : "first_check";

    if (reviewReason) {
      await expireVacancy(tx, posting.vacancyId);
      const [updated] = await tx
        .update(postings)
        .set({ status: "pending_review", reviewReason, content, updatedAt: now })
        .where(eq(postings.id, posting.id))
        .returning();
      return { posting: updated!, outcome: "pending_review" as const };
    }

    const vacancyId = await writeVacancy(tx, posting, content, company, now);
    const [updated] = await tx
      .update(postings)
      .set({
        status: "published",
        content,
        vacancyId,
        reviewReason: null,
        publishedAt: posting.publishedAt ?? now,
        expiresAt: expiryFor(content, now),
        lastConfirmedAt: now,
        expiryNotifiedAt: null,
        updatedAt: now,
      })
      .where(eq(postings.id, posting.id))
      .returning();
    return { posting: updated!, outcome: "published" as const };
  });

  await recordEvent({
    userId: actor.userId,
    actor: actor.kind,
    type: result.outcome === "published" ? "posting.published" : "posting.review_requested",
    entityType: "posting",
    entityId: result.posting.id,
    data: { companyId, ...(result.posting.reviewReason ? { reason: result.posting.reviewReason } : {}) },
  });
  if (result.outcome === "published") {
    await matchSoon(result.posting.vacancyId!);
    await announceSoon(result.posting.id);
    // H10: the second language, for a new publication or a saved change of a live vacancy's text.
    await translateSoon(result.posting.id);
  } else {
    await notifyAdminsOfReview("posting");
    await precheckSoon(result.posting.id);
  }
  return result;
}

/** Queues the moderation pre-check (H2); the queue works without it, so a hiccup is only logged. */
export async function precheckSoon(postingId: string) {
  try {
    await enqueue("check-posting", { postingId }, { singletonKey: postingId, singletonSeconds: 60 });
  } catch (err) {
    logger.warn({ err: err instanceof Error ? err.message : err, postingId }, "Could not queue the pre-check of a posting");
  }
}

/** The jobs channel (M7) is optional and best effort: nothing there may undo the publication. */
export async function announceSoon(postingId: string) {
  try {
    await postToJobsChannel(postingId);
  } catch (err) {
    logger.warn({ err: err instanceof Error ? err.message : err, postingId }, "Could not announce a published vacancy");
  }
}

/** Candidates are matched in the background; a queue hiccup must not undo the publication. */
export async function matchSoon(vacancyId: string) {
  try {
    await enqueue("match-vacancy", { vacancyId }, { singletonKey: vacancyId, singletonSeconds: 60 });
  } catch (err) {
    logger.warn({ err: err instanceof Error ? err.message : err, vacancyId }, "Could not queue matching for a published vacancy");
  }
}

async function change(
  companyId: string,
  postingId: string,
  actor: Actor,
  type: string,
  apply: (tx: Tx, posting: Posting, company: Company) => Promise<Partial<typeof postings.$inferInsert>>,
  data: Record<string, unknown> = {},
): Promise<Posting> {
  const now = new Date();
  const updated = await db.transaction(async (tx) => {
    const company = await lockCompany(tx, companyId);
    const posting = await lockPosting(tx, companyId, postingId);
    const values = await apply(tx, posting, company);
    const [row] = await tx
      .update(postings)
      .set({ ...values, updatedAt: now })
      .where(eq(postings.id, posting.id))
      .returning();
    return row!;
  });
  await recordEvent({
    userId: actor.userId,
    actor: actor.kind,
    type,
    entityType: "posting",
    entityId: postingId,
    data: { companyId, ...data },
  });
  return updated;
}

/** Published → paused. The vacancy leaves the feed until the posting is resumed. */
export function pausePosting(companyId: string, postingId: string, actor: Actor) {
  return change(companyId, postingId, actor, "posting.paused", async (tx, posting, company) => {
    refuseSuspended(company);
    if (posting.status !== "published") throw invalidTransition("Only a live vacancy can be paused");
    await expireVacancy(tx, posting.vacancyId);
    return { status: "paused" };
  });
}

/**
 * Closing is final. Allowed while live, paused or waiting for review. Sets `closedAt`, from which the 14-day rule
 * counts (HIRING_PLAN.md H4); `closeVacancy` in closing.ts adds answering the people still waiting.
 */
export async function closePosting(companyId: string, postingId: string, actor: Actor, reason: PostingClosedReason) {
  const closed = await change(
    companyId,
    postingId,
    actor,
    "posting.closed",
    async (tx, posting, company) => {
      refuseSuspended(company);
      if (!["published", "paused", "pending_review"].includes(posting.status)) throw invalidTransition("This posting cannot be closed");
      await expireVacancy(tx, posting.vacancyId);
      return { status: "closed", closedReason: reason, closedAt: new Date() };
    },
    { reason },
  );
  await markJobsChannelClosed([closed.id]);
  return closed;
}

/**
 * "Still hiring": another 30 days for a live posting, or reopening one that closed because its time ran out
 * within the last 14 days. A deadline that has already passed is cleared, since the employer chose to continue.
 */
export async function extendPosting(companyId: string, postingId: string, actor: Actor): Promise<Posting> {
  const now = new Date();
  let vacancyId: string | null = null;
  const updated = await change(companyId, postingId, actor, "posting.extended", async (tx, posting, company) => {
    refuseSuspended(company);
    const reopen =
      posting.status === "closed" &&
      posting.closedReason === "expired" &&
      !!posting.expiresAt &&
      posting.expiresAt.getTime() > now.getTime() - EXTEND_GRACE_DAYS * 86_400_000;
    if (posting.status !== "published" && !reopen)
      throw invalidTransition("Only a live vacancy, or one that expired recently, can be extended");
    if (!posting.vacancyId) throw invalidTransition("This posting has never been published");
    await refuseRemoved(tx, posting.vacancyId);
    if (reopen) await checkLimit(tx, company, posting.id);
    const deadline = deadlineDate(posting.content.deadline);
    const content = deadline && deadline <= now ? { ...posting.content, deadline: null } : posting.content;
    const expiresAt = expiryFor(content, now);
    await tx
      .update(vacancies)
      .set({ status: "active", expiresAt, deadline: deadlineDate(content.deadline), lastSeenAt: now, lastCheckedAt: now })
      .where(eq(vacancies.id, posting.vacancyId));
    vacancyId = posting.vacancyId;
    return { status: "published", closedReason: null, closedAt: null, content, expiresAt, lastConfirmedAt: now, expiryNotifiedAt: null };
  });
  if (vacancyId) await matchSoon(vacancyId);
  return updated;
}

/**
 * A suspended company's vacancies leave the feed at once (EMPLOYER_ADMIN_PLAN.md 5 → companies). Live postings
 * become paused, so restoring the company does not republish anything by itself.
 */
export async function pauseCompanyPostings(tx: Tx, companyId: string): Promise<number> {
  const live = await tx
    .update(postings)
    .set({ status: "paused", updatedAt: new Date() })
    .where(and(eq(postings.companyId, companyId), eq(postings.status, "published")))
    .returning({ id: postings.id });
  await tx
    .update(vacancies)
    .set({ status: "expired" })
    .where(and(eq(vacancies.companyId, companyId), eq(vacancies.status, "active")));
  return live.length;
}
