/**
 * Listing → vacancy pipeline: extract, check warning signs, merge duplicates, store.
 */
import { and, eq, gt, or, isNull, lt, sql } from "drizzle-orm";
import { config } from "../../config.js";
import { db } from "../../db/client.js";
import { listings, sources, vacancies, vacancyListings, type ApplyMethod, type Market } from "../../db/schema.js";
import { AiError, type AiPart } from "../../ai/index.js";
import { nextBudgetDay } from "../../ai/budget.js";
import { cachedExtraction, ExtractionBusy } from "./cache.js";
import { obviousSeeker, staleAutomaticPost } from "./policy.js";
import { sha256 } from "../../lib/crypto.js";
import { fetchTrusted, HttpError } from "../../lib/http.js";
import { toMonthlyUzs } from "../../lib/salary.js";
import { checkVacancyFlags } from "../../lib/scam.js";
import { normalize, trigramSimilarity } from "../../lib/text.js";
import { logger } from "../../logger.js";
import { parsePostLink } from "../sources/telegram.js";
import { fetchHhVacancy, hhToVacancy } from "../sources/hh.js";
import { deterministicExtract, extractVacancies, type ExtractedVacancy, type ExtractionResult } from "./extract.js";
import { canonicalRole } from "../../lib/roles.js";
import { canonicalSkill } from "../../lib/skills.js";
import { publicVacancy, visibleVacancy } from "./visibility.js";

type VacancyRow = typeof vacancies.$inferSelect;

const VACANCY_TTL_DAYS = 30;
const DEDUP_WINDOW_DAYS = 45;
// Only images from Telegram's own CDN are downloaded for posts collected from channels.
const TRUSTED_IMAGE_HOST = /^https:\/\/([a-z0-9-]+\.)*(telesco\.pe|telegram-cdn\.org|telegram\.org)\//i;

export function primaryContact(methods: ApplyMethod[]): string {
  const m =
    methods.find((x) => x.type === "telegram") ?? methods.find((x) => x.type === "email") ?? methods.find((x) => x.type === "phone");
  return m ? `${m.type}:${m.value.toLowerCase()}` : "";
}

export function fingerprintOf(v: Pick<ExtractedVacancy, "title" | "company" | "applyMethods" | "city" | "salaryMin">): string {
  const contact = primaryContact(v.applyMethods);
  // The city is part of the job: chains post the same role for several cities.
  const parts = [normalize(v.title), normalize(v.company ?? ""), contact, normalize(v.city ?? "")];
  if (!v.company && !contact) parts.push(String(v.salaryMin ?? ""));
  return sha256(parts.join("|"));
}

export function searchTextOf(v: Pick<ExtractedVacancy, "title" | "company" | "city" | "skills" | "applyMethods">): string {
  return normalize([v.title, v.company ?? "", v.city ?? "", v.skills.join(" "), primaryContact(v.applyMethods)].join(" ")).slice(0, 600);
}

/** Two records describe the same job: nearly identical title, no conflicting city, and a shared employer or contact. */
export function isSameJob(
  a: { title: string; company: string | null; city?: string | null; applyMethods: ApplyMethod[] },
  b: typeof a,
): boolean {
  // Employers post several roles with one HR contact, so titles must be nearly identical ("Buxgalter" ≠ "Bosh buxgalter").
  if (trigramSimilarity(a.title, b.title) < 0.8) return false;
  // Chains post the same role in several cities; those are different jobs (hh.uz, 28 Sep 2026).
  if (a.city && b.city && normalize(a.city) !== normalize(b.city)) return false;
  const sameCompany = !!a.company && !!b.company && trigramSimilarity(a.company, b.company) >= 0.7;
  const contactsA = new Set(a.applyMethods.map((m) => `${m.type}:${m.value.toLowerCase()}`));
  const sharedContact = b.applyMethods.some((m) => contactsA.has(`${m.type}:${m.value.toLowerCase()}`));
  return sameCompany || sharedContact;
}

