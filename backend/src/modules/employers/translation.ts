/**
 * The second language of a vacancy (HIRING_PLAN.md H10 step 3): the `translate-posting` job, the employer's edits and
 * what candidates receive.
 *
 * - `postings.translation` holds every entry the employer can see (machine or edited, current or out of date).
 *   `vacancies.translations` is a copy for candidates, and candidates are sent an entry only while its `contentHash`
 *   matches the vacancy's current text, so an out-of-date translation never reaches them.
 * - The job runs when a posting goes live and whenever a live posting's text is saved. An entry whose hash still
 *   matches is kept without a model call. An edited entry whose original changed is translated again and marked
 *   `replacedEdit`, so the employer checks it; without AI it stays as the employer wrote it, out of date.
 * - The translated titles are added to the vacancy's `discoveryText`, so a search in either language finds it.
 * - An employer's edit is employer text: it goes through the scam rules and is refused when they flag it.
 */
import { and, eq } from "drizzle-orm";
import { db } from "../../db/client.js";
import {
  companies,
  postings,
  vacancies,
  type TranslationLanguage,
  type VacancyTranslation,
  type VacancyTranslations,
} from "../../db/schema.js";
import { ApiError } from "../../http/errors.js";
import { enqueue } from "../../jobs/queue.js";
import { logger } from "../../logger.js";
import { normalize } from "../../lib/text.js";
import { vacancyValues } from "../vacancies/pipeline.js";
import type { Company } from "./access.js";
import { employerAiAvailable } from "./assistant/ai.js";
import {
  DESCRIPTION_MAX,
  ITEM_MAX,
  ITEMS_MAX,
  TITLE_MAX,
  translatableOf,
  translateVacancy,
  translationHash,
  translationTargets,
  type TranslatableText,
} from "./assistant/translate.js";
import { riskOf, toVacancy } from "./posting-content.js";
import type { Posting } from "./publish.js";

export { TRANSLATION_LANGUAGES, translationHash } from "./assistant/translate.js";

/** Queues the translation; a queue hiccup must not undo a publication, so it is only logged. */
export async function translateSoon(postingId: string): Promise<void> {
  try {
    await enqueue("translate-posting", { postingId }, { singletonKey: postingId, singletonSeconds: 60 });
  } catch (err) {
    logger.warn({ err: err instanceof Error ? err.message : err, postingId }, "Could not queue the translation of a posting");
  }
}

/** Entries that match the text as it is now: the ones candidates may read. */
export function currentTranslations(text: Parameters<typeof translationHash>[0], all: VacancyTranslations | null | undefined) {
  const hash = translationHash(text);
  const out: VacancyTranslations = {};
  for (const [language, entry] of Object.entries(all ?? {}) as [TranslationLanguage, VacancyTranslation][]) {
    if (entry.contentHash === hash) out[language] = entry;
  }
  return out;
}

/** What a candidate receives: current entries only, without the bookkeeping. */
export function candidateTranslations(vacancy: Parameters<typeof translationHash>[0] & { translations?: VacancyTranslations | null }) {
  const out: Partial<Record<TranslationLanguage, TranslatableText & { source: "machine" | "edited" }>> = {};
  for (const [language, e] of Object.entries(currentTranslations(vacancy, vacancy.translations)) as [
    TranslationLanguage,
    VacancyTranslation,
  ][]) {
    out[language] = {
      title: e.title,
      description: e.description,
      responsibilities: e.responsibilities,
      requirements: e.requirements,
      benefits: e.benefits,
      source: e.source,
    };
  }
  return out;
}

/**
 * Copies the current entries to the live vacancy and adds their titles to its search text. Nothing happens for a
 * posting that is not live.
 */
export async function syncVacancyTranslations(posting: Posting, companyName: string): Promise<void> {
  if (posting.status !== "published" || !posting.vacancyId || !posting.content.title || !posting.content.description) return;
  const current = currentTranslations(posting.content, posting.translation);
  const { vacancy, rawText } = toVacancy(posting.content, posting.id, companyName);
  const base = vacancyValues(vacancy, { postedAt: null, rawText, extractedBy: "employer" }).discoveryText;
  const titles = Object.values(current).map((e) => normalize(e.title));
  await db
    .update(vacancies)
    .set({ translations: current, discoveryText: [base, ...titles].filter(Boolean).join(" ") })
    .where(and(eq(vacancies.id, posting.vacancyId), eq(vacancies.companyId, posting.companyId)));
}

/**
 * The job: translates a live posting's text into each target language that has no current entry. Throws after saving
 * what it could when a failure is worth retrying, so pg-boss tries again.
 */
