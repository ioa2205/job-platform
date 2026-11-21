/**
 * Companies, membership and invites (EMPLOYER_ADMIN_PLAN.md → M1).
 *
 * Employer code only reads companies, company_members, company_invites and the members' display names. Member
 * lists never include sign-in details (email, phone, Telegram) of colleagues.
 */
import { companyFiles, removeFiles } from "./added.js";
import { and, asc, count, eq, gt, inArray, isNull, ne, sql } from "drizzle-orm";
import { config } from "../../config.js";
import { db } from "../../db/client.js";
import {
  companies,
  companyInvites,
  companyMembers,
  events,
  users,
  vacancies,
  type CompanyKind,
  type CompanyRole,
  type CompanySize,
  type WorkingLanguage,
  type Workspace,
} from "../../db/schema.js";
import { ApiError } from "../../http/errors.js";
import { randomToken, sha256 } from "../../lib/crypto.js";
import { canonicalCity } from "../../lib/geo.js";
import { publicUser, type User } from "../auth/service.js";
import { recordEvent } from "../events/service.js";
import { companyNotFound, type Company } from "./access.js";
import { employerSideEnabled } from "./flag.js";
import { workingLanguageFor } from "./assistant/language.js";
import { withdrawFromJobsChannel } from "./jobs-channel.js";
import { imagesOut } from "./brand-images.js";
import { channelOut } from "./company-channel.js";

export const MAX_COMPANIES_PER_USER = 3;
export const MAX_COMPANY_CREATIONS_PER_DAY = 5;
export const MAX_OPEN_INVITES = 10;
export const INVITE_DAYS = 7;

export type CompanySummary = { id: string; name: string; role: CompanyRole; verification: Company["verification"]; suspended: boolean };

/** The caller's companies for `/auth/me` and the company switcher, oldest membership first. Empty while the flag is off. */
export async function companiesFor(user: { id: string; role: string }): Promise<CompanySummary[]> {
  if (!employerSideEnabled(user)) return [];
  const userId = user.id;
  const rows = await db
    .select({ company: companies, role: companyMembers.role })
    .from(companyMembers)
    .innerJoin(companies, eq(companies.id, companyMembers.companyId))
    .where(eq(companyMembers.userId, userId))
    .orderBy(asc(companyMembers.createdAt), asc(companies.name));
  return rows.map(({ company, role }) => summary(company, role));
}

export function summary(company: Company, role: CompanyRole): CompanySummary {
  return { id: company.id, name: company.name, role, verification: company.verification, suspended: !!company.suspendedAt };
}

export function companyView(company: Company, role: CompanyRole) {
  return {
    ...summary(company, role),
    kind: company.kind,
    industry: company.industry,
    size: company.size,
    city: company.city,
    about: company.about,
    website: company.website,
    telegram: company.telegram,
    phone: company.phone,
    market: company.market,
    workingLanguage: company.workingLanguage,
    // Verification state for the company page (M2). The request is the members' own text; the reason is a code.
    verificationRequest: company.verificationRequest
      ? {
          legalName: company.verificationRequest.legalName,
          stir: company.verificationRequest.stir,
          proof: company.verificationRequest.proof,
          requestedAt: company.verificationRequest.requestedAt,
        }
      : null,
    verifiedAt: company.verifiedAt?.toISOString() ?? null,
    reviewReason: company.reviewReason,
    suspendedReason: company.suspendedAt ? company.suspendedReason : null,
    // H11: the public page (verified companies), the logo and photos, and the company's own channel.
    slug: company.verification === "verified" ? company.slug : null,
    images: imagesOut(company),
    telegramChannel: channelOut(company.telegramChannel),
    createdAt: company.createdAt.toISOString(),
    updatedAt: company.updatedAt.toISOString(),
  };
}

// ── Profile ─────────────────────────────────────────────────────────────────

export type ProfileInput = {
  name?: string;
  kind?: CompanyKind;
  industry?: string | null;
  size?: CompanySize | null;
  city?: string | null;
  about?: string | null;
  website?: string | null;
  telegram?: string | null;
  phone?: string | null;
  /** The assistant's language for the team (HIRING_PLAN.md D10). Not an identity field: verification stays. */
  workingLanguage?: WorkingLanguage;
};

