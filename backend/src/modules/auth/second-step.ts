/**
 * Admin second step (LAUNCH_PLAN.md L3, F6): an admin account needs a code from an authenticator app, once per
 * session, before any admin endpoint answers. Set up once with a QR code; 10 single-use backup codes cover a lost
 * phone; `pnpm admin:second-step-reset <email>` on the server is the last resort.
 *
 * The secret is stored sealed with the server key; backup codes only as keyed hashes. A code's 30-second step can be
 * used once, and wrong codes count toward a lock (5 in 15 minutes per account), checked under the account's row lock.
 * Setup needs a recent sign-in and is confirmed only by the session that started it.
 */
import { randomBytes } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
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
/** Setting the app up needs a sign-in this recent, so an old stolen session cannot enrol its own app. */
export const SETUP_SIGN_IN_WINDOW_MS = 15 * 60_000;

export class SecondStepError extends Error {
  constructor(
    readonly code: "already_enabled" | "not_started" | "invalid_code" | "too_many_attempts" | "sign_in_again",
    message: string,
  ) {
    super(message);
  }
}

/** The session asking: who, which session, when it signed in, and whether it passed the second step. */
export type SessionAuth = { user: User; sessionId: string; signedInAt: Date; secondStep: boolean };

export type SecondStepStatus = { required: boolean; enabled: boolean; verified: boolean; recentSignIn: boolean };

const isRecent = (auth: SessionAuth, now: Date) => now.getTime() - auth.signedInAt.getTime() <= SETUP_SIGN_IN_WINDOW_MS;

