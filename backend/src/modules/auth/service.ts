/**
 * Accounts, sessions and one-time codes.
 * - Session tokens are random 256-bit values; only their SHA-256 hash is stored.
 * - One-time codes (Telegram linking, sign-in links) are single-use, short-lived and hashed.
 */
import { and, desc, eq, gt, isNull, lt, ne } from "drizzle-orm";
import { config } from "../../config.js";
import { db } from "../../db/client.js";
import {
  answers,
  applications,
  authFailures,
  connectedAccounts,
  documents,
  facts,
  interviews,
  oneTimeCodes,
  preferences,
  sessions,
  users,
  type Locale,
  type OneTimeCodePurpose,
  type SignInMethod,
} from "../../db/schema.js";
import { hashPassword, randomToken, sha256, verifyPassword } from "../../lib/crypto.js";
import { recordEvent } from "../events/service.js";
import type { TelegramUser } from "./telegram.js";
import { employerSideEnabled } from "../employers/flag.js";
import type { CompanySummary } from "../employers/service.js";

export type User = typeof users.$inferSelect;

export class AuthError extends Error {
  constructor(
    readonly code:
      | "invalid_credentials"
      | "email_taken"
      | "weak_password"
      | "invalid_code"
      | "telegram_in_use"
      | "not_found"
      | "too_many_attempts"
      | "reauth_required"
      // An admin suspended the account (EMPLOYER_ADMIN_PLAN.md M4). Every sign-in method ends in createSession.
      | "account_suspended",
    message: string,
  ) {
    super(message);
  }
}

// The most common passwords (short list; the length rule removes most others).
const COMMON = new Set([
  "password123",
  "1234567890",
  "qwertyuiop",
  "123456789a",
  "password1!",
  "iloveyou123",
  "qwerty12345",
  "parol12345",
  "1q2w3e4r5t",
  "0987654321",
  "1111111111",
  "abc1234567",
  "password12",
  "tashkent123",
  "uzbekistan",
]);

export function validatePassword(password: string, email?: string): string | null {
  if (password.length < 10) return "Password must be at least 10 characters";
  if (password.length > 128) return "Password must be at most 128 characters";
  if (COMMON.has(password.toLowerCase())) return "This password is too common";
  if (/^(.)\1+$/.test(password)) return "Password cannot be one repeated character";
  if (email && password.toLowerCase().includes(email.split("@")[0]!.toLowerCase()) && email.split("@")[0]!.length >= 4) {
    return "Password must not contain your email name";
  }
  return null;
}

/**
 * The account as clients see it. Company memberships are loaded by the `/auth/me` handler and passed in; other
 * responses carry none, and clients read `/auth/me` for them.
 */
export function publicUser(u: User, companies: CompanySummary[] = []) {
  return {
    id: u.id,
    email: u.email,
    phone: u.phone,
    displayName: u.displayName,
    avatarUrl: u.avatar ? `/api/v1/auth/me/photo?v=${u.avatar.version}` : null,
    locale: u.locale,
    role: u.role,
    paused: u.paused,
    onboardingStep: u.onboardingStep,
    discoveryReady: u.discoveryReady,
    telegram: u.telegramId ? { linked: true, username: u.telegramUsername } : { linked: false, username: null },
    google: { linked: !!u.googleSub },
    hasPassword: !!u.passwordHash,
    homeWorkspace: employerSideEnabled(u) && u.homeWorkspace === "employer" ? ("employer" as const) : ("candidate" as const),
    companies: employerSideEnabled(u) ? companies : [],
    createdAt: u.createdAt.toISOString(),
  };
}

// ── Sessions ────────────────────────────────────────────────────────────────

export const accountSuspended = () =>
  new AuthError("account_suspended", "This account is suspended. Contact support if you think this is a mistake.");