async function findDuplicate(
  v: ExtractedVacancy,
  fingerprint: string,
  searchText: string,
  market: Market,
  ownerUserId: string | null,
): Promise<VacancyRow | null> {
  const since = new Date(Date.now() - DEDUP_WINDOW_DAYS * 86_400_000);
  const ownership = ownerUserId ? and(eq(vacancies.ownerUserId, ownerUserId), visibleVacancy(ownerUserId)) : publicVacancy("merge");
  const exact = await db.query.vacancies.findFirst({
    where: and(
      eq(vacancies.fingerprint, fingerprint),
      eq(vacancies.market, market),
      ownership,
      eq(vacancies.status, "active"),
      gt(vacancies.lastSeenAt, since),
    ),
  });
  if (exact) return exact;
  const similar = await db
    .select()
    .from(vacancies)
    .where(
      and(
        eq(vacancies.market, market),
        ownership,
        eq(vacancies.status, "active"),
        gt(vacancies.lastSeenAt, since),
        sql`${vacancies.searchText} % ${searchText}`,
      ),
    )
    .orderBy(sql`similarity(${vacancies.searchText}, ${searchText}) desc`)
    .limit(5);
  return similar.find((row) => isSameJob(v, row)) ?? null;
}

function mergeMethods(a: ApplyMethod[], b: ApplyMethod[]): ApplyMethod[] {
  const seen = new Set(a.map((m) => `${m.type}:${m.value.toLowerCase()}`));
  return [...a, ...b.filter((m) => !seen.has(`${m.type}:${m.value.toLowerCase()}`))].slice(0, 10);
}

export type VacancyContext = {
  postedAt: Date | null;
  rawText: string;
  extractedBy: string;
  market?: Market;
  ownerUserId?: string | null;
};

/**
 * The column values of a new vacancy: fingerprint, search texts, warning signs and scam score are computed here, so
 * collected posts and employer postings (EMPLOYER_ADMIN_PLAN.md M3) produce them the same way.
 */
export function vacancyValues(v: ExtractedVacancy, ctx: VacancyContext, now = new Date()) {
  const monthlyMax = toMonthlyUzs(v.salaryMax ?? v.salaryMin, v.salaryCurrency, v.salaryPeriod, config.USD_UZS_RATE);
  const { flags, score } = checkVacancyFlags({
    text: ctx.rawText,
    company: v.company,
    monthlyUzsMax: monthlyMax,
    experienceYearsMin: v.experienceYearsMin,
    usdUzsRate: config.USD_UZS_RATE,
    aiRedFlags: v.redFlags,
  });
  if (v.salaryMin === null && v.salaryMax === null && !v.salaryNegotiable) flags.push({ code: "salary_not_stated", severity: "info" });

  const base = ctx.postedAt ?? now;
  const expiresAt = v.deadline ?? new Date(base.getTime() + VACANCY_TTL_DAYS * 86_400_000);
  return {
    market: ctx.market ?? "uz",
    ownerUserId: ctx.ownerUserId ?? null,
    title: v.title,
    company: v.company,
    salaryMin: v.salaryMin,
    salaryMax: v.salaryMax,
    salaryCurrency: v.salaryCurrency,
    salaryPeriod: v.salaryPeriod,
    salaryGross: v.salaryGross,
    salaryNegotiable: v.salaryNegotiable,
    salaryText: v.salaryText,
    city: v.city,
    locationText: v.locationText,
    workFormat: v.workFormat,
    schedule: v.schedule,
    experienceYearsMin: v.experienceYearsMin,
    requirements: v.requirements,
    responsibilities: v.responsibilities,
    benefits: v.benefits,
    skills: v.skills,
    languagesRequired: v.languagesRequired,
    applyMethods: v.applyMethods,
    deadline: v.deadline,
    postLanguage: v.postLanguage,
    description: ctx.rawText.slice(0, 8000),
    flags,
    scamScore: score,
    fingerprint: fingerprintOf(v),
    searchText: searchTextOf(v),
    discoveryText: normalize(
      [
        canonicalRole(v.title),
        v.title,
        v.company,
        v.city,
        ...v.skills.map(canonicalSkill),
        ...v.requirements,
        ...v.responsibilities,
        ctx.rawText,
      ].join(" "),
    ),
    extractedBy: ctx.extractedBy,
    firstSeenAt: base,
    lastSeenAt: now,
    lastCheckedAt: now,
    expiresAt,
    status: (expiresAt.getTime() < now.getTime() ? "expired" : "active") as "expired" | "active",
  };
}