/** Stores the city under its canonical name when it is known, otherwise as typed. */
export function normalizeCity(value: string | null | undefined): string | null | undefined {
  if (value === undefined || value === null) return value;
  const trimmed = value.trim();
  return trimmed ? (canonicalCity(trimmed) ?? trimmed) : null;
}

/** Empty strings clear a field; undefined leaves it unchanged. */
function blankToNull<T extends string | null | undefined>(value: T): T | null {
  if (typeof value === "string" && !value.trim()) return null;
  return typeof value === "string" ? (value.trim() as T) : value;
}

function cleanProfile(input: ProfileInput): Partial<typeof companies.$inferInsert> {
  const out: Partial<typeof companies.$inferInsert> = {};
  if (input.name !== undefined) out.name = input.name.trim();
  if (input.kind !== undefined) out.kind = input.kind;
  if (input.industry !== undefined) out.industry = blankToNull(input.industry);
  if (input.size !== undefined) out.size = input.size;
  if (input.city !== undefined) out.city = normalizeCity(input.city);
  if (input.about !== undefined) out.about = blankToNull(input.about);
  if (input.website !== undefined) out.website = blankToNull(input.website);
  if (input.telegram !== undefined) out.telegram = blankToNull(input.telegram);
  if (input.phone !== undefined) out.phone = blankToNull(input.phone);
  if (input.workingLanguage !== undefined) out.workingLanguage = input.workingLanguage;
  return out;
}

export async function createCompany(userId: string, input: ProfileInput & { name: string; kind: CompanyKind }) {
  const [owned] = await db.select({ n: count() }).from(companyMembers).where(eq(companyMembers.userId, userId));
  if ((owned?.n ?? 0) >= MAX_COMPANIES_PER_USER) {
    throw new ApiError(409, "company_limit", `One account can belong to at most ${MAX_COMPANIES_PER_USER} companies`);
  }
  // Counted from history, so deleting a company does not reset the daily allowance.
  const [created] = await db
    .select({ n: count() })
    .from(events)
    .where(and(eq(events.userId, userId), eq(events.type, "company.created"), gt(events.createdAt, new Date(Date.now() - 86_400_000))));
  if ((created?.n ?? 0) >= MAX_COMPANY_CREATIONS_PER_DAY) {
    throw new ApiError(429, "rate_limited", "Too many companies created today. Please try again tomorrow.");
  }
  // The assistant writes in the creator's language until an owner changes it (HIRING_PLAN.md H0).
  const workingLanguage =
    input.workingLanguage ??
    workingLanguageFor((await db.query.users.findFirst({ where: eq(users.id, userId), columns: { locale: true } }))?.locale);
  const company = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(companies)
      .values({ ...cleanProfile(input), name: input.name.trim(), kind: input.kind, workingLanguage, createdBy: userId })
      .returning();
    await tx.insert(companyMembers).values({ companyId: row!.id, userId, role: "owner" });
    await tx.update(users).set({ homeWorkspace: "employer", updatedAt: new Date() }).where(eq(users.id, userId));
    return row!;
  });
  await recordEvent({ userId, actor: "employer", type: "company.created", entityType: "company", entityId: company.id });
  return company;
}

/**
 * The fields a verification vouches for: who the company is and where candidates reach it. Changing one of them
 * on a verified or pending company sets it back to unverified, so the badge never covers details nobody checked.
 */
export const IDENTITY_FIELDS = ["name", "kind", "website", "telegram", "phone"] as const;