export async function createSession(
  userId: string,
  meta: { method: SignInMethod; userAgent?: string | null },
): Promise<{ token: string; expiresAt: Date }> {
  // Every sign-in method (password, Telegram, Google, phone, sign-in links) starts its session here.
  const [account] = await db.select({ status: users.status }).from(users).where(eq(users.id, userId)).limit(1);
  if (account?.status === "suspended") throw accountSuspended();
  const token = randomToken(32);
  const expiresAt = new Date(Date.now() + config.SESSION_TTL_DAYS * 86_400_000);
  await db.insert(sessions).values({
    userId,
    tokenHash: sha256(token),
    expiresAt,
    method: meta.method,
    userAgent: meta.userAgent?.slice(0, 300) || null,
  });
  return { token, expiresAt };
}

/** "Chrome on Android" from a User-Agent header; null when it is not recognized. Stored headers are never shown raw. */
export function describeDevice(userAgent: string | null): string | null {
  if (!userAgent) return null;
  const os = [
    [/Android/, "Android"],
    [/iPhone|iPad|iOS/, "iOS"],
    [/Windows/, "Windows"],
    [/Mac OS X|Macintosh/, "macOS"],
    [/Linux/, "Linux"],
  ].find(([re]) => (re as RegExp).test(userAgent))?.[1] as string | undefined;
  const browser = [
    [/Telegram/i, "Telegram"],
    [/YaBrowser/, "Yandex Browser"],
    [/Edg\//, "Edge"],
    [/OPR\/|Opera/, "Opera"],
    [/Firefox\//, "Firefox"],
    [/Chrome\//, "Chrome"],
    [/Safari\//, "Safari"],
  ].find(([re]) => (re as RegExp).test(userAgent))?.[1] as string | undefined;
  if (!os && !browser) return null;
  return browser && os ? `${browser} on ${os}` : (browser ?? os)!;
}

export async function listSessions(userId: string) {
  return db
    .select({
      id: sessions.id,
      method: sessions.method,
      userAgent: sessions.userAgent,
      createdAt: sessions.createdAt,
      lastUsedAt: sessions.lastUsedAt,
    })
    .from(sessions)
    .where(and(eq(sessions.userId, userId), gt(sessions.expiresAt, new Date())))
    .orderBy(desc(sessions.lastUsedAt));
}

/** Revokes one of the user's own sessions; false when it is not theirs or no longer exists. */
export async function revokeOwnSession(userId: string, sessionId: string): Promise<boolean> {
  const rows = await db
    .delete(sessions)
    .where(and(eq(sessions.id, sessionId), eq(sessions.userId, userId)))
    .returning({ id: sessions.id });
  return rows.length > 0;
}

/** However often it is used, a session ends this long after sign-in; the candidate then signs in again. */
export const MAX_SESSION_AGE_MS = 90 * 86_400_000;

/**
 * Resolves a session token to its user; extends the session when it is more than a day old (sliding expiry),
 * never beyond MAX_SESSION_AGE_MS from sign-in.
 */
export async function userForSession(
  token: string,
): Promise<{ user: User; sessionId: string; signedInAt: Date; secondStep: boolean } | null> {
  if (!token || token.length > 100) return null;
  const now = Date.now();
  const row = await db
    .select({ user: users, session: sessions })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(
      and(
        eq(sessions.tokenHash, sha256(token)),
        // Suspending deletes the sessions; this also covers one created at the same moment.
        eq(users.status, "active"),
        gt(sessions.expiresAt, new Date(now)),
        gt(sessions.createdAt, new Date(now - MAX_SESSION_AGE_MS)),
      ),
    )
    .limit(1);
  const found = row[0];
  if (!found) return null;
  if (now - found.session.lastUsedAt.getTime() > 86_400_000) {
    const hardEnd = found.session.createdAt.getTime() + MAX_SESSION_AGE_MS;
    await db
      .update(sessions)
      .set({ lastUsedAt: new Date(now), expiresAt: new Date(Math.min(now + config.SESSION_TTL_DAYS * 86_400_000, hardEnd)) })
      .where(eq(sessions.id, found.session.id));
  }
  return {
    user: found.user,
    sessionId: found.session.id,
    signedInAt: found.session.createdAt,
    secondStep: found.session.secondStepAt !== null,
  };
}

export async function revokeSession(sessionId: string) {
  await db.delete(sessions).where(eq(sessions.id, sessionId));
}

export async function revokeAllSessions(userId: string, exceptSessionId?: string): Promise<number> {
  const rows = await db
    .delete(sessions)
    .where(and(eq(sessions.userId, userId), exceptSessionId ? ne(sessions.id, exceptSessionId) : undefined))
    .returning({ id: sessions.id });
  return rows.length;
}

export async function purgeExpired() {
  await db.delete(sessions).where(lt(sessions.expiresAt, new Date()));
  await db.delete(oneTimeCodes).where(lt(oneTimeCodes.expiresAt, new Date(Date.now() - 86_400_000)));
  await db.delete(authFailures).where(lt(authFailures.createdAt, new Date(Date.now() - 86_400_000)));
}

// ── Email and password ──────────────────────────────────────────────────────

export async function register(input: { email: string; password: string; displayName?: string; locale: Locale }): Promise<User> {
  const email = input.email.trim().toLowerCase();
  const problem = validatePassword(input.password, email);
  if (problem) throw new AuthError("weak_password", problem);
  const existing = await db.query.users.findFirst({ where: eq(users.email, email) });
  if (existing) throw new AuthError("email_taken", "An account with this email already exists");
  const [user] = await db
    .insert(users)
    .values({
      email,
      passwordHash: await hashPassword(input.password),
      displayName: input.displayName?.trim() || null,
      locale: input.locale,
    })
    .returning();
  await recordEvent({ userId: user!.id, actor: "candidate", type: "account.created", data: { method: "email" } });
  return user!;
}

// Spend the same time whether or not the account exists (no user enumeration by timing).
const DUMMY_HASH = hashPassword("timing-equalizer-not-a-real-password");

export const MAX_FAILED_LOGINS = 10;
const FAILED_LOGIN_WINDOW_MS = 15 * 60_000;

export async function login(emailRaw: string, password: string): Promise<User> {
  const email = emailRaw.trim().toLowerCase();
  // Per-account throttle on top of the per-IP limit; stops slow, distributed guessing.
  const keyHash = sha256(`login:${email}`);
  const since = new Date(Date.now() - FAILED_LOGIN_WINDOW_MS);
  const failures = await db.$count(authFailures, and(eq(authFailures.keyHash, keyHash), gt(authFailures.createdAt, since)));
  if (failures >= MAX_FAILED_LOGINS) {
    throw new AuthError("too_many_attempts", "Too many sign-in attempts. Try again in 15 minutes or sign in with Telegram.");
  }
  const user = await db.query.users.findFirst({ where: eq(users.email, email) });
  const ok = user?.passwordHash
    ? await verifyPassword(password, user.passwordHash)
    : (await verifyPassword(password, await DUMMY_HASH), false);
  if (!user || !ok) {
    await db.insert(authFailures).values({ keyHash });
    if (user) await recordEvent({ userId: user.id, actor: "system", type: "auth.login_failed" });
    throw new AuthError("invalid_credentials", "Email or password is incorrect");
  }
  await db.delete(authFailures).where(eq(authFailures.keyHash, keyHash));
  await recordEvent({ userId: user.id, actor: "candidate", type: "auth.login", data: { method: "password" } });
  return user;
}

/** Accounts without a password prove it is them by having signed in within this window. */
export const REAUTH_WINDOW_MS = 10 * 60_000;

async function requireRecentSignIn(sessionId: string): Promise<void> {
  const session = await db.query.sessions.findFirst({ where: eq(sessions.id, sessionId), columns: { createdAt: true } });
  if (!session || Date.now() - session.createdAt.getTime() > REAUTH_WINDOW_MS) {
    throw new AuthError("reauth_required", "For your safety, sign in again, then retry within 10 minutes");
  }
}

/** Checks a re-entered password with the same failure limit as sign-in, so a session holder cannot guess it. */
async function verifyReenteredPassword(user: User & { passwordHash: string }, password: string | null | undefined, message: string) {
  const keyHash = sha256(`reauth:${user.id}`);
  const since = new Date(Date.now() - FAILED_LOGIN_WINDOW_MS);
  const failures = await db.$count(authFailures, and(eq(authFailures.keyHash, keyHash), gt(authFailures.createdAt, since)));
  if (failures >= MAX_FAILED_LOGINS) throw new AuthError("too_many_attempts", "Too many wrong passwords. Try again in 15 minutes.");
  if (!password || !(await verifyPassword(password, user.passwordHash))) {
    await db.insert(authFailures).values({ keyHash });
    throw new AuthError("invalid_credentials", message);
  }
  await db.delete(authFailures).where(eq(authFailures.keyHash, keyHash));
}

/**
 * Confirms it is the account owner before destructive actions (account deletion): the password when there is one,
 * otherwise a sign-in within the last 10 minutes.
 */
export async function confirmPassword(user: User, password: string | undefined, sessionId: string): Promise<void> {
  if (!user.passwordHash) return requireRecentSignIn(sessionId);
  await verifyReenteredPassword({ ...user, passwordHash: user.passwordHash }, password, "Password is incorrect");
}

export async function changePassword(user: User, current: string | null, next: string, keepSessionId: string) {
  // Adding a first password needs a fresh sign-in: otherwise a stolen session could add a permanent way in.
  if (user.passwordHash)
    await verifyReenteredPassword({ ...user, passwordHash: user.passwordHash }, current, "Current password is incorrect");
  else await requireRecentSignIn(keepSessionId);
  const problem = validatePassword(next, user.email ?? undefined);
  if (problem) throw new AuthError("weak_password", problem);
  await db
    .update(users)
    .set({ passwordHash: await hashPassword(next), updatedAt: new Date() })
    .where(eq(users.id, user.id));
  await revokeAllSessions(user.id, keepSessionId);
  await recordEvent({ userId: user.id, actor: "candidate", type: "auth.password_changed" });
}

// ── Telegram ────────────────────────────────────────────────────────────────

function localeFromTelegram(code: string | undefined): Locale {
  if (code?.startsWith("ru")) return "ru";
  if (code?.startsWith("en")) return "en";
  return "uz";
}

/** Finds or creates the account for a Telegram user (sign-in from the bot or the Mini App). */
export async function userForTelegram(tg: TelegramUser): Promise<User> {
  const existing = await db.query.users.findFirst({ where: eq(users.telegramId, tg.id) });
  if (existing) {
    if (tg.username !== undefined && existing.telegramUsername !== (tg.username ?? null)) {
      await db
        .update(users)
        .set({ telegramUsername: tg.username ?? null })
        .where(eq(users.id, existing.id));
    }
    return existing;
  }
  const displayName = [tg.first_name, tg.last_name].filter(Boolean).join(" ") || null;
  const [user] = await db
    .insert(users)
    .values({ telegramId: tg.id, telegramUsername: tg.username ?? null, displayName, locale: localeFromTelegram(tg.language_code) })
    .onConflictDoNothing({ target: users.telegramId })
    .returning();
  if (!user) return (await db.query.users.findFirst({ where: eq(users.telegramId, tg.id) }))!;
  await recordEvent({ userId: user.id, actor: "candidate", type: "account.created", data: { method: "telegram" } });
  return user;
}

// ── One-time codes ──────────────────────────────────────────────────────────

export async function createOneTimeCode(userId: string, purpose: OneTimeCodePurpose, ttlMinutes: number): Promise<string> {
  const code = randomToken(24);
  await db.insert(oneTimeCodes).values({ userId, purpose, codeHash: sha256(code), expiresAt: new Date(Date.now() + ttlMinutes * 60_000) });
  return code;
}

export async function consumeOneTimeCode(code: string, purpose: OneTimeCodePurpose): Promise<string> {
  if (!code || code.length > 100) throw new AuthError("invalid_code", "This link is invalid or has expired");
  const [row] = await db
    .update(oneTimeCodes)
    .set({ usedAt: new Date() })
    .where(
      and(
        eq(oneTimeCodes.codeHash, sha256(code)),
        eq(oneTimeCodes.purpose, purpose),
        isNull(oneTimeCodes.usedAt),
        gt(oneTimeCodes.expiresAt, new Date()),
      ),
    )
    .returning({ userId: oneTimeCodes.userId });
  if (!row) throw new AuthError("invalid_code", "This link is invalid or has expired");
  return row.userId;
}

/** The account a one-time code belongs to, without using the code up (for a confirmation prompt). */
export async function peekOneTimeCode(code: string, purpose: OneTimeCodePurpose): Promise<User | null> {
  if (!code || code.length > 100) return null;
  const [row] = await db
    .select({ user: users })
    .from(oneTimeCodes)
    .innerJoin(users, eq(users.id, oneTimeCodes.userId))
    .where(
      and(
        eq(oneTimeCodes.codeHash, sha256(code)),
        eq(oneTimeCodes.purpose, purpose),
        isNull(oneTimeCodes.usedAt),
        gt(oneTimeCodes.expiresAt, new Date()),
      ),
    )
    .limit(1);
  return row?.user ?? null;
}

/** "Aziz (a***@gmail.com)": enough for the owner to recognise their profile, without revealing it in full. */
export function describeAccountForConfirmation(u: Pick<User, "displayName" | "email" | "phone">): string {
  const email = u.email ? `${u.email.slice(0, 1)}***@${u.email.split("@")[1] ?? ""}` : null;
  const phone = u.phone ? `${u.phone.slice(0, 4)}•••••${u.phone.slice(-4)}` : null;
  const contact = email ?? phone;
  const name = u.displayName?.trim().slice(0, 60) || null;
  return name && contact ? `${name} (${contact})` : (name ?? contact ?? "—");
}

/** True when an account holds anything the candidate could lose: sign-in methods, profile, documents or history. */
async function holdsAccountData(u: User): Promise<boolean> {
  if (u.email || u.phone || u.googleSub || u.passwordHash) return true;
  const owned = await Promise.all([
    db.select({ id: facts.id }).from(facts).where(eq(facts.userId, u.id)).limit(1),
    db.select({ id: documents.id }).from(documents).where(eq(documents.userId, u.id)).limit(1),
    db.select({ id: applications.id }).from(applications).where(eq(applications.userId, u.id)).limit(1),
    db.select({ id: connectedAccounts.id }).from(connectedAccounts).where(eq(connectedAccounts.userId, u.id)).limit(1),
    db.select({ id: answers.id }).from(answers).where(eq(answers.userId, u.id)).limit(1),
    db.select({ id: preferences.userId }).from(preferences).where(eq(preferences.userId, u.id)).limit(1),
    db.select({ id: interviews.id }).from(interviews).where(eq(interviews.userId, u.id)).limit(1),
  ]);
  return owned.some((rows) => rows.length > 0);
}

/**
 * Links a Telegram account to an existing (web) account.
 * If this Telegram user already has a separate account created from the bot and it holds nothing the candidate
 * could lose, that empty account is removed; otherwise linking is refused to avoid losing data.
 */
export async function linkTelegram(userId: string, tg: TelegramUser): Promise<void> {
  const other = await db.query.users.findFirst({ where: eq(users.telegramId, tg.id) });
  if (other && other.id !== userId) {
    if (await holdsAccountData(other)) throw new AuthError("telegram_in_use", "This Telegram account is already linked to another profile");
    await db.delete(users).where(eq(users.id, other.id));
  }
  await db
    .update(users)
    .set({ telegramId: tg.id, telegramUsername: tg.username ?? null, updatedAt: new Date() })
    .where(eq(users.id, userId));
  await recordEvent({ userId, actor: "candidate", type: "account.telegram_linked" });
}