export async function translatePosting(postingId: string, now = new Date()): Promise<{ translated: number }> {
  const [row] = await db
    .select({ posting: postings, company: companies })
    .from(postings)
    .innerJoin(companies, eq(companies.id, postings.companyId))
    .where(eq(postings.id, postingId));
  if (!row || row.posting.status !== "published") return { translated: 0 };
  const { posting, company } = row;
  const hash = translationHash(posting.content);
  const { targets } = translationTargets(posting.content);
  const before = posting.translation ?? {};
  const fresh: VacancyTranslations = {};
  let retry = false;
  const text = translatableOf(posting.content);
  for (const language of targets) {
    const old = before[language];
    if (old?.contentHash === hash) continue;
    if (!employerAiAvailable(company)) continue;
    const outcome = await translateVacancy(company, text, language);
    if (!outcome.ok) {
      retry ||= outcome.retryable;
      continue;
    }
    fresh[language] = {
      ...outcome.translation,
      source: "machine",
      contentHash: hash,
      translatedAt: now.toISOString(),
      ...(old && (old.source === "edited" || old.replacedEdit) ? { replacedEdit: true } : {}),
    };
  }
  // Saved under a lock and only for the text it was made from: an edit in the meantime queues its own run.
  const saved = await db.transaction(async (tx) => {
    const [locked] = await tx.select().from(postings).where(eq(postings.id, postingId)).for("update");
    if (!locked || translationHash(locked.content) !== hash) return null;
    const merged: VacancyTranslations = {};
    for (const language of translationTargets(locked.content).targets) {
      const entry = fresh[language] ?? locked.translation?.[language];
      if (entry) merged[language] = entry;
    }
    const [updated] = await tx.update(postings).set({ translation: merged }).where(eq(postings.id, postingId)).returning();
    return updated!;
  });
  if (saved) await syncVacancyTranslations(saved, company.name);
  if (retry) throw new Error("Translation will be retried");
  return { translated: Object.keys(fresh).length };
}

export type TranslationEntryOut = TranslatableText & {
  language: TranslationLanguage;
  source: "machine" | "edited";
  /** The original changed since this was written; candidates don't see it until it is translated again or saved. */
  outdated: boolean;
  /** The original changed after the employer's edit, so this is a new machine translation to check. */
  replacedEdit: boolean;
  translatedAt: string;
};

/** What the editor's translation tab shows. */
export function translationOut(posting: Posting, company: Pick<Company, "id" | "verification" | "limits">) {
  const { original, targets } = translationTargets(posting.content);
  const hash = translationHash(posting.content);
  const entries: TranslationEntryOut[] = targets.flatMap((language) => {
    const e = posting.translation?.[language];
    if (!e) return [];
    return [
      {
        language,
        title: e.title,
        description: e.description,
        responsibilities: e.responsibilities,
        requirements: e.requirements,
        benefits: e.benefits,
        source: e.source,
        outdated: e.contentHash !== hash,
        replacedEdit: e.replacedEdit === true,
        translatedAt: e.translatedAt,
      },
    ];
  });
  return { original, targets, entries, aiAvailable: employerAiAvailable(company) };
}

export const TRANSLATION_LIMITS = { TITLE_MAX, DESCRIPTION_MAX, ITEM_MAX, ITEMS_MAX };

/**
 * The employer saves a translation as checked (`edited`). Lists must keep the original's lengths, so every line still
 * pairs with the original's. Refused when the scam rules flag the words (`translation_flagged`).
 */
export async function saveTranslation(
  posting: Posting,
  company: Company,
  language: TranslationLanguage,
  text: TranslatableText,
  now = new Date(),
): Promise<Posting> {
  if (posting.status === "closed" || posting.status === "rejected") {
    throw new ApiError(409, "invalid_transition", "A closed or refused posting cannot be changed");
  }
  const { targets } = translationTargets(posting.content);
  if (!targets.includes(language)) throw new ApiError(422, "translation_language", "This vacancy is not translated into that language");
  const original = translatableOf(posting.content);
  for (const field of ["responsibilities", "requirements", "benefits"] as const) {
    if (text[field].length !== original[field].length) {
      throw new ApiError(422, "translation_mismatch", "Every line of the original needs its translation", { field });
    }
  }
  const risk = riskOf({ ...posting.content, ...text, mustHaves: [], niceToHaves: [] }, company.name);
  if (risk.needsReview)
    throw new ApiError(422, "translation_flagged", "This text shows warning signs. Remove payments, cards or documents.");
  const entry: VacancyTranslation = {
    ...text,
    source: "edited",
    contentHash: translationHash(posting.content),
    translatedAt: now.toISOString(),
  };
  // The original the employer translated must still be the posting's text (checked under the lock).
  const updated = await db.transaction(async (tx) => {
    const [locked] = await tx
      .select()
      .from(postings)
      .where(and(eq(postings.id, posting.id), eq(postings.companyId, company.id)))
      .for("update");
    if (!locked || translationHash(locked.content) !== entry.contentHash) return null;
    const [row] = await tx
      .update(postings)
      .set({ translation: { ...(locked.translation ?? {}), [language]: entry } })
      .where(eq(postings.id, posting.id))
      .returning();
    return row!;
  });
  if (!updated) throw new ApiError(409, "posting_changed", "The vacancy changed meanwhile. Reload it.");
  await syncVacancyTranslations(updated, company.name);
  return updated;
}
