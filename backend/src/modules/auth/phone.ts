/**
 * Signing in with a phone number and a 6-digit SMS code (for candidates without Telegram, or who lost it),
 * and adding a verified number to an account. Codes are single-use, hashed with the server key, valid for
 * 5 minutes with 5 attempts; one code per minute and five per hour per number. Starting a sign-in never
 * reveals whether an account exists.
 */
import { randomInt, timingSafeEqual } from "node:crypto";
import { and, desc, eq, gt, isNull, lt, sql } from "drizzle-orm";
import { config } from "../../config.js";
import { db } from "../../db/client.js";
import { phoneCodes, usageMeters, users, type Locale } from "../../db/schema.js";
import { SmsError, smsProvider } from "../../lib/sms.js";
import { keyedHash } from "../../lib/storage.js";
import { normalizePhone } from "../../lib/text.js";
import { logger } from "../../logger.js";
import { recordEvent } from "../events/service.js";
import type { User } from "./service.js";

export const CODE_TTL_MINUTES = 5;
export const RESEND_SECONDS = 60;
const MAX_PER_HOUR = 5;
const MAX_ATTEMPTS = 5;
// Daily caps per number bound how many guesses anyone gets at a 6-digit code (and how many SMS we pay for).
export const MAX_CODES_PER_DAY = 10;
export const MAX_FAILED_PER_DAY = 15;
const DAY_MS = 86_400_000;

/** Wrong codes entered for this number in the last 24 hours, across all its codes. */
async function failedAttemptsToday(phone: string, now: Date): Promise<number> {
  const [row] = await db
    .select({ failed: sql<number>`coalesce(sum(${phoneCodes.attempts}), 0)::int` })
    .from(phoneCodes)
    .where(and(eq(phoneCodes.phone, phone), gt(phoneCodes.createdAt, new Date(now.getTime() - DAY_MS))));
  return row?.failed ?? 0;
}

export class PhoneError extends Error {
  constructor(
    readonly code:
      "sms_unavailable" | "invalid_phone" | "too_soon" | "too_many_codes" | "invalid_code" | "too_many_attempts" | "phone_in_use",
    message: string,
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
  }
}

const hashCode = (phone: string, code: string) => keyedHash("sms", `${phone}:${code}`);

/** +998XXXXXXXXX, or an error. Only Uzbek numbers for now (see backend/README.md → Extending). */
export function parsePhone(raw: string): string {
  const phone = normalizePhone(raw);
  if (!phone) throw new PhoneError("invalid_phone", "Enter an Uzbek mobile number, for example +998 90 123 45 67");
  return phone;
}

export async function startPhoneCode(
  rawPhone: string,
  purpose: "login" | "verify",
  userId: string | null = null,
  now = new Date(),
): Promise<{ resendAfterSeconds: number; expiresInSeconds: number }> {
  const sms = smsProvider();
  if (!sms) throw new PhoneError("sms_unavailable", "Signing in with a phone number is not available yet");
  const phone = parsePhone(rawPhone);
  if (purpose === "verify") {
    const owner = await db.query.users.findFirst({ where: eq(users.phone, phone), columns: { id: true } });
    if (owner && owner.id !== userId) throw new PhoneError("phone_in_use", "This number belongs to another account");
  }
  const today = await db
    .select({ createdAt: phoneCodes.createdAt })
    .from(phoneCodes)
    .where(and(eq(phoneCodes.phone, phone), gt(phoneCodes.createdAt, new Date(now.getTime() - DAY_MS))))
    .orderBy(desc(phoneCodes.createdAt));
  const recent = today.filter((c) => now.getTime() - c.createdAt.getTime() < 3600_000);
  const last = recent[0];
  if (last && now.getTime() - last.createdAt.getTime() < RESEND_SECONDS * 1000) {
    const wait = Math.ceil((RESEND_SECONDS * 1000 - (now.getTime() - last.createdAt.getTime())) / 1000);
    throw new PhoneError("too_soon", `Wait ${wait} seconds before asking for a new code`, wait);
  }
  if (recent.length >= MAX_PER_HOUR) throw new PhoneError("too_many_codes", "Too many codes for this number. Try again in an hour.", 3600);
  if (today.length >= MAX_CODES_PER_DAY || (await failedAttemptsToday(phone, now)) >= MAX_FAILED_PER_DAY) {
    const oldest = today.at(-1)?.createdAt.getTime() ?? now.getTime();
    const wait = Math.max(60, Math.ceil((oldest + DAY_MS - now.getTime()) / 1000));
    throw new PhoneError("too_many_codes", "Too many codes for this number today. Try again tomorrow or sign in another way.", wait);
  }

  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  // A new code replaces older ones.
  await db
    .update(phoneCodes)
    .set({ consumedAt: now })
    .where(and(eq(phoneCodes.phone, phone), eq(phoneCodes.purpose, purpose), isNull(phoneCodes.consumedAt)));
  await db.insert(phoneCodes).values({
    phone,
    purpose,
    userId,
    codeHash: hashCode(phone, code),
    expiresAt: new Date(now.getTime() + CODE_TTL_MINUTES * 60_000),
    createdAt: now,
  });
  let smsOk = false;
  try {
    await sms.send(phone, config.SMS_CODE_TEMPLATE.replace("{code}", code));
    smsOk = true;
  } catch (err) {
    logger.error({ err: err instanceof Error ? err.message : err }, "Could not send SMS code");
    if (err instanceof SmsError) throw new PhoneError("sms_unavailable", "The SMS could not be sent. Try again or sign in with Telegram.");
    throw err;
  } finally {
    await recordSmsUsage({ ok: smsOk, purpose, provider: sms.name, userId, now });
  }
  return { resendAfterSeconds: RESEND_SECONDS, expiresInSeconds: CODE_TTL_MINUTES * 60 };
}