export async function upsertVacancy(
  v: ExtractedVacancy,
  ctx: VacancyContext & { listingId: string },
): Promise<{ id: string; isNew: boolean }> {
  const fingerprint = fingerprintOf(v);
  const searchText = searchTextOf(v);
  const now = new Date();
  const market = ctx.market ?? "uz";
  const existing = await findDuplicate(v, fingerprint, searchText, market, ctx.ownerUserId ?? null);

  if (existing?.companyId) {
    // The employer's own record wins: a collected copy of it only adds the link (EMPLOYER_ADMIN_PLAN.md M3 step 3).
    await db.update(vacancies).set({ lastCheckedAt: now }).where(eq(vacancies.id, existing.id));
    await db.insert(vacancyListings).values({ vacancyId: existing.id, listingId: ctx.listingId }).onConflictDoNothing();
    return { id: existing.id, isNew: false };
  }

  if (existing) {
    const [merged] = await db
      .update(vacancies)
      .set({
        lastSeenAt: now,
        lastCheckedAt: now,
        applyMethods: mergeMethods(existing.applyMethods, v.applyMethods),
        // Fill gaps the earlier listing left open.
        company: existing.company ?? v.company,
        salaryMin: existing.salaryMin ?? v.salaryMin,
        salaryMax: existing.salaryMax ?? v.salaryMax,
        salaryCurrency: existing.salaryCurrency ?? v.salaryCurrency,
        salaryPeriod: existing.salaryPeriod ?? v.salaryPeriod,
        city: existing.city ?? v.city,
        expiresAt: new Date(Math.max(existing.expiresAt?.getTime() ?? 0, now.getTime() + VACANCY_TTL_DAYS * 86_400_000)),
      })
      // A company may have claimed it since it was read (EMPLOYER_ADMIN_PLAN.md M8): then the copy only adds its link.
      .where(and(eq(vacancies.id, existing.id), isNull(vacancies.companyId)))
      .returning({ id: vacancies.id });
    if (!merged) await db.update(vacancies).set({ lastCheckedAt: now }).where(eq(vacancies.id, existing.id));
    await db.insert(vacancyListings).values({ vacancyId: existing.id, listingId: ctx.listingId }).onConflictDoNothing();
    return { id: existing.id, isNew: false };
  }

  const [row] = await db
    .insert(vacancies)
    .values(vacancyValues(v, ctx, now))
    .returning({ id: vacancies.id });
  await db.insert(vacancyListings).values({ vacancyId: row!.id, listingId: ctx.listingId }).onConflictDoNothing();
  return { id: row!.id, isNew: true };
}

/** HH vacancies come from the API's structured fields; removed or closed ones are no longer vacancies. */
async function readHhListing(listingId: string, externalId: string, rawText: string): Promise<{ result: ExtractionResult; text: string }> {
  const closed = { result: { kind: "other" as const, vacancies: [], extractedBy: "hh" }, text: rawText };
  let detail;
  try {
    detail = await fetchHhVacancy(externalId);
  } catch (err) {
    if (err instanceof HttpError && err.status === 404) return closed;
    throw err;
  }
  if (detail.archived || detail.closed_for_applicants) return closed;
  const { vacancy, text } = hhToVacancy(detail);
  await db
    .update(listings)
    .set({ rawText: text.slice(0, 20000) })
    .where(eq(listings.id, listingId));
  return { result: { kind: "vacancy", vacancies: [vacancy], extractedBy: "hh" }, text };
}

let knownChannels: { at: number; handles: Set<string> } | null = null;

/**
 * Handles of job channels: the one this post came from and every channel we collect. In a post they are the
 * channel's signature ("@it_jobs_uz"), never the recruiter, so they must not become a way to apply.
 */