export async function updateCompany(userId: string, companyId: string, input: ProfileInput): Promise<Company> {
  const values = cleanProfile(input);
  const result = await db.transaction(async (tx) => {
    // Locked like membership changes, so a verification decision cannot interleave with an identity edit.
    await lockCompany(tx, companyId);
    const [current] = await tx.select().from(companies).where(eq(companies.id, companyId)).limit(1);
    if (!current) throw companyNotFound();
    const changedIdentity = IDENTITY_FIELDS.filter((field) => field in values && values[field] !== current[field]);
    const reset = changedIdentity.length > 0 && (current.verification === "verified" || current.verification === "pending");
    const [row] = await tx
      .update(companies)
      .set({
        ...values,
        ...(reset ? { verification: "unverified" as const, verifiedAt: null, verifiedBy: null } : {}),
        updatedAt: new Date(),
      })
      .where(eq(companies.id, companyId))
      .returning();
    const language = values.workingLanguage && values.workingLanguage !== current.workingLanguage ? values.workingLanguage : null;
    return { row: row!, reset: reset ? { from: current.verification, fields: changedIdentity } : null, language };
  });
  await recordEvent({
    userId,
    actor: "employer",
    type: "company.updated",
    entityType: "company",
    entityId: companyId,
    data: { fields: Object.keys(values).sort() },
  });
  if (result.language) {
    await recordEvent({
      userId,
      actor: "employer",
      type: "company.language_changed",
      entityType: "company",
      entityId: companyId,
      data: { workingLanguage: result.language },
    });
  }
  if (result.reset) {
    // The channel of verified vacancies (M7) must not keep vouching for details nobody checked.
    if (result.reset.from === "verified") await withdrawFromJobsChannel({ companyId });
    await recordEvent({
      userId,
      actor: "employer",
      type: "company.verification_reset",
      entityType: "company",
      entityId: companyId,
      data: { verification: "unverified", status: result.reset.from, fields: [...result.reset.fields] },
    });
  }
  return result.row;
}

// ── Verification (M2) ───────────────────────────────────────────────────────

export const MAX_VERIFICATION_REQUESTS = 3;
export const VERIFICATION_WINDOW_DAYS = 30;

export type VerificationInput = { legalName: string; stir: string; proof: string };

/**
 * An owner asks an admin to verify the company. Allowed from `unverified` and `rejected`, at most three times per
 * company in 30 days (counted from history, so a refusal does not reset it). Admins are told through
 * `notifyAdminsOfReview`, which the caller runs after this returns.
 */
export async function requestVerification(userId: string, companyId: string, input: VerificationInput): Promise<Company> {
  const now = new Date();
  return db.transaction(async (tx) => {
    await lockCompany(tx, companyId);
    const [company] = await tx.select().from(companies).where(eq(companies.id, companyId)).limit(1);
    if (!company) throw companyNotFound();
    // Re-checked under the lock: an admin may have suspended the company after the route's access check.
    if (company.suspendedAt) throw new ApiError(403, "company_suspended", "This company is suspended. Changes are not possible.");
    if (company.verification !== "unverified" && company.verification !== "rejected") {
      throw new ApiError(409, "invalid_transition", "Verification was already requested or granted for this company");
    }
    const [recent] = await tx
      .select({ n: count() })
      .from(events)
      .where(
        and(
          eq(events.type, "company.verification_requested"),
          eq(events.entityId, companyId),
          gt(events.createdAt, new Date(now.getTime() - VERIFICATION_WINDOW_DAYS * 86_400_000)),
        ),
      );
    if ((recent?.n ?? 0) >= MAX_VERIFICATION_REQUESTS) {
      throw new ApiError(429, "rate_limited", "Verification can be requested at most 3 times in 30 days. Please try again later.");
    }
    const [row] = await tx
      .update(companies)
      .set({
        verification: "pending",
        legalName: input.legalName,
        stir: input.stir,
        verificationRequest: { ...input, requestedBy: userId, requestedAt: now.toISOString() },
        reviewReason: null,
        updatedAt: now,
      })
      .where(eq(companies.id, companyId))
      .returning();
    // Inside the transaction: the limit above counts these rows, so they must not be lost.
    await tx.insert(events).values({
      userId,
      actor: "employer",
      type: "company.verification_requested",
      entityType: "company",
      entityId: companyId,
      data: { verification: "pending" },
    });
    return row!;
  });
}

// ── Members ─────────────────────────────────────────────────────────────────

export async function listMembers(companyId: string) {
  const rows = await db
    .select({
      userId: companyMembers.userId,
      displayName: users.displayName,
      role: companyMembers.role,
      joinedAt: companyMembers.createdAt,
    })
    .from(companyMembers)
    .innerJoin(users, eq(users.id, companyMembers.userId))
    .where(eq(companyMembers.companyId, companyId))
    .orderBy(sql`case when ${companyMembers.role} = 'owner' then 0 else 1 end`, asc(companyMembers.createdAt));
  return rows.map((r) => ({ ...r, joinedAt: r.joinedAt.toISOString() }));
}

