/**
 * Email codes (LAUNCH_PLAN.md L3): creating an account with an email address the person proved they read, and
 * setting a new password when they forgot it. Same rules as SMS codes: 6 digits, single use, hashed with the server
 * key, 5 tries per code, one code a minute, five an hour and ten a day per address, 15 wrong codes a day per address.
 *
 * Asking for a code never reveals whether an account exists: sign-up for a known address sends a "you already have
 * an account" email instead of a code, and a reset for an unknown address sends nothing. All of them answer the same,
 * count against the same limits, and take the same time, because the email itself goes out after the answer.
 */
import { randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { and, desc, eq, gt, inArray, isNull, lt, sql } from "drizzle-orm";
import { config } from "../../config.js";
import { db } from "../../db/client.js";
import { emailCodes, loginRequests, oneTimeCodes, phoneCodes, usageMeters, users, type Locale } from "../../db/schema.js";
import { t } from "../../i18n.js";
import { composeMail, mailProvider, type MailMessage, type MailProvider } from "../../lib/mail.js";
import { hashPassword } from "../../lib/crypto.js";
import { keyedHash } from "../../lib/storage.js";
import { logger } from "../../logger.js";
import { recordEvent } from "../events/service.js";
import { AuthError, revokeAllSessions, validatePassword, type User } from "./service.js";

export const EMAIL_CODE_TTL_MINUTES = 10;
export const EMAIL_RESEND_SECONDS = 60;
const MAX_PER_HOUR = 5;
export const MAX_EMAIL_CODES_PER_DAY = 10;
export const MAX_EMAIL_FAILED_PER_DAY = 15;
const MAX_ATTEMPTS = 5;
const DAY_MS = 86_400_000;

export type EmailCodePurpose = "signup" | "reset";

export class EmailCodeError extends Error {
  constructor(
    readonly code: "mail_unavailable" | "too_soon" | "too_many_codes" | "invalid_code" | "too_many_attempts",
    message: string,
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
  }
}

export const normalizeEmail = (raw: string) => raw.trim().toLowerCase();

const hashCode = (email: string, purpose: EmailCodePurpose, code: string) => keyedHash("email-code", `${purpose}:${email}:${code}`);

async function failedAttemptsToday(email: string, now: Date): Promise<number> {
  const [row] = await db
    .select({ failed: sql<number>`coalesce(sum(${emailCodes.attempts}), 0)::int` })
    .from(emailCodes)
    .where(and(eq(emailCodes.email, email), gt(emailCodes.createdAt, new Date(now.getTime() - DAY_MS))));
  return row?.failed ?? 0;
}

/** Every email sent to an address counts here, codes or not, so nobody can make us flood an inbox. */
async function checkLimits(email: string, now: Date): Promise<void> {
  const today = await db
    .select({ createdAt: emailCodes.createdAt })
    .from(emailCodes)
    .where(and(eq(emailCodes.email, email), gt(emailCodes.createdAt, new Date(now.getTime() - DAY_MS))))
    .orderBy(desc(emailCodes.createdAt));
  const last = today[0];
  if (last && now.getTime() - last.createdAt.getTime() < EMAIL_RESEND_SECONDS * 1000) {
    const wait = Math.ceil((EMAIL_RESEND_SECONDS * 1000 - (now.getTime() - last.createdAt.getTime())) / 1000);
    throw new EmailCodeError("too_soon", `Wait ${wait} seconds before asking for a new code`, wait);
  }
  const lastHour = today.filter((c) => now.getTime() - c.createdAt.getTime() < 3600_000);
  if (lastHour.length >= MAX_PER_HOUR)
    throw new EmailCodeError("too_many_codes", "Too many codes for this address. Try again in an hour.", 3600);
  if (today.length >= MAX_EMAIL_CODES_PER_DAY || (await failedAttemptsToday(email, now)) >= MAX_EMAIL_FAILED_PER_DAY) {
    const oldest = today.at(-1)?.createdAt.getTime() ?? now.getTime();
    const wait = Math.max(60, Math.ceil((oldest + DAY_MS - now.getTime()) / 1000));
    throw new EmailCodeError("too_many_codes", "Too many codes for this address today. Try again tomorrow.", wait);
  }
}

async function recordEmailUsage(ok: boolean, purpose: string, provider: string, userId: string | null, now: Date): Promise<void> {
  try {
    // No unit price: Gmail SMTP is free; a paid service would add one here, like SMS_PRICE_UZS.
    await db.insert(usageMeters).values({
      service: "email",
      units: 1,
      unitPriceMicros: null,
      currency: "USD",
      ok,
      userId,
      meta: { purpose, provider },
      createdAt: now,
    });
  } catch (err) {
    logger.error({ err: err instanceof Error ? err.message : err }, "Failed to record email usage meter");
  }
}

const inFlight = new Set<Promise<void>>();

/**
 * Sends after the answer, so a real account (an email goes out) and an unknown one (nothing goes out) look the same
 * from outside. A failure is logged and metered; the person asks for a new code after a minute.
 */
function deliver(mail: MailProvider, message: MailMessage, purpose: EmailCodePurpose, userId: string | null, now: Date): void {
  const job = (async () => {
    let ok = false;
    try {
      await mail.send(message);
      ok = true;
    } catch (err) {
      logger.error({ err: err instanceof Error ? err.message : "unknown", purpose }, "Could not send an email code");
    } finally {
      await recordEmailUsage(ok, purpose, mail.name, userId, now);
    }
  })();
  inFlight.add(job);
  void job.finally(() => inFlight.delete(job));
}

/** Waits for emails still being sent (tests, shutdown). */
export async function emailsSettled(): Promise<void> {
  await Promise.all([...inFlight]);
}

/**
 * Sends a sign-up or reset code (or, for sign-up with a known address, a "you already have an account" note).
 * The answer is the same in every case.
 */
export async function startEmailCode(
  rawEmail: string,
  purpose: EmailCodePurpose,
  locale: Locale = "uz",
  now = new Date(),
): Promise<{ resendAfterSeconds: number; expiresInSeconds: number }> {
  const mail = mailProvider();
  if (!mail) throw new EmailCodeError("mail_unavailable", "Email codes are not available yet");
  const email = normalizeEmail(rawEmail);
  await checkLimits(email, now);
  const answer = { resendAfterSeconds: EMAIL_RESEND_SECONDS, expiresInSeconds: EMAIL_CODE_TTL_MINUTES * 60 };

  const account = await db.query.users.findFirst({ where: eq(users.email, email), columns: { id: true, locale: true } });

  // A new code replaces older ones of the same purpose.
  await db
    .update(emailCodes)
    .set({ consumedAt: now })
    .where(and(eq(emailCodes.email, email), eq(emailCodes.purpose, purpose), isNull(emailCodes.consumedAt)));

  const sendsCode = purpose === "signup" ? !account : Boolean(account);
  if (!sendsCode) {
    // Counted like a code, so the limits answer the same for every address, but nothing can be entered for it.
    await db.insert(emailCodes).values({
      email,
      purpose,
      codeHash: hashCode(email, purpose, randomBytes(16).toString("hex")),
      expiresAt: now,
      consumedAt: now,
      createdAt: now,
    });
    if (account) {
      const lang = account.locale;
      const app = config.APP_NAME;
      deliver(
        mail,
        composeMail({
          to: email,
          subject: t(lang, "mail_exists_subject", { app }),
          paragraphs: [t(lang, "mail_exists_body", { app })],
          footer: t(lang, "mail_footer"),
        }),
        purpose,
        account.id,
        now,
      );
    }
    return answer;
  }

  const lang = account?.locale ?? locale;
  const app = config.APP_NAME;
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await db.insert(emailCodes).values({
    email,
    purpose,
    codeHash: hashCode(email, purpose, code),
    expiresAt: new Date(now.getTime() + EMAIL_CODE_TTL_MINUTES * 60_000),
    createdAt: now,
  });
  deliver(
    mail,
    composeMail({
      to: email,
      subject: t(lang, purpose === "signup" ? "mail_signup_subject" : "mail_reset_subject", { app, code }),
      paragraphs: [t(lang, purpose === "signup" ? "mail_signup_body" : "mail_reset_body", { app, minutes: EMAIL_CODE_TTL_MINUTES })],
      code,
      footer: t(lang, "mail_footer"),
    }),
    purpose,
    account?.id ?? null,
    now,
  );
  return answer;
}

async function consumeEmailCode(email: string, purpose: EmailCodePurpose, code: string, now: Date): Promise<void> {
  const [row] = await db
    .select()
    .from(emailCodes)
    .where(and(eq(emailCodes.email, email), eq(emailCodes.purpose, purpose), isNull(emailCodes.consumedAt), gt(emailCodes.expiresAt, now)))
    .orderBy(desc(emailCodes.createdAt))
    .limit(1);
  if (!row) throw new EmailCodeError("invalid_code", "The code is wrong or has expired. Ask for a new one.");
  if ((await failedAttemptsToday(email, now)) >= MAX_EMAIL_FAILED_PER_DAY) {
    throw new EmailCodeError("too_many_attempts", "Too many wrong codes for this address today. Try again tomorrow.");
  }
  if (row.attempts >= MAX_ATTEMPTS) throw new EmailCodeError("too_many_attempts", "Too many wrong codes. Ask for a new one.");
  // Count the try before comparing, in one statement, so guesses sent in parallel cannot all slip under the limit.
  const [tried] = await db
    .update(emailCodes)
    .set({ attempts: sql`${emailCodes.attempts} + 1` })
    .where(and(eq(emailCodes.id, row.id), isNull(emailCodes.consumedAt), lt(emailCodes.attempts, MAX_ATTEMPTS)))
    .returning({ id: emailCodes.id });
  if (!tried) throw new EmailCodeError("too_many_attempts", "Too many wrong codes. Ask for a new one.");
  const expected = Buffer.from(row.codeHash);
  const given = Buffer.from(hashCode(email, purpose, code.replace(/\D/g, "")));
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
    throw new EmailCodeError("invalid_code", "The code is wrong or has expired. Ask for a new one.");
  }
  // The right code is not a failed try.
  const [used] = await db
    .update(emailCodes)
    .set({ consumedAt: now, attempts: sql`${emailCodes.attempts} - 1` })
    .where(and(eq(emailCodes.id, row.id), isNull(emailCodes.consumedAt)))
    .returning({ id: emailCodes.id });
  if (!used) throw new EmailCodeError("invalid_code", "The code was already used. Ask for a new one.");
}