async function recordSmsUsage(input: {
  ok: boolean;
  purpose: "login" | "verify";
  provider: string;
  userId: string | null;
  now: Date;
}): Promise<void> {
  try {
    const unitPriceMicros = config.SMS_PRICE_UZS > 0 ? Math.round(config.SMS_PRICE_UZS * 1_000_000) : null;
    await db.insert(usageMeters).values({
      service: "sms",
      units: 1,
      unitPriceMicros,
      currency: "UZS",
      ok: input.ok,
      userId: input.userId,
      meta: { purpose: input.purpose, provider: input.provider },
      createdAt: input.now,
    });
  } catch (err) {
    logger.error({ err: err instanceof Error ? err.message : err }, "Failed to record SMS usage meter");
  }
}

async function consumeCode(phone: string, code: string, purpose: "login" | "verify", userId: string | null, now: Date): Promise<void> {
  const [row] = await db
    .select()
    .from(phoneCodes)
    .where(
      and(
        eq(phoneCodes.phone, phone),
        eq(phoneCodes.purpose, purpose),
        isNull(phoneCodes.consumedAt),
        gt(phoneCodes.expiresAt, now),
        userId ? eq(phoneCodes.userId, userId) : undefined,
      ),
    )
    .orderBy(desc(phoneCodes.createdAt))
    .limit(1);
  if (!row) throw new PhoneError("invalid_code", "The code is wrong or has expired. Ask for a new one.");
  if ((await failedAttemptsToday(phone, now)) >= MAX_FAILED_PER_DAY) {
    throw new PhoneError("too_many_attempts", "Too many wrong codes for this number today. Try again tomorrow or sign in another way.");
  }
  if (row.attempts >= MAX_ATTEMPTS) throw new PhoneError("too_many_attempts", "Too many wrong codes. Ask for a new one.");
  // Count the try before comparing, in one statement, so guesses sent in parallel cannot all slip under the limit.
  const [tried] = await db
    .update(phoneCodes)
    .set({ attempts: sql`${phoneCodes.attempts} + 1` })
    .where(and(eq(phoneCodes.id, row.id), isNull(phoneCodes.consumedAt), lt(phoneCodes.attempts, MAX_ATTEMPTS)))
    .returning({ id: phoneCodes.id });
  if (!tried) throw new PhoneError("too_many_attempts", "Too many wrong codes. Ask for a new one.");
  const expected = Buffer.from(row.codeHash);
  const given = Buffer.from(hashCode(phone, code.replace(/\D/g, "")));
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
    throw new PhoneError("invalid_code", "The code is wrong or has expired. Ask for a new one.");
  }
  // The right code is not a failed try.
  const [used] = await db
    .update(phoneCodes)
    .set({ consumedAt: now, attempts: sql`${phoneCodes.attempts} - 1` })
    .where(and(eq(phoneCodes.id, row.id), isNull(phoneCodes.consumedAt)))
    .returning({ id: phoneCodes.id });
  if (!used) throw new PhoneError("invalid_code", "The code was already used. Ask for a new one.");
}

/** Signs in with a code; creates the account on first use (sign-up with a phone number). */
export async function signInWithPhone(
  rawPhone: string,
  code: string,
  profile: { displayName?: string; locale?: Locale } = {},
  now = new Date(),
): Promise<{ user: User; created: boolean }> {
  const phone = parsePhone(rawPhone);
  await consumeCode(phone, code, "login", null, now);
  const existing = await db.query.users.findFirst({ where: eq(users.phone, phone) });
  if (existing) {
    await recordEvent({ userId: existing.id, actor: "candidate", type: "auth.login", data: { method: "phone" } });
    return { user: existing, created: false };
  }
  const [user] = await db
    .insert(users)
    .values({ phone, phoneVerifiedAt: now, displayName: profile.displayName?.trim() || null, locale: profile.locale ?? "uz" })
    .onConflictDoNothing({ target: users.phone })
    .returning();
  if (!user) return { user: (await db.query.users.findFirst({ where: eq(users.phone, phone) }))!, created: false };
  await recordEvent({ userId: user.id, actor: "candidate", type: "account.created", data: { method: "phone" } });
  return { user, created: true };
}

/** Adds or changes the signed-in candidate's number after they enter the code sent to it. */
export async function verifyPhoneForUser(userId: string, rawPhone: string, code: string, now = new Date()): Promise<User> {
  const phone = parsePhone(rawPhone);
  await consumeCode(phone, code, "verify", userId, now);
  const owner = await db.query.users.findFirst({ where: eq(users.phone, phone), columns: { id: true } });
  if (owner && owner.id !== userId) throw new PhoneError("phone_in_use", "This number belongs to another account");
  const [user] = await db.update(users).set({ phone, phoneVerifiedAt: now, updatedAt: now }).where(eq(users.id, userId)).returning();
  await recordEvent({ userId, actor: "candidate", type: "account.phone_verified" });
  return user!;
}

export async function purgePhoneCodes(now = new Date()): Promise<void> {
  await db.delete(phoneCodes).where(lt(phoneCodes.createdAt, new Date(now.getTime() - 86_400_000)));
}