async function channelHandles(listingUrl: string | null): Promise<Set<string>> {
  if (!knownChannels || Date.now() - knownChannels.at > 5 * 60_000) {
    const rows = await db.select({ handle: sources.handle }).from(sources).where(eq(sources.kind, "telegram_channel"));
    knownChannels = { at: Date.now(), handles: new Set(rows.map((r) => r.handle.toLowerCase())) };
  }
  const own = listingUrl ? parsePostLink(listingUrl)?.channel.toLowerCase() : undefined;
  return own ? new Set([...knownChannels.handles, own]) : knownChannels.handles;
}

export function withoutChannels(methods: ApplyMethod[], channels: Set<string>): ApplyMethod[] {
  return methods.filter((m) => m.type !== "telegram" || !channels.has(m.value.toLowerCase()));
}

export async function loadImages(urls: string[], extraParts: AiPart[] = []): Promise<AiPart[]> {
  const parts: AiPart[] = [...extraParts];
  for (const url of urls.slice(0, 3)) {
    if (!TRUSTED_IMAGE_HOST.test(url)) continue;
    try {
      const res = await fetchTrusted(url, { maxBytes: 5 * 1024 * 1024, timeoutMs: 15_000 });
      const type = res.contentType.split(";")[0]!.trim();
      if (res.status === 200 && (type === "image/jpeg" || type === "image/png" || type === "image/webp")) {
        parts.push({ type: "image", mediaType: type, data: res.body.toString("base64") });
      }
    } catch (err) {
      logger.debug({ url, err: (err as Error).message }, "Could not download post image");
    }
  }
  return parts;
}

export type ProcessResult = {
  status: "extracted" | "not_vacancy" | "skipped" | "deferred" | "failed";
  vacancyIds: string[];
  newVacancyIds: string[];
};

/**
 * Processes one listing. `extraImages` carries images that arrived directly (e.g. a screenshot sent to the bot).
 */