/** Creates an account for an address the person just proved they read. */
export async function signUpWithEmail(
  input: { email: string; code: string; password: string; displayName?: string; locale: Locale },
  now = new Date(),
): Promise<User> {
  const email = normalizeEmail(input.email);
  // Check the password first, so a weak one does not use up the code.
  const problem = validatePassword(input.password, email);
  if (problem) throw new AuthError("weak_password", problem);
  await consumeEmailCode(email, "signup", input.code, now);
  const [user] = await db
    .insert(users)
    .values({
      email,
      emailVerifiedAt: now,
      passwordHash: await hashPassword(input.password),
      displayName: input.displayName?.trim() || null,
      locale: input.locale,
    })
    .onConflictDoNothing({ target: users.email })
    .returning();
  if (!user) throw new AuthError("email_taken", "An account with this email already exists");
  await recordEvent({ userId: user.id, actor: "candidate", type: "account.created", data: { method: "email_code" } });
  return user;
}

export type UnlinkedMethod = "telegram" | "phone" | "google";

/**
 * Sets a new password with a reset code; every other session of the account ends.
 *
 * When this is the first time anyone proved they read the address (an account made with an unconfirmed email), the
 * other sign-in methods are removed: whoever registered the address before its owner could have linked their own
 * Telegram, phone or Google and kept a way in after the reset. The owner links theirs again in Settings.
 */
