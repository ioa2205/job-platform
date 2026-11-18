/**
 * Admin second step (LAUNCH_PLAN.md L3, F6): an admin account needs a code from an authenticator app, once per
 * session, before any admin endpoint answers. Set up once with a QR code; 10 single-use backup codes cover a lost
 * phone; `pnpm admin:second-step-reset <email>` on the server is the last resort.
 *
 * The secret is stored sealed with the server key; backup codes only as keyed hashes. A code's 30-second step can be
 * used once, and wrong codes count toward a lock (5 in 15 minutes per account).
 */
import { randomBytes } from "node:crypto";
import { and, eq, gt, isNull, lt, or, sql } from "drizzle-orm";
import { config } from "../../config.js";
import { db } from "../../db/client.js";
import { authFailures, sessions, users } from "../../db/schema.js";
import { seal, unseal } from "../../lib/credentials.js";
import { sha256 } from "../../lib/crypto.js";
import { keyedHash } from "../../lib/storage.js";
import { base32Encode, matchTotp, newTotpSecret, totpUri } from "../../lib/totp.js";
import { recordEvent } from "../events/service.js";
import type { User } from "./service.js";

export const BACKUP_CODE_COUNT = 10;
const MAX_FAILED = 5;
const FAILED_WINDOW_MS = 15 * 60_000;

export class SecondStepError extends Error {
  constructor(
    readonly code: "already_enabled" | "not_started" | "invalid_code" | "too_many_attempts",
    message: string,
  ) {
    super(message);
  }
}

export type SecondStepStatus = { required: boolean; enabled: boolean; verified: boolean };

/** Whether this session may use admin endpoints. */
export function secondStepSatisfied(user: User, sessionVerified: boolean): boolean {
  return !config.ADMIN_SECOND_STEP || (Boolean(user.totpEnabledAt) && sessionVerified);
}

export function secondStepStatus(user: User, sessionVerified: boolean): SecondStepStatus {
  return { required: config.ADMIN_SECOND_STEP && user.role === "admin", enabled: Boolean(user.totpEnabledAt), verified: sessionVerified };
}

const backupHash = (code: string) => keyedHash("admin-backup-code", code);
// Base32 has no 0, 1 or 8, so a typed zero, one or eight can only mean O, I or B.
const normalizeBackup = (code: string) =>
  code
    .toUpperCase()
    .replace(/0/g, "O")
    .replace(/1/g, "I")
    .replace(/8/g, "B")
    .replace(/[^A-Z2-7]/g, "");

async function checkLock(userId: string): Promise<string> {
  const keyHash = sha256(`second-step:${userId}`);
  const since = new Date(Date.now() - FAILED_WINDOW_MS);
  const failures = await db.$count(authFailures, and(eq(authFailures.keyHash, keyHash), gt(authFailures.createdAt, since)));
  if (failures >= MAX_FAILED) throw new SecondStepError("too_many_attempts", "Too many wrong codes. Try again in 15 minutes.");
  return keyHash;
}

async function fail(keyHash: string, userId: string): Promise<never> {
  await db.insert(authFailures).values({ keyHash });
  await recordEvent({ userId, actor: "system", type: "admin.second_step_failed" });
  throw new SecondStepError("invalid_code", "The code is not right. Use the current code from your authenticator app.");
}

async function markSession(sessionId: string, now: Date): Promise<void> {
  await db.update(sessions).set({ secondStepAt: now }).where(eq(sessions.id, sessionId));
}

/** Starts (or restarts) setup: a new secret, shown once as a QR code and a setup key. */
export async function beginSecondStepSetup(user: User): Promise<{ secret: string; uri: string }> {
  if (user.totpEnabledAt) throw new SecondStepError("already_enabled", "The authenticator app is already set up");
  const secret = newTotpSecret();
  await db
    .update(users)
    .set({ totpSecret: seal(secret), totpLastStep: null })
    .where(eq(users.id, user.id));
  return { secret, uri: totpUri(secret, config.APP_NAME, user.email ?? "admin") };
}