export async function processListing(listingId: string, opts: { extraImages?: AiPart[]; force?: boolean } = {}): Promise<ProcessResult> {
  const listing = await db.query.listings.findFirst({ where: eq(listings.id, listingId) });
  if (!listing) return { status: "skipped", vacancyIds: [], newVacancyIds: [] };
  if (listing.status !== "new" && listing.status !== "deferred" && !opts.force) {
    const linked = await db.select({ id: vacancyListings.vacancyId }).from(vacancyListings).where(eq(vacancyListings.listingId, listingId));
    return { status: "skipped", vacancyIds: linked.map((l) => l.id), newVacancyIds: [] };
  }
  if (listing.status === "deferred" && !opts.force && (!listing.retryAfter || listing.retryAfter > new Date()))
    return { status: "deferred", vacancyIds: [], newVacancyIds: [] };
  const claimedAt = new Date();
  const claimed = await db
    .update(listings)
    .set({ processingStartedAt: claimedAt })
    .where(
      and(
        eq(listings.id, listingId),
        or(isNull(listings.processingStartedAt), lt(listings.processingStartedAt, new Date(Date.now() - 10 * 60_000))),
      ),
    )
    .returning({ id: listings.id });
  if (!claimed.length) return { status: "deferred", vacancyIds: [], newVacancyIds: [] };

  try {
    const source = await db.query.sources.findFirst({ where: eq(sources.id, listing.sourceId), columns: { kind: true, market: true } });
    if (source?.kind === "telegram_channel" && !opts.force && staleAutomaticPost(listing)) {
      await db
        .update(listings)
        .set({ status: "deferred", processingReason: "stale_post", retryAfter: null, error: null })
        .where(eq(listings.id, listingId));
      return { status: "deferred", vacancyIds: [], newVacancyIds: [] };
    }
    if (source?.kind === "telegram_channel" && obviousSeeker(listing.rawText, listing.imageUrls.length > 0 || !!opts.extraImages?.length)) {
      await db
        .update(listings)
        .set({ status: "not_vacancy", processingReason: "explicit_seeker", retryAfter: null, error: null })
        .where(eq(listings.id, listingId));
      return { status: "not_vacancy", vacancyIds: [], newVacancyIds: [] };
    }
    await db
      .update(listings)
      .set({ attempts: sql`${listings.attempts}+1`, retryAfter: null })
      .where(eq(listings.id, listingId));
    let rawText = listing.rawText;
    let result: ExtractionResult;
    let processingReason = "structured_source";
    if (source?.kind === "hh") {
      ({ result, text: rawText } = await readHhListing(listing.id, listing.externalId, rawText));
    } else {
      const needsImages = rawText.trim().length < 300 && (listing.imageUrls.length > 0 || (opts.extraImages?.length ?? 0) > 0);
      const images = needsImages ? await loadImages(listing.imageUrls, opts.extraImages ?? []) : [];
      if (needsImages && !images.length) throw new AiError("provider_error", "Post images could not be loaded", true);
      const input = { text: rawText, images, url: listing.url };
      const deterministic = deterministicExtract(input);
      if (deterministic) {
        result = deterministic;
        processingReason = "rules";
      } else {
        const extracted = await cachedExtraction(input, () =>
          extractVacancies(input, listing.addedByUserId, { listingId, sourceId: listing.sourceId }),
        );
        result = extracted.result;
        processingReason = extracted.hit ? "cache_hit" : result.extractedBy === "heuristic" ? "rules" : "ai_extracted";
      }
    }
    if (result.kind !== "vacancy" || result.vacancies.length === 0) {
      await db
        .update(listings)
        .set({ status: "not_vacancy", error: null, processingReason, retryAfter: null })
        .where(eq(listings.id, listingId));
      return { status: "not_vacancy", vacancyIds: [], newVacancyIds: [] };
    }
    const vacancyIds: string[] = [];
    const newVacancyIds: string[] = [];
    const channels = await channelHandles(listing.url);
    for (const extracted of result.vacancies.slice(0, 10)) {
      const v = { ...extracted, applyMethods: withoutChannels(extracted.applyMethods, channels) };
      const { id, isNew } = await upsertVacancy(v, {
        listingId,
        postedAt: listing.postedAt,
        rawText,
        extractedBy: result.extractedBy,
        market: source?.market,
        ownerUserId: source?.kind === "manual" ? listing.addedByUserId : null,
      });
      vacancyIds.push(id);
      if (isNew) newVacancyIds.push(id);
    }
    await db
      .update(listings)
      .set({ status: "extracted", error: null, processingReason, retryAfter: null })
      .where(eq(listings.id, listingId));
    return { status: "extracted", vacancyIds, newVacancyIds };
  } catch (err) {
    if (err instanceof ExtractionBusy || (err instanceof AiError && err.kind === "budget_exceeded")) {
      const budget = err instanceof AiError;
      await db
        .update(listings)
        .set({
          status: "deferred",
          processingReason: budget ? "budget_exceeded" : "extraction_busy",
          retryAfter: budget ? nextBudgetDay() : new Date(Date.now() + 60_000),
          error: null,
        })
        .where(eq(listings.id, listingId));
      return { status: "deferred", vacancyIds: [], newVacancyIds: [] };
    }
    if (err instanceof AiError && ["invalid_output", "truncated"].includes(err.kind)) {
      await db
        .update(listings)
        .set({ status: "failed", processingReason: "quality_review", error: err.message.slice(0, 500) })
        .where(eq(listings.id, listingId));
      return { status: "failed", vacancyIds: [], newVacancyIds: [] };
    }
    await db
      .update(listings)
      .set({ error: (err instanceof Error ? err.message : String(err)).slice(0, 500) })
      .where(eq(listings.id, listingId));
    throw err;
  } finally {
    await db
      .update(listings)
      .set({ processingStartedAt: null })
      .where(and(eq(listings.id, listingId), eq(listings.processingStartedAt, claimedAt)));
  }
}

/** Marks listings that exhausted retries as failed so they show up in the internal view. */
export async function markListingFailed(listingId: string, error: string) {
  await db
    .update(listings)
    .set({ status: "failed", error: error.slice(0, 500) })
    .where(eq(listings.id, listingId));
}

export async function manualSourceId(): Promise<string> {
  const [row] = await db
    .insert(sources)
    .values({ kind: "manual", handle: "manual", title: "Added by candidates" })
    .onConflictDoUpdate({ target: [sources.kind, sources.handle], set: { kind: "manual" } })
    .returning({ id: sources.id });
  return row!.id;
}