const lastOwner = () => new ApiError(409, "last_owner", "A company needs at least one owner. Make someone else the owner first.");
const memberNotFound = () => new ApiError(404, "not_found", "Member not found");

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Unused links created by someone who is no longer an owner must not let anyone in, them included. */
async function revokeOpenInvites(tx: Tx, companyId: string, createdBy: string): Promise<void> {
  await tx
    .delete(companyInvites)
    .where(and(eq(companyInvites.companyId, companyId), eq(companyInvites.createdBy, createdBy), isNull(companyInvites.usedAt)));
}

/**
 * H12: someone who leaves no longer owns a vacancy, sits on its team, has applicants assigned or interviews to take;
 * someone who becomes an interviewer no longer owns a vacancy or sits on its team (they no longer decide).
 */
async function releaseMember(tx: Tx, companyId: string, userId: string, leaving: boolean): Promise<void> {
  await tx.execute(
    sql`update postings set owner_user_id = case when owner_user_id = ${userId}::uuid then null else owner_user_id end, team = array_remove(team, ${userId}::uuid), updated_at = now() where company_id = ${companyId} and (owner_user_id = ${userId}::uuid or ${userId}::uuid = any(team))`,
  );
  if (!leaving) return;
  await tx.execute(
    sql`update submissions set assignee_user_id = null where company_id = ${companyId} and assignee_user_id = ${userId}::uuid`,
  );
  await tx.execute(
    sql`update interview_invites set interviewer_ids = array_remove(interviewer_ids, ${userId}::uuid) where ${userId}::uuid = any(interviewer_ids) and submission_id in (select id from submissions where company_id = ${companyId})`,
  );
}

/** Membership changes lock the company row so two owners cannot demote or remove each other at the same time. */
async function lockCompany(tx: Tx, companyId: string) {
  await tx.execute(sql`select id from companies where id = ${companyId} for update`);
}

export async function removeMember(actorId: string, companyId: string, userId: string): Promise<void> {
  await db.transaction(async (tx) => {
    await lockCompany(tx, companyId);
    const [member] = await tx
      .select()
      .from(companyMembers)
      .where(and(eq(companyMembers.companyId, companyId), eq(companyMembers.userId, userId)))
      .limit(1);
    if (!member) throw memberNotFound();
    if (member.role === "owner") {
      const [owners] = await tx
        .select({ n: count() })
        .from(companyMembers)
        .where(and(eq(companyMembers.companyId, companyId), eq(companyMembers.role, "owner")));
      if ((owners?.n ?? 0) <= 1) throw lastOwner();
    }
    await tx.delete(companyMembers).where(eq(companyMembers.id, member.id));
    await revokeOpenInvites(tx, companyId, userId);
    await releaseMember(tx, companyId, userId, true);
  });
  await recordEvent({
    userId: actorId,
    actor: "employer",
    type: "company.member_removed",
    entityType: "company",
    entityId: companyId,
    data: { memberId: userId, self: actorId === userId },
  });
}

export async function changeMemberRole(actorId: string, companyId: string, userId: string, role: CompanyRole): Promise<void> {
  const changed = await db.transaction(async (tx) => {
    await lockCompany(tx, companyId);
    const [member] = await tx
      .select()
      .from(companyMembers)
      .where(and(eq(companyMembers.companyId, companyId), eq(companyMembers.userId, userId)))
      .limit(1);
    if (!member) throw memberNotFound();
    if (member.role === role) return false;
    if (member.role === "owner") {
      const [others] = await tx
        .select({ n: count() })
        .from(companyMembers)
        .where(and(eq(companyMembers.companyId, companyId), eq(companyMembers.role, "owner"), ne(companyMembers.userId, userId)));
      if ((others?.n ?? 0) === 0) throw lastOwner();
    }
    await tx.update(companyMembers).set({ role }).where(eq(companyMembers.id, member.id));
    // Only owners invite; a former owner's unused links stop working with their role.
    if (role !== "owner") await revokeOpenInvites(tx, companyId, userId);
    if (role === "interviewer") await releaseMember(tx, companyId, userId, false);
    return true;
  });
  if (changed) {
    await recordEvent({
      userId: actorId,
      actor: "employer",
      type: "company.member_role_changed",
      entityType: "company",
      entityId: companyId,
      data: { memberId: userId, role },
    });
  }
}