export async function resetPasswordWithEmail(
  input: { email: string; code: string; password: string },
  now = new Date(),
): Promise<{ user: User; unlinked: UnlinkedMethod[] }> {
  const email = normalizeEmail(input.email);
  const problem = validatePassword(input.password, email);
  if (problem) throw new AuthError("weak_password", problem);
  await consumeEmailCode(email, "reset", input.code, now);
  const passwordHash = await hashPassword(input.password);
  const result = await db.transaction(async (tx) => {
    const [before] = await tx.select().from(users).where(eq(users.email, email)).for("update");
    if (!before) return null;
    const firstProof = !before.emailVerifiedAt;
    const linked: Array<[UnlinkedMethod, unknown]> = [
      ["telegram", before.telegramId],
      ["phone", before.phone],
      ["google", before.googleSub],
    ];
    const unlinked = firstProof ? linked.filter(([, value]) => value).map(([method]) => method) : [];
    const [user] = await tx
      .update(users)
      .set({
        passwordHash,
        emailVerifiedAt: now,
        updatedAt: now,
        ...(firstProof ? { telegramId: null, telegramUsername: null, phone: null, phoneVerifiedAt: null, googleSub: null } : {}),
      })
      .where(eq(users.id, before.id))
      .returning();
    // Ways in that were handed out before the reset stop working too: sign-in links, Telegram sign-ins waiting to be
    // picked up, and phone codes issued for this account.
    await tx
      .update(oneTimeCodes)
      .set({ usedAt: now })
      .where(and(eq(oneTimeCodes.userId, before.id), isNull(oneTimeCodes.usedAt)));
    await tx
      .update(loginRequests)
      .set({ status: "denied" })
      .where(and(eq(loginRequests.userId, before.id), inArray(loginRequests.status, ["pending", "confirmed"])));
    await tx
      .update(phoneCodes)
      .set({ consumedAt: now })
      .where(and(eq(phoneCodes.userId, before.id), isNull(phoneCodes.consumedAt)));
    return { user: user!, unlinked };
  });
  if (!result) throw new EmailCodeError("invalid_code", "The code is wrong or has expired. Ask for a new one.");
  await revokeAllSessions(result.user.id);
  await recordEvent({
    userId: result.user.id,
    actor: "candidate",
    type: "account.password_reset",
    data: { method: "email_code", unlinked: result.unlinked },
  });
  return result;
}

export async function purgeEmailCodes(now = new Date()): Promise<void> {
  await db.delete(emailCodes).where(lt(emailCodes.createdAt, new Date(now.getTime() - DAY_MS)));
}