export function secondStepStatus(auth: SessionAuth, now = new Date()): SecondStepStatus {
  return {
    required: config.ADMIN_SECOND_STEP && auth.user.role === "admin",
    enabled: Boolean(auth.user.totpEnabledAt),
    verified: auth.secondStep,
    recentSignIn: isRecent(auth, now),
  };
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

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Checked<T> = { ok: T } | { failed: true };

/**
 * Runs one code check for this account while holding its row lock, so checks of the same account run one after the
 * other and the failure count read here cannot be passed by guesses sent in parallel. A wrong code is counted inside
 * the lock and reported after the transaction commits.
 */
async function withAccountLock<T>(userId: string, check: (tx: Tx, row: User) => Promise<Checked<T>>): Promise<T> {
  const keyHash = sha256(`second-step:${userId}`);
  const result = await db.transaction(async (tx) => {
    const [row] = await tx.select().from(users).where(eq(users.id, userId)).for("update");
    if (!row) throw new SecondStepError("not_started", "Set up the authenticator app first");
    const since = new Date(Date.now() - FAILED_WINDOW_MS);
    const failures = await tx.$count(authFailures, and(eq(authFailures.keyHash, keyHash), gt(authFailures.createdAt, since)));
    if (failures >= MAX_FAILED) throw new SecondStepError("too_many_attempts", "Too many wrong codes. Try again in 15 minutes.");
    const checked = await check(tx, row);
    if ("failed" in checked) await tx.insert(authFailures).values({ keyHash });
    else await tx.delete(authFailures).where(eq(authFailures.keyHash, keyHash));
    return checked;
  });
  if ("failed" in result) {
    await recordEvent({ userId, actor: "system", type: "admin.second_step_failed" });
    throw new SecondStepError("invalid_code", "The code is not right. Use the current code from your authenticator app.");
  }
  return result.ok;
}

async function markSession(tx: Tx, sessionId: string, now: Date): Promise<void> {
  await tx.update(sessions).set({ secondStepAt: now }).where(eq(sessions.id, sessionId));
}

/** Starts (or restarts) setup in this session: a new secret, shown once as a QR code and a setup key. */
export async function beginSecondStepSetup(auth: SessionAuth, now = new Date()): Promise<{ secret: string; uri: string }> {
  if (auth.user.totpEnabledAt) throw new SecondStepError("already_enabled", "The authenticator app is already set up");
  if (!isRecent(auth, now)) throw new SecondStepError("sign_in_again", "Sign in again to set up the authenticator app");
  const secret = newTotpSecret();
  const [started] = await db
    .update(users)
    .set({ totpSecret: seal(secret), totpLastStep: null, totpSetupSessionId: auth.sessionId })
    .where(and(eq(users.id, auth.user.id), isNull(users.totpEnabledAt)))
    .returning({ id: users.id });
  if (!started) throw new SecondStepError("already_enabled", "The authenticator app is already set up");
  return { secret, uri: totpUri(secret, config.APP_NAME, auth.user.email ?? "admin") };
}

/** Confirms setup with a first code from the session that started it; returns the backup codes (shown once). */
export async function enableSecondStep(auth: SessionAuth, code: string, now = new Date()): Promise<{ backupCodes: string[] }> {
  if (!isRecent(auth, now)) throw new SecondStepError("sign_in_again", "Sign in again to set up the authenticator app");
  const backupCodes = await withAccountLock<string[]>(auth.user.id, async (tx, row) => {
    if (row.totpEnabledAt) throw new SecondStepError("already_enabled", "The authenticator app is already set up");
    if (!row.totpSecret || row.totpSetupSessionId !== auth.sessionId) throw new SecondStepError("not_started", "Start the setup again");
    const step = matchTotp(unseal(row.totpSecret), code, now, null);
    if (step === null) return { failed: true };
    const codes = Array.from({ length: BACKUP_CODE_COUNT }, () => {
      const raw = base32Encode(randomBytes(5)); // 8 characters, 40 bits
      return `${raw.slice(0, 4)}-${raw.slice(4)}`;
    });
    await tx
      .update(users)
      .set({
        totpEnabledAt: now,
        totpLastStep: step,
        totpSetupSessionId: null,
        totpBackupCodes: codes.map((c) => backupHash(normalizeBackup(c))),
      })
      .where(eq(users.id, row.id));
    await markSession(tx, auth.sessionId, now);
    return { ok: codes };
  });
  await recordEvent({ userId: auth.user.id, actor: "candidate", type: "admin.second_step_enabled" });
  return { backupCodes };
}

/** Verifies this session with a code from the app or a backup code (each backup code works once). */
export async function verifySecondStep(auth: SessionAuth, code: string, now = new Date()): Promise<{ backupCodesLeft: number | null }> {
  const result = await withAccountLock<{ backupCodesLeft: number | null }>(auth.user.id, async (tx, row) => {
    if (!row.totpEnabledAt || !row.totpSecret) throw new SecondStepError("not_started", "Set up the authenticator app first");
    // The row is locked, so the last used step read here is current: a step works once.
    const step = matchTotp(unseal(row.totpSecret), code, now, row.totpLastStep);
    if (step !== null) {
      await tx.update(users).set({ totpLastStep: step }).where(eq(users.id, row.id));
      await markSession(tx, auth.sessionId, now);
      return { ok: { backupCodesLeft: null } };
    }
    const normalized = normalizeBackup(code);
    const hash = backupHash(normalized);
    if (normalized.length !== 8 || !row.totpBackupCodes?.includes(hash)) return { failed: true };
    const left = row.totpBackupCodes.filter((c) => c !== hash);
    await tx.update(users).set({ totpBackupCodes: left }).where(eq(users.id, row.id));
    await markSession(tx, auth.sessionId, now);
    return { ok: { backupCodesLeft: left.length } };
  });
  await recordEvent({
    userId: auth.user.id,
    actor: "candidate",
    type: "admin.second_step_verified",
    data: result.backupCodesLeft === null ? { with: "app" } : { with: "backup", left: result.backupCodesLeft },
  });
  return result;
}

/** Server-only recovery: removes the authenticator app and ends every session of the account. */
export async function resetSecondStep(userId: string): Promise<void> {
  await db
    .update(users)
    .set({ totpSecret: null, totpEnabledAt: null, totpLastStep: null, totpBackupCodes: null, totpSetupSessionId: null })
    .where(eq(users.id, userId));
  await db.delete(sessions).where(eq(sessions.userId, userId));
  await recordEvent({ userId, actor: "system", type: "admin.second_step_reset" });
}
