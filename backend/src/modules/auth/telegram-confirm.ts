/**
 * "Confirm in Telegram" sign-in (and sign-up) for the web: the page gets a bot link (shown as a QR code or a
 * button) and a poll token; the candidate presses Start in the bot and confirms; the page's next poll receives
 * the session. Only the page that holds the poll token can collect it, and the bot shows which browser asked,
 * so a forwarded link cannot silently sign someone else in.
 */
import { and, eq, gt, lt } from "drizzle-orm";
import { config } from "../../config.js";
import { db } from "../../db/client.js";
import { loginRequests, users } from "../../db/schema.js";
import { randomToken, sha256 } from "../../lib/crypto.js";
import { recordEvent } from "../events/service.js";
import { describeDevice, type User } from "./service.js";

export const LOGIN_REQUEST_MINUTES = 5;

export class LoginRequestError extends Error {
  constructor(
    readonly code: "telegram_unavailable" | "expired" | "denied" | "invalid",
    message: string,
  ) {
    super(message);
  }
}

export async function startLoginRequest(
  userAgent: string | undefined,
  now = new Date(),
): Promise<{ requestId: string; pollToken: string; url: string; expiresAt: Date }> {
  if (!config.TELEGRAM_BOT_USERNAME || !config.TELEGRAM_BOT_TOKEN) {
    throw new LoginRequestError("telegram_unavailable", "Telegram sign-in is not set up yet");
  }
  const code = randomToken(18);
  const pollToken = randomToken(32);
  const expiresAt = new Date(now.getTime() + LOGIN_REQUEST_MINUTES * 60_000);
  const [row] = await db
    .insert(loginRequests)
    .values({ codeHash: sha256(code), pollTokenHash: sha256(pollToken), userAgent: userAgent?.slice(0, 300) ?? null, expiresAt })
    .returning({ id: loginRequests.id });
  return { requestId: row!.id, pollToken, url: `https://t.me/${config.TELEGRAM_BOT_USERNAME}?start=login_${code}`, expiresAt };
}

/** The bot received /start login_<code>: returns the request and the device to show, if still valid. */
export async function findLoginRequest(code: string, now = new Date()): Promise<{ id: string; device: string | null } | null> {
  if (!code || code.length > 64) return null;
  const row = await db.query.loginRequests.findFirst({
    where: and(eq(loginRequests.codeHash, sha256(code)), eq(loginRequests.status, "pending"), gt(loginRequests.expiresAt, now)),
  });
  return row ? { id: row.id, device: describeDevice(row.userAgent) } : null;
}

/** The candidate pressed Confirm (or "It wasn't me") in the bot. */
export async function answerLoginRequest(requestId: string, user: User, confirm: boolean, now = new Date()): Promise<boolean> {
  const updated = await db
    .update(loginRequests)
    .set({ status: confirm ? "confirmed" : "denied", userId: user.id })
    .where(and(eq(loginRequests.id, requestId), eq(loginRequests.status, "pending"), gt(loginRequests.expiresAt, now)))
    .returning({ id: loginRequests.id });
  if (updated.length) {
    await recordEvent({
      userId: user.id,
      actor: "candidate",
      type: confirm ? "auth.login_confirmed" : "auth.login_denied",
      data: { via: "telegram" },
    });
  }
  return updated.length > 0;
}

/** The web page polls. Returns the user once (the request is then consumed), or "pending". */
export async function pollLoginRequest(requestId: string, pollToken: string, now = new Date()): Promise<User | "pending"> {
  const row = await db.query.loginRequests.findFirst({ where: eq(loginRequests.id, requestId) });
  if (!row || row.pollTokenHash !== sha256(pollToken)) throw new LoginRequestError("invalid", "Unknown sign-in request");
  if (row.status === "denied") throw new LoginRequestError("denied", "The sign-in was declined in Telegram");
  if (row.status === "consumed" || row.expiresAt <= now)
    throw new LoginRequestError("expired", "The sign-in request expired. Start again.");
  if (row.status === "pending") return "pending";
  const [taken] = await db
    .update(loginRequests)
    .set({ status: "consumed" })
    .where(and(eq(loginRequests.id, requestId), eq(loginRequests.status, "confirmed")))
    .returning({ userId: loginRequests.userId });
  if (!taken?.userId) throw new LoginRequestError("expired", "The sign-in request expired. Start again.");
  return (await db.query.users.findFirst({ where: eq(users.id, taken.userId) }))!;
}

export async function purgeLoginRequests(now = new Date()): Promise<void> {
  await db.delete(loginRequests).where(lt(loginRequests.expiresAt, new Date(now.getTime() - 3600_000)));
}