// ── Invites ─────────────────────────────────────────────────────────────────

export async function createInvite(actorId: string, companyId: string, role: CompanyRole) {
  const now = new Date();
  const [open] = await db
    .select({ n: count() })
    .from(companyInvites)
    .where(and(eq(companyInvites.companyId, companyId), isNull(companyInvites.usedAt), gt(companyInvites.expiresAt, now)));
  if ((open?.n ?? 0) >= MAX_OPEN_INVITES) {
    throw new ApiError(409, "invite_limit", `At most ${MAX_OPEN_INVITES} unused invites at a time. Wait for one to be used or expire.`);
  }
  const code = randomToken(24);
  const expiresAt = new Date(now.getTime() + INVITE_DAYS * 86_400_000);
  const [invite] = await db
    .insert(companyInvites)
    .values({ companyId, role, codeHash: sha256(code), createdBy: actorId, expiresAt })
    .returning({ id: companyInvites.id });
  await recordEvent({
    userId: actorId,
    actor: "employer",
    type: "company.invite_created",
    entityType: "company",
    entityId: companyId,
    data: { inviteId: invite!.id, role },
  });
  const url = new URL("/employer/join", config.WEB_APP_URL);
  url.searchParams.set("code", code);
  return { url: url.toString(), expiresAt: expiresAt.toISOString() };
}

const invalidCode = () => new ApiError(400, "invalid_code", "This invite link is wrong, already used or expired. Ask for a new one.");

/** Joins the company behind a valid code. Wrong, used and expired codes all give the same answer. */
export async function acceptInvite(userId: string, code: string): Promise<{ company: Company; role: CompanyRole }> {
  const codeHash = sha256(code);
  const result = await db.transaction(async (tx) => {
    const [invite] = await tx
      .select()
      .from(companyInvites)
      .where(and(eq(companyInvites.codeHash, codeHash), isNull(companyInvites.usedAt), gt(companyInvites.expiresAt, new Date())))
      .for("update")
      .limit(1);
    if (!invite) throw invalidCode();
    // The same lock as membership changes and account deletion, so joining cannot race either of them.
    await lockCompany(tx, invite.companyId);
    const [company] = await tx.select().from(companies).where(eq(companies.id, invite.companyId)).limit(1);
    if (!company) throw invalidCode();
    // Second line of defence next to revocation: the person who made the link must still be an owner.
    const [creator] = invite.createdBy
      ? await tx
          .select({ role: companyMembers.role })
          .from(companyMembers)
          .where(and(eq(companyMembers.companyId, company.id), eq(companyMembers.userId, invite.createdBy)))
          .limit(1)
      : [];
    if (creator?.role !== "owner") throw invalidCode();
    const [existing] = await tx
      .select({ role: companyMembers.role })
      .from(companyMembers)
      .where(and(eq(companyMembers.companyId, company.id), eq(companyMembers.userId, userId)))
      .limit(1);
    // Already a member: keep the code for the colleague it was meant for.
    if (existing) return { company, role: existing.role, joined: false };
    if (company.suspendedAt) throw new ApiError(403, "company_suspended", "This company is suspended. Joining is not possible.");
    await tx.update(companyInvites).set({ usedAt: new Date(), usedBy: userId }).where(eq(companyInvites.id, invite.id));
    await tx.insert(companyMembers).values({ companyId: company.id, userId, role: invite.role });
    await tx.update(users).set({ homeWorkspace: "employer", updatedAt: new Date() }).where(eq(users.id, userId));
    return { company, role: invite.role, joined: true };
  });
  if (result.joined) {
    await recordEvent({
      userId,
      actor: "employer",
      type: "company.member_added",
      entityType: "company",
      entityId: result.company.id,
      data: { memberId: userId, role: result.role, via: "invite" },
    });
  }
  return { company: result.company, role: result.role };
}

// ── Workspace and account lifecycle ─────────────────────────────────────────

export async function setWorkspace(userId: string, workspace: Workspace): Promise<void> {
  await db.update(users).set({ homeWorkspace: workspace, updatedAt: new Date() }).where(eq(users.id, userId));
}