/** Confirms setup with a first code; returns the backup codes (shown once) and verifies this session. */
export async function enableSecondStep(user: User, sessionId: string, code: string, now = new Date()): Promise<{ backupCodes: string[] }> {
  if (user.totpEnabledAt) throw new SecondStepError("already_enabled", "The authenticator app is already set up");
  if (!user.totpSecret) throw new SecondStepError("not_started", "Start the setup first");
  const keyHash = await checkLock(user.id);
  const step = matchTotp(unseal(user.totpSecret), code, now, null);
  if (step === null) return fail(keyHash, user.id);
  const backupCodes = Array.from({ length: BACKUP_CODE_COUNT }, () => {
    const raw = base32Encode(randomBytes(5)); // 8 characters, 40 bits
    return `${raw.slice(0, 4)}-${raw.slice(4)}`;
  });
  const [done] = await db
    .update(users)
    .set({ totpEnabledAt: now, totpLastStep: step, totpBackupCodes: backupCodes.map((c) => backupHash(normalizeBackup(c))) })
    .where(and(eq(users.id, user.id), isNull(users.totpEnabledAt)))
    .returning({ id: users.id });
  if (!done) throw new SecondStepError("already_enabled", "The authenticator app is already set up");
  await db.delete(authFailures).where(eq(authFailures.keyHash, keyHash));
  await markSession(sessionId, now);
  await recordEvent({ userId: user.id, actor: "candidate", type: "admin.second_step_enabled" });
  return { backupCodes };
}

/** Verifies this session with a code from the app or a backup code (each backup code works once). */
export async function verifySecondStep(
  user: User,
  sessionId: string,
  code: string,
  now = new Date(),
): Promise<{ backupCodesLeft: number | null }> {
  if (!user.totpEnabledAt || !user.totpSecret) throw new SecondStepError("not_started", "Set up the authenticator app first");
  const keyHash = await checkLock(user.id);

  const step = matchTotp(unseal(user.totpSecret), code, now, user.totpLastStep);
  if (step !== null) {
    // Claim the step in one statement, so the same code sent twice at once works only once.
    const [claimed] = await db
      .update(users)
      .set({ totpLastStep: step })
      .where(and(eq(users.id, user.id), or(isNull(users.totpLastStep), lt(users.totpLastStep, step))))
      .returning({ id: users.id });
    if (!claimed) return fail(keyHash, user.id);
    await db.delete(authFailures).where(eq(authFailures.keyHash, keyHash));
    await markSession(sessionId, now);
    await recordEvent({ userId: user.id, actor: "candidate", type: "admin.second_step_verified", data: { with: "app" } });
    return { backupCodesLeft: null };
  }

  const normalized = normalizeBackup(code);
  if (normalized.length === 8) {
    const hash = backupHash(normalized);
    // Remove the code from the list in one statement; only the request that removed it succeeds.
    const [used] = await db
      .update(users)
      .set({ totpBackupCodes: sql`${users.totpBackupCodes} - ${hash}::text` })
      .where(and(eq(users.id, user.id), sql`jsonb_exists(${users.totpBackupCodes}, ${hash})`))
      .returning({ codes: users.totpBackupCodes });
    if (used) {
      await db.delete(authFailures).where(eq(authFailures.keyHash, keyHash));
      await markSession(sessionId, now);
      const left = used.codes?.length ?? 0;
      await recordEvent({ userId: user.id, actor: "candidate", type: "admin.second_step_verified", data: { with: "backup", left } });
      return { backupCodesLeft: left };
    }
  }
  return fail(keyHash, user.id);
}

/** Server-only recovery: removes the authenticator app and ends every session of the account. */
export async function resetSecondStep(userId: string): Promise<void> {
  await db
    .update(users)
    .set({ totpSecret: null, totpEnabledAt: null, totpLastStep: null, totpBackupCodes: null })
    .where(eq(users.id, userId));
  await db.delete(sessions).where(eq(sessions.userId, userId));
  await recordEvent({ userId, actor: "system", type: "admin.second_step_reset" });
}
