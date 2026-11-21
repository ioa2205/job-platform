/**
 * Making a draft vacancy, shared by the web routes and the Telegram bot (HIRING_PLAN.md H5 steps 5 and 6).
 *
 * - `readPost`: a pasted or forwarded post, rules first and at most one AI call in the employer budget.
 * - `draftFromTelegramPost`: "I'm hiring" on a forwarded post. The parser's reading becomes the draft; when it finds no
 *   vacancy, the text becomes the draft's description so nothing is lost.
 * - `draftFromTelegramVoice`: the H2 draft from a voice note; the model's transcript is the notes the facts are
 *   checked against.
 *
 * Both Telegram paths check the member the way the web does (`telegramMember`): the EMPLOYER_SIDE rules, membership
 * with a role that may write, a company that is not suspended, the draft limit and the per-company hourly quota.
 */
import { and, eq, sql } from "drizzle-orm";
import { aiProvider } from "../../ai/index.js";
import type { AiPart } from "../../ai/types.js";
import { db } from "../../db/client.js";
import { companies, companyMembers, postings, users, type CompanyRole } from "../../db/schema.js";
import { ApiError } from "../../http/errors.js";
import { logger } from "../../logger.js";
import { recordEvent } from "../events/service.js";
import { deterministicExtract, extractVacancies, type ExtractionResult } from "../vacancies/extract.js";
import { DECIDING_ROLES, type Company } from "./access.js";
import { employerAiAvailable, employerScope } from "./assistant/ai.js";
import { draftFromNotes, draftFromVoice } from "./assistant/draft.js";
import { takeCompanyQuota } from "./company-rate.js";
import { employerSideEnabled } from "./flag.js";
import { cleanContent, contentFromExtracted } from "./posting-content.js";

export const MAX_DRAFTS = 50;
/** Per-company hourly limits from Telegram. A voice draft counts against the web's draft limit (the same H2 draft). */
export const TELEGRAM_LIMITS = { post: 20, voiceDraft: 20 } as const;

// Defined with the access checks, so modules that only need the roles don't load the drafting code.
export { DECIDING_ROLES };

/**
 * Rules first; at most one AI call, in the employer budget (the company's cap and the global employer allowance,
 * never the member's own candidate allowance). With `EMPLOYER_AI=off` only the rules run. Null: fill the form yourself.
 */
export async function readPost(text: string, company: Company, userId: string): Promise<ExtractionResult | null> {
  const input = { text, images: [], url: null };
  const rules = deterministicExtract(input);
  if (rules) return rules;
  if (!employerAiAvailable(company)) return null;
  try {
    return await extractVacancies(input, userId, { reason: "employer_posting", ...employerScope(company) });
  } catch (err) {
    logger.info({ err: err instanceof Error ? err.message : err }, "Pasted post could not be read");
    return null;
  }
}

export async function refuseTooManyDrafts(companyId: string): Promise<void> {
  const [drafts] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(postings)
    .where(and(eq(postings.companyId, companyId), eq(postings.status, "draft")));
  if ((drafts?.n ?? 0) >= MAX_DRAFTS) throw new ApiError(409, "too_many_drafts", "Finish or delete some drafts first");
}

/**
 * A Telegram user's company, when they may act for it from Telegram: the employer side is open to them, they are a
 * member with a deciding role, and the company is not suspended. Anything else is null ("Open the app to do this").
 */
export async function telegramMember(userId: string, companyId: string): Promise<{ company: Company; role: CompanyRole } | null> {
  const [row] = await db
    .select({ company: companies, role: companyMembers.role, accountRole: users.role })
    .from(companyMembers)
    .innerJoin(companies, eq(companies.id, companyMembers.companyId))
    .innerJoin(users, eq(users.id, companyMembers.userId))
    .where(and(eq(companyMembers.companyId, companyId), eq(companyMembers.userId, userId)))
    .limit(1);
  if (!row || !employerSideEnabled({ role: row.accountRole }) || row.company.suspendedAt) return null;
  if (!DECIDING_ROLES.includes(row.role)) return null;
  return { company: row.company, role: row.role };
}

/** The companies a Telegram user may make drafts for, in the order the web lists them. */
export async function telegramCompanies(user: { id: string; role: string }): Promise<Company[]> {
  if (!employerSideEnabled(user)) return [];
  const rows = await db
    .select({ company: companies, role: companyMembers.role })
    .from(companyMembers)
    .innerJoin(companies, eq(companies.id, companyMembers.companyId))
    .where(eq(companyMembers.userId, user.id))
    .orderBy(companyMembers.createdAt, companies.name);
  return rows.filter((r) => !r.company.suspendedAt && DECIDING_ROLES.includes(r.role)).map((r) => r.company);
}

export type TelegramDraft =
  { ok: true; postingId: string; read: boolean } | { ok: false; code: "no_access" | "too_many_drafts" | "rate_limited" | "not_drafted" };

