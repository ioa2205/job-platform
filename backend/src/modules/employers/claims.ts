/**
 * Claiming vacancies the platform collected (EMPLOYER_ADMIN_PLAN.md M8).
 *
 * A verified, unsuspended company takes over a collected vacancy that is provably its own, so it does not have to post
 * it again. The proof is checked on the server at claim time: one of the vacancy's ways to apply is the current Telegram
 * username of a member who signed in with Telegram, or a member's verified phone. Email is never proof (emails are not
 * verified). Collection merges near-identical posts into one vacancy, so the merged contacts alone could carry
 * someone else's username onto a company's vacancy: the contact must also be written in every collected post linked to
 * the vacancy. When the posts disagree, nobody can claim it (the employer can still post it directly).
 *
 * The claim keeps the vacancy row (same id), so candidates' matches, saves and applications stay where they are; it
 * adds a published posting with `origin = "claimed"`, sets the company, and puts the platform first among the ways to
 * apply while keeping the existing ones. `claimedFrom` keeps the collected record, so an admin's unclaim restores it.
 */
import { and, desc, eq, isNull, sql, type SQL } from "drizzle-orm";
import { db } from "../../db/client.js";
import { companyMembers, postings, users, vacancies, type ApplyMethod, type ClaimedFrom, type PostingContent } from "../../db/schema.js";
import { ApiError } from "../../http/errors.js";
import { SCAM_HIDE_THRESHOLD } from "../../lib/scam.js";
import { extractContacts, normalizePhone } from "../../lib/text.js";
import { recordEvent } from "../events/service.js";
import { publicVacancy } from "../vacancies/visibility.js";
import type { Company } from "./access.js";
import { normalizeTelegram } from "./contacts.js";
import { criteriaOf, DEADLINE_MAX_DAYS } from "./posting-content.js";
import { announceSoon, checkLimit, expiryFor, lockCompany, type Posting } from "./publish.js";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Vacancy = typeof vacancies.$inferSelect;
export type ClaimProof = "telegram" | "phone";

export const CLAIMABLE_LIMIT = 50;
/** `postings.reviewReason` of a claim an admin reversed. */
export const UNCLAIMED = "unclaimed";

// "@Oila_HR", "oila_hr", "t.me/oila_hr" and "https://t.me/oila_hr" are the same account (usernames ignore case).
const TELEGRAM_VALUE = /^(?:https?:\/\/)?(?:www\.)?(?:t\.me\/|telegram\.me\/)?@?([a-z][a-z0-9_]{3,31})\/?$/i;
// The same prefix, for the database's first, cheap pass; `telegramHandle` decides.
const TELEGRAM_PREFIX = "^(https?://)?(www\\.)?(t\\.me/|telegram\\.me/)?@?";

/** The Telegram username a way to apply names, lower-cased without "@", or null. */
export function telegramHandle(value: string): string | null {
  const match = TELEGRAM_VALUE.exec(value.trim());
  return match ? match[1]!.toLowerCase() : null;
}

/** What can prove a vacancy is the company's: its members' Telegram usernames and verified phones. */
export type Identities = { telegram: Set<string>; phones: Set<string> };

/**
 * Telegram usernames only of members who signed in with Telegram (the username comes from Telegram itself), and only
 * verified phones. Suspended accounts prove nothing.
 */
export async function memberIdentities(companyId: string, tx: Tx | typeof db = db): Promise<Identities> {
  const rows = await tx
    .select({
      telegramId: users.telegramId,
      telegramUsername: users.telegramUsername,
      phone: users.phone,
      phoneVerifiedAt: users.phoneVerifiedAt,
    })
    .from(companyMembers)
    .innerJoin(users, eq(users.id, companyMembers.userId))
    .where(and(eq(companyMembers.companyId, companyId), eq(users.status, "active")));
  const telegram = new Set<string>();
  const phones = new Set<string>();
  for (const r of rows) {
    const handle = r.telegramId != null && r.telegramUsername ? telegramHandle(r.telegramUsername) : null;
    if (handle) telegram.add(handle);
    if (r.phone && r.phoneVerifiedAt) phones.add(r.phone);
  }
  return { telegram, phones };
}

/** Which proof one of these ways to apply gives, Telegram first. Email, links and forms never prove anything. */
export function claimProof(methods: ApplyMethod[], ids: Identities): ClaimProof | null {
  if (methods.some((m) => m.type === "telegram" && ids.telegram.has(telegramHandle(m.value) ?? ""))) return "telegram";
  if (methods.some((m) => m.type === "phone" && ids.phones.has(normalizePhone(m.value) ?? ""))) return "phone";
  return null;
}