/**
 * Before an account is deleted: the companies it is the only owner of while others are members (deletion is
 * refused), and the companies it is the only member of (deleted with it). Applies whatever EMPLOYER_SIDE says.
 * With a transaction, the companies are locked first, like every membership change, so nobody can join or
 * leave between this answer and the deletion.
 */
export async function companiesBlockingDeletion(userId: string, tx?: Tx): Promise<{ blocked: string[]; soleMember: string[] }> {
  const run = tx ?? db;
  const memberIn = async () =>
    run
      .select({ companyId: companyMembers.companyId, role: companyMembers.role })
      .from(companyMembers)
      .where(eq(companyMembers.userId, userId));
  let memberships = await memberIn();
  if (!memberships.length) return { blocked: [], soleMember: [] };
  if (tx) {
    // Sorted ids give every transaction the same lock order. Re-read after waiting for the locks.
    const ids = [...new Set(memberships.map((m) => m.companyId))].sort();
    const list = sql.join(
      ids.map((id) => sql`${id}`),
      sql`, `,
    );
    await tx.execute(sql`select id from companies where id in (${list}) order by id for update`);
    memberships = await memberIn();
    if (!memberships.length) return { blocked: [], soleMember: [] };
  }
  const ids = memberships.map((m) => m.companyId);
  const others = await run
    .select({
      companyId: companyMembers.companyId,
      members: count(),
      owners: sql<number>`count(*) filter (where ${companyMembers.role} = 'owner')`.mapWith(Number),
    })
    .from(companyMembers)
    .where(and(inArray(companyMembers.companyId, ids), ne(companyMembers.userId, userId)))
    .groupBy(companyMembers.companyId);
  const byCompany = new Map(others.map((o) => [o.companyId, o]));
  const blocked: string[] = [];
  const soleMember: string[] = [];
  for (const m of memberships) {
    const rest = byCompany.get(m.companyId);
    if (!rest) soleMember.push(m.companyId);
    else if (m.role === "owner" && rest.owners === 0) blocked.push(m.companyId);
  }
  return { blocked, soleMember };
}

export const companyOwnerError = (blocked: string[]) =>
  new ApiError(409, "company_owner", "Make someone else the owner of your company first", { companies: blocked });

/**
 * Deletes the account and the companies it was the only member of, in one transaction that holds the company
 * locks while it re-checks ownership. Returns the deleted user's photo reference for file cleanup.
 */
export async function deleteAccountWithCompanies(userId: string): Promise<{ avatar: User["avatar"]; files: string[] } | null> {
  const result = await db.transaction(async (tx) => {
    const { blocked, soleMember } = await companiesBlockingDeletion(userId, tx);
    if (blocked.length) throw companyOwnerError(blocked);
    let files: string[] = [];
    if (soleMember.length) {
      // H6: the CVs the company added leave storage with it; their keys are read before the rows go.
      files = await companyFiles(soleMember, tx);
      // Deleting a company would leave its vacancies without one, which reads as a collected vacancy: remove them first.
      await tx.update(vacancies).set({ status: "removed" }).where(inArray(vacancies.companyId, soleMember));
      await tx.delete(companies).where(inArray(companies.id, soleMember));
    }
    const [deleted] = await tx.delete(users).where(eq(users.id, userId)).returning({ avatar: users.avatar });
    return deleted ? { avatar: deleted.avatar, files } : null;
  });
  // After the commit: a file is never removed for a deletion that was rolled back.
  if (result?.files.length) await removeFiles(result.files);
  return result;
}

/** The caller's companies (profile and role) for the account export. */
export async function companiesForExport(userId: string) {
  const rows = await db
    .select({ company: companies, role: companyMembers.role, joinedAt: companyMembers.createdAt })
    .from(companyMembers)
    .innerJoin(companies, eq(companies.id, companyMembers.companyId))
    .where(eq(companyMembers.userId, userId));
  return rows.map(({ company, role, joinedAt }) => ({ ...companyView(company, role), joinedAt: joinedAt.toISOString() }));
}

/**
 * The account with its company memberships, for every response that returns the signed-in user (clients store it
 * as "me"). Memberships are loaded per response, never per request in the session lookup.
 */
export async function accountOut(user: User) {
  return publicUser(user, await companiesFor(user));
}