/** Maps the limits' ApiErrors to codes the bot can say; anything else is thrown. */
async function guarded(run: () => Promise<TelegramDraft>): Promise<TelegramDraft> {
  try {
    return await run();
  } catch (err) {
    if (err instanceof ApiError && (err.code === "too_many_drafts" || err.code === "rate_limited")) return { ok: false, code: err.code };
    throw err;
  }
}

async function created(
  userId: string,
  companyId: string,
  postingId: string,
  via: "telegram_post" | "telegram_voice" | "telegram_photo",
  read: boolean,
) {
  await recordEvent({
    userId,
    actor: "employer",
    type: "posting.created",
    entityType: "posting",
    entityId: postingId,
    data: { companyId, via, drafted: read },
  });
}

/** "I'm hiring" on a forwarded or pasted post (H5 step 5): a draft made with the paste parser. */
export async function draftFromTelegramPost(userId: string, companyId: string, text: string): Promise<TelegramDraft> {
  return guarded(async () => {
    const access = await telegramMember(userId, companyId);
    if (!access) return { ok: false, code: "no_access" };
    const { company } = access;
    await refuseTooManyDrafts(company.id);
    takeCompanyQuota(company.id, "telegram_post", TELEGRAM_LIMITS.post);
    const source = text.slice(0, 20000);
    const result = await readPost(source, company, userId);
    const found = result?.kind === "vacancy" ? result.vacancies[0] : undefined;
    const content = found ? contentFromExtracted(found, source) : cleanContent({ description: source.slice(0, 4000) });
    const [row] = await db
      .insert(postings)
      .values({ companyId: company.id, createdBy: userId, ownerUserId: userId, content, sourceText: source })
      .returning({ id: postings.id });
    await created(userId, company.id, row!.id, "telegram_post", !!found);
    return { ok: true, postingId: row!.id, read: !!found };
  });
}

/** A voice note (H5 step 6): the H2 draft with the audio. No transcript or no AI means no draft ("send it as text"). */
export async function draftFromTelegramVoice(
  userId: string,
  companyId: string,
  audio: Extract<AiPart, { type: "audio" }>,
): Promise<TelegramDraft> {
  return guarded(async () => {
    const access = await telegramMember(userId, companyId);
    if (!access) return { ok: false, code: "no_access" };
    const { company } = access;
    await refuseTooManyDrafts(company.id);
    takeCompanyQuota(company.id, "draft", TELEGRAM_LIMITS.voiceDraft);
    const result = await draftFromVoice(company, userId, audio);
    if (!result.ok) return { ok: false, code: "not_drafted" };
    const [row] = await db
      .insert(postings)
      .values({
        companyId: company.id,
        createdBy: userId,
        ownerUserId: userId,
        content: result.content,
        // What the model heard is kept as the draft's source, like the text read from photos.
        sourceText: result.transcript?.slice(0, 20000) ?? null,
        assist: result.assist.suggested.length || result.assist.leftOut.length ? result.assist : null,
      })
      .returning({ id: postings.id });
    await created(userId, company.id, row!.id, "telegram_voice", true);
    return { ok: true, postingId: row!.id, read: true };
  });
}

/**
 * A photo of a vacancy notice sent to the bot (HIRING_PLAN.md H6 step 8: "A vacancy I'm hiring for"): the H2 draft
 * from a photo, with the caption as the notes. The text read from the photo is the source the fact checks accept.
 * Without a model that reads images, or without AI, there is no draft ("send it as text").
 */
export async function draftFromTelegramPhoto(
  userId: string,
  companyId: string,
  photo: Extract<AiPart, { type: "image" }>,
  caption: string,
): Promise<TelegramDraft> {
  return guarded(async () => {
    const access = await telegramMember(userId, companyId);
    if (!access) return { ok: false, code: "no_access" };
    const { company } = access;
    if (!aiProvider()?.supportsImages) return { ok: false, code: "not_drafted" };
    await refuseTooManyDrafts(company.id);
    takeCompanyQuota(company.id, "draft", TELEGRAM_LIMITS.voiceDraft);
    const notes = caption.trim().slice(0, 2000);
    const result = await draftFromNotes(company, userId, notes, [photo]);
    if (!result.ok) return { ok: false, code: "not_drafted" };
    const [row] = await db
      .insert(postings)
      .values({
        companyId: company.id,
        createdBy: userId,
        ownerUserId: userId,
        content: result.content,
        sourceText: [notes, result.transcript].filter(Boolean).join("\n\n").slice(0, 20000) || null,
        assist: result.assist.suggested.length || result.assist.leftOut.length ? result.assist : null,
      })
      .returning({ id: postings.id });
    await created(userId, company.id, row!.id, "telegram_photo", true);
    return { ok: true, postingId: row!.id, read: true };
  });
}