/**
 * A collected vacancy a company may take over: active and public (no candidate's private copy, no manual source), with
 * at least one listing from a channel or HeadHunter, in the company's market, not out of date, not hidden by warning
 * signs or reports (what the feed hides must not come back as a verified employer's), and not anyone's already.
 */
function claimableWhere(company: Company): SQL {
  return and(
    eq(vacancies.status, "active"),
    isNull(vacancies.companyId),
    isNull(vacancies.ownerUserId),
    eq(vacancies.market, company.market),
    publicVacancy(),
    sql`exists (select 1 from vacancy_listings vl join listings l on l.id = vl.listing_id join sources s on s.id = l.source_id
      where vl.vacancy_id = ${vacancies.id} and s.kind <> 'manual')`,
    sql`(${vacancies.expiresAt} is null or ${vacancies.expiresAt} > now())`,
    sql`(${vacancies.deadline} is null or ${vacancies.deadline} > now())`,
    sql`not exists (select 1 from jsonb_array_elements(${vacancies.flags}) flag where flag->>'severity' = 'danger')`,
    sql`${vacancies.scamScore} < ${SCAM_HIDE_THRESHOLD}`,
    sql`not exists (select 1 from jsonb_array_elements(${vacancies.applyMethods}) m where m->>'type' = 'platform')`,
  )!;
}

/** The database's first pass over contacts: a username or the last nine digits of a phone. `claimProof` decides. */
function contactPrefilter(ids: Identities): SQL | null {
  const list = (values: string[]) =>
    sql.join(
      values.map((v) => sql`${v}`),
      sql`, `,
    );
  const parts: SQL[] = [];
  if (ids.telegram.size) {
    parts.push(
      sql`(m->>'type' = 'telegram' and lower(regexp_replace(m->>'value', ${TELEGRAM_PREFIX}, '', 'i')) in (${list([...ids.telegram])}))`,
    );
  }
  if (ids.phones.size) {
    const tails = [...ids.phones].map((p) => p.slice(-9));
    parts.push(sql`(m->>'type' = 'phone' and right(regexp_replace(m->>'value', '[^0-9]', '', 'g'), 9) in (${list(tails)}))`);
  }
  if (!parts.length) return null;
  return sql`exists (select 1 from jsonb_array_elements(${vacancies.applyMethods}) m where ${sql.join(parts, sql` or `)})`;
}

/**
 * The vacancies (of these) whose every linked post names a member's Telegram username or phone in its own text, so a
 * copy someone else posted, merged into the vacancy, cannot lend it their contact.
 */
export async function provenByEveryPost(vacancyIds: string[], ids: Identities, tx: Tx | typeof db = db): Promise<Set<string>> {
  if (!vacancyIds.length) return new Set();
  const rows = await tx.execute<{ vacancyId: string; rawText: string }>(sql`
    select vl.vacancy_id as "vacancyId", l.raw_text as "rawText"
    from vacancy_listings vl join listings l on l.id = vl.listing_id
    where vl.vacancy_id in (${sql.join(
      vacancyIds.map((id) => sql`${id}::uuid`),
      sql`, `,
    )})`);
  const proven = new Map<string, boolean>();
  for (const row of rows) {
    const found = extractContacts(row.rawText ?? "");
    const names = found.telegram.some((h) => ids.telegram.has(h.toLowerCase())) || found.phones.some((p) => ids.phones.has(p));
    proven.set(row.vacancyId, (proven.get(row.vacancyId) ?? true) && names);
  }
  return new Set([...proven].filter(([, ok]) => ok).map(([id]) => id));
}

export type Claimable = { vacancy: Vacancy; proof: ClaimProof };

/** Up to 50 collected vacancies the company can prove are its own, newest first. Empty when no member can prove any. */
export async function claimableVacancies(company: Company): Promise<Claimable[]> {
  const ids = await memberIdentities(company.id);
  const contacts = contactPrefilter(ids);
  if (!contacts) return [];
  const rows = await db
    .select()
    .from(vacancies)
    .where(and(claimableWhere(company), contacts))
    .orderBy(desc(vacancies.firstSeenAt), desc(vacancies.id))
    .limit(CLAIMABLE_LIMIT * 2);
  const posts = await provenByEveryPost(
    rows.map((r) => r.id),
    ids,
  );
  const out: Claimable[] = [];
  for (const vacancy of rows) {
    const proof = posts.has(vacancy.id) ? claimProof(vacancy.applyMethods, ids) : null;
    if (proof) out.push({ vacancy, proof });
    if (out.length === CLAIMABLE_LIMIT) break;
  }
  return out;
}

const clip = (list: string[], items: number, chars: number) =>
  list
    .map((s) => s.trim().slice(0, chars))
    .filter(Boolean)
    .slice(0, items);

/** A Tashkent calendar date within the posting window, or null: the vacancy keeps its own deadline either way. */
function contentDeadline(deadline: Date | null, now: Date): string | null {
  if (!deadline || deadline <= now || deadline.getTime() > now.getTime() + DEADLINE_MAX_DAYS * 86_400_000) return null;
  return new Date(deadline.getTime() + 5 * 3_600_000).toISOString().slice(0, 10);
}

/**
 * The posting's content, read from the vacancy as collected: only what the posts said, nothing invented. It may be
 * incomplete (no pay, for example); the vacancy is already live, and the editor shows what to fill in before a change.
 */
export function contentFromVacancy(v: Vacancy, now = new Date()): PostingContent {
  const contacts: Array<{ type: "phone" | "telegram"; value: string }> = [];
  for (const m of v.applyMethods) {
    const value = m.type === "phone" ? normalizePhone(m.value) : m.type === "telegram" ? normalizeTelegram(m.value) : null;
    if (value && !contacts.some((c) => c.value.toLowerCase() === value.toLowerCase())) {
      contacts.push({ type: m.type as "phone" | "telegram", value });
    }
  }
  return {
    title: v.title.trim().slice(0, 120),
    description: v.description.trim().slice(0, 8000),
    responsibilities: clip(v.responsibilities, 20, 300),
    // Split into must-haves and nice-to-haves like a paste (HIRING_PLAN.md H2); the description keeps the full text.
    ...criteriaOf(v.requirements),
    benefits: clip(v.benefits, 20, 300),
    skills: clip(v.skills, 30, 60),
    languagesRequired: clip(v.languagesRequired, 6, 40),
    salaryMin: v.salaryMin,
    salaryMax: v.salaryMin != null && v.salaryMax != null && v.salaryMax < v.salaryMin ? null : v.salaryMax,
    salaryCurrency: v.salaryCurrency,
    salaryPeriod: v.salaryPeriod,
    salaryGross: v.salaryGross,
    salaryNegotiable: v.salaryNegotiable,
    city: v.city,
    locationText: v.locationText?.slice(0, 200) ?? null,
    workFormat: v.workFormat,
    schedule: v.schedule,
    experienceYearsMin: v.experienceYearsMin != null && v.experienceYearsMin <= 50 ? v.experienceYearsMin : null,
    deadline: contentDeadline(v.deadline, now),
    extraContacts: contacts.slice(0, 2),
  };
}

const iso = (d: Date | null) => (d ? d.toISOString() : null);

/** The columns a claim or a later edit changes, to put back on unclaim. */
function snapshot(v: Vacancy): ClaimedFrom["vacancy"] {
  return {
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
    deadline: iso(v.deadline),
    postLanguage: v.postLanguage,
    description: v.description,
    flags: v.flags,
    scamScore: v.scamScore,
    fingerprint: v.fingerprint,
    searchText: v.searchText,
    discoveryText: v.discoveryText,
    extractedBy: v.extractedBy,
    expiresAt: iso(v.expiresAt),
  };
}

export const companyNotVerified = () =>
  new ApiError(403, "company_not_verified", "Only a verified company can claim vacancies. Ask for verification first.");
const notClaimable = () => new ApiError(404, "not_found", "Vacancy not found");

/** The company may claim at all: verified and not suspended (403 otherwise). */
export function refuseUnlessCanClaim(company: Company) {
  if (company.suspendedAt) throw new ApiError(403, "company_suspended", "This company is suspended. Changes are not possible.");
  if (company.verification !== "verified") throw companyNotVerified();
}

/**
 * Claims one vacancy. Everything is checked again under locks (the company, then the vacancy): verification,
 * suspension, that the vacancy is still claimable, the proof as of now, and the live-vacancy limit. A vacancy the
 * company cannot prove, or that is not claimable, is 404 whatever the reason, so ids cannot be probed.
 */
export async function claimVacancy(companyId: string, vacancyId: string, userId: string, now = new Date()): Promise<Posting> {
  const result = await db.transaction(async (tx) => {
    const company = await lockCompany(tx, companyId);
    refuseUnlessCanClaim(company);
    const [vacancy] = await tx
      .select()
      .from(vacancies)
      .where(and(eq(vacancies.id, vacancyId), claimableWhere(company)))
      .for("update");
    if (!vacancy) throw notClaimable();
    const ids = await memberIdentities(company.id, tx);
    const proof = claimProof(vacancy.applyMethods, ids);
    if (!proof || !(await provenByEveryPost([vacancy.id], ids, tx)).has(vacancy.id)) throw notClaimable();
    await checkLimit(tx, company, null);

    const content = contentFromVacancy(vacancy, now);
    const expiresAt = expiryFor(content, now);
    const [posting] = await tx
      .insert(postings)
      .values({
        companyId: company.id,
        createdBy: userId,
        ownerUserId: userId,
        origin: "claimed",
        status: "published",
        content,
        vacancyId: vacancy.id,
        publishedAt: now,
        expiresAt,
        lastConfirmedAt: now,
        claimedFrom: { vacancyId: vacancy.id, proof, vacancy: snapshot(vacancy) },
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    // Same row, so matches, saves and applications stay attached. The platform comes first; nothing else is dropped.
    await tx
      .update(vacancies)
      .set({
        companyId: company.id,
        company: company.name,
        applyMethods: [{ type: "platform", value: posting!.id }, ...vacancy.applyMethods],
        expiresAt,
        lastCheckedAt: now,
      })
      .where(eq(vacancies.id, vacancy.id));
    return { posting: posting!, proof };
  });
  await recordEvent({
    userId,
    actor: "employer",
    type: "company.vacancy_claimed",
    entityType: "company",
    entityId: companyId,
    data: { vacancyId, postingId: result.posting.id, claimProof: result.proof },
  });
  await announceSoon(result.posting.id);
  return result.posting;
}

export type Unclaimed = { posting: Posting; companyId: string; restored: boolean };

/**
 * An admin reverses a claim: the vacancy becomes the collected record it was (company, contacts, text, expiry), the
 * posting closes with `reviewReason = "unclaimed"` and lets go of the vacancy. Applications already delivered stay in
 * the company's inbox: the candidates sent them. A vacancy an admin removed stays removed. Locks the posting, then the
 * vacancy, in the same order as a takedown.
 */
export async function unclaimVacancy(vacancyId: string, now = new Date()): Promise<Unclaimed> {
  return db.transaction(async (tx) => {
    const [posting] = await tx
      .select()
      .from(postings)
      .where(and(eq(postings.vacancyId, vacancyId), eq(postings.origin, "claimed")))
      .for("update");
    const [vacancy] = await tx.select().from(vacancies).where(eq(vacancies.id, vacancyId)).for("update");
    if (!vacancy) throw new ApiError(404, "not_found", "Vacancy not found");
    if (!posting?.claimedFrom || vacancy.companyId !== posting.companyId) {
      throw new ApiError(409, "not_claimed", "No company has claimed this vacancy");
    }
    const was = posting.claimedFrom.vacancy;
    const expiresAt = was.expiresAt ? new Date(was.expiresAt) : null;
    const deadline = was.deadline ? new Date(was.deadline) : null;
    const ranOut = (!!expiresAt && expiresAt <= now) || (!!deadline && deadline <= now);
    const status = vacancy.status === "removed" ? "removed" : ranOut ? "expired" : "active";
    await tx
      .update(vacancies)
      .set({
        ...was,
        deadline,
        expiresAt,
        companyId: null,
        status,
        lastCheckedAt: now,
      })
      .where(eq(vacancies.id, vacancy.id));
    const [closed] = await tx
      .update(postings)
      .set({
        status: "closed",
        closedReason: "other",
        closedAt: now,
        reviewReason: UNCLAIMED,
        vacancyId: null,
        claimedFrom: { ...posting.claimedFrom, unclaimedAt: now.toISOString() },
        updatedAt: now,
      })
      .where(eq(postings.id, posting.id))
      .returning();
    return { posting: closed!, companyId: posting.companyId, restored: status === "active" };
  });
}

export type ClaimRow = {
  postingId: string;
  vacancyId: string;
  title: string;
  proof: ClaimProof;
  claimedAt: string;
  claimedByName: string | null;
  postingStatus: Posting["status"];
  unclaimedAt: string | null;
};

/** Every claim of a company, newest first, for the admin's company detail. */
export async function companyClaims(companyId: string, limit = 50): Promise<ClaimRow[]> {
  const rows = await db
    .select({ posting: postings, claimedByName: sql<string | null>`coalesce(${users.displayName}, ${users.telegramUsername})` })
    .from(postings)
    .leftJoin(users, eq(users.id, postings.createdBy))
    .where(and(eq(postings.companyId, companyId), eq(postings.origin, "claimed")))
    .orderBy(desc(postings.createdAt), desc(postings.id))
    .limit(limit);
  return rows
    .filter((r) => r.posting.claimedFrom)
    .map(({ posting: p, claimedByName }) => ({
      postingId: p.id,
      vacancyId: p.claimedFrom!.vacancyId,
      title: p.content.title ?? p.claimedFrom!.vacancy.title,
      proof: p.claimedFrom!.proof,
      claimedAt: p.createdAt.toISOString(),
      claimedByName,
      postingStatus: p.status,
      unclaimedAt: p.claimedFrom!.unclaimedAt ?? null,
    }));
}
