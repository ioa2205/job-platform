/**
 * The candidate's connected mailboxes. Connecting uses OAuth with a single-use state bound to the signed-in
 * candidate and a PKCE verifier derived on the server, so a code intercepted on the way back is useless.
 * Access tokens are refreshed shortly before they expire; a refused refresh marks the account
 * "needs_reconnect" and tells the candidate once.
 */
import { and, eq } from "drizzle-orm";
import { config } from "../../config.js";
import { db } from "../../db/client.js";
import { connectedAccounts } from "../../db/schema.js";
import { seal, unseal } from "../../lib/credentials.js";
import { keyedHash } from "../../lib/storage.js";
import { logger } from "../../logger.js";
import { AuthError, consumeOneTimeCode, createOneTimeCode } from "../auth/service.js";
import { recordEvent } from "../events/service.js";
import { notify } from "../notifications/service.js";
import {
  authorizationUrl,
  emailFromIdToken,
  exchangeCode,
  GMAIL_SEND_SCOPE,
  GoogleError,
  googleConfigured,
  refreshAccessToken,
  revokeToken,
  SEND_SCOPES,
} from "./google.js";

export type ConnectedAccount = typeof connectedAccounts.$inferSelect;

export class ConnectionError extends Error {
  constructor(
    readonly code: "not_configured" | "invalid_state" | "scope_denied" | "no_refresh_token" | "no_email" | "provider_error",
    message: string,
  ) {
    super(message);
  }
}

const verifierFor = (state: string) => keyedHash("pkce", state);

export async function startGoogleConnect(userId: string, loginHint?: string): Promise<string> {
  if (!googleConfigured()) throw new ConnectionError("not_configured", "Gmail connection is not available yet");
  const state = await createOneTimeCode(userId, "oauth_google", 10);
  return authorizationUrl({
    state,
    verifier: verifierFor(state),
    scopes: SEND_SCOPES,
    redirectUri: config.GOOGLE_REDIRECT_URL,
    offline: true,
    loginHint,
  });
}

export async function finishGoogleConnect(userId: string, code: string, state: string): Promise<ConnectedAccount> {
  if (!googleConfigured()) throw new ConnectionError("not_configured", "Gmail connection is not available yet");
  let owner: string;
  try {
    owner = await consumeOneTimeCode(state, "oauth_google");
  } catch (err) {
    if (err instanceof AuthError) throw new ConnectionError("invalid_state", "This connection link expired. Please try again.");
    throw err;
  }
  // The state was issued to a different signed-in candidate: refuse (login CSRF protection).
  if (owner !== userId) throw new ConnectionError("invalid_state", "This connection link belongs to another session");
  let tokens;
  try {
    tokens = await exchangeCode(code, verifierFor(state), config.GOOGLE_REDIRECT_URL);
  } catch (err) {
    if (err instanceof GoogleError) throw new ConnectionError("provider_error", err.message);
    throw err;
  }
  if (!tokens.scopes.includes(GMAIL_SEND_SCOPE)) {
    await revokeToken(tokens.accessToken).catch(() => undefined);
    throw new ConnectionError("scope_denied", "Sending permission was not granted");
  }
  if (!tokens.refreshToken) throw new ConnectionError("no_refresh_token", "Google did not allow offline access");
  const email = emailFromIdToken(tokens.idToken);
  if (!email) throw new ConnectionError("no_email", "Google did not share the account's email address");

  const values = {
    accountEmail: email,
    scopes: tokens.scopes,
    refreshToken: seal(tokens.refreshToken),
    accessToken: seal(tokens.accessToken),
    accessTokenExpiresAt: new Date(Date.now() + tokens.expiresIn * 1000),
    status: "active" as const,
    connectedAt: new Date(),
  };
  const [row] = await db
    .insert(connectedAccounts)
    .values({ userId, provider: "google", ...values })
    .onConflictDoUpdate({ target: [connectedAccounts.userId, connectedAccounts.provider], set: values })
    .returning();
  await recordEvent({ userId, actor: "candidate", type: "connection.added", data: { provider: "google", scopes: tokens.scopes } });
  return row!;
}

export async function listConnections(userId: string): Promise<ConnectedAccount[]> {
  return db.select().from(connectedAccounts).where(eq(connectedAccounts.userId, userId));
}

export async function mailboxStatus(userId: string): Promise<"active" | "needs_reconnect" | null> {
  const row = await db.query.connectedAccounts.findFirst({
    where: and(eq(connectedAccounts.userId, userId), eq(connectedAccounts.provider, "google")),
    columns: { status: true },
  });
  return row?.status ?? null;
}

/** A valid Gmail access token for the candidate, refreshed when needed; null when they must reconnect. */
export async function googleAccess(userId: string, now = new Date()): Promise<{ token: string; email: string } | null> {
  const row = await db.query.connectedAccounts.findFirst({
    where: and(eq(connectedAccounts.userId, userId), eq(connectedAccounts.provider, "google")),
  });
  if (!row || row.status !== "active") return null;
  if (row.accessToken && row.accessTokenExpiresAt && row.accessTokenExpiresAt.getTime() - now.getTime() > 60_000) {
    return { token: unseal(row.accessToken), email: row.accountEmail };
  }
  try {
    const tokens = await refreshAccessToken(unseal(row.refreshToken));
    await db
      .update(connectedAccounts)
      .set({
        accessToken: seal(tokens.accessToken),
        accessTokenExpiresAt: new Date(now.getTime() + tokens.expiresIn * 1000),
        ...(tokens.refreshToken ? { refreshToken: seal(tokens.refreshToken) } : {}),
      })
      .where(eq(connectedAccounts.id, row.id));
    return { token: tokens.accessToken, email: row.accountEmail };
  } catch (err) {
    if (err instanceof GoogleError && err.code === "invalid_grant") {
      await markNeedsReconnect(userId, "google");
      return null;
    }
    throw err;
  }
}

export async function markNeedsReconnect(userId: string, provider: "google" | "microsoft"): Promise<void> {
  const updated = await db
    .update(connectedAccounts)
    .set({ status: "needs_reconnect", accessToken: null, accessTokenExpiresAt: null })
    .where(and(eq(connectedAccounts.userId, userId), eq(connectedAccounts.provider, provider), eq(connectedAccounts.status, "active")))
    .returning({ id: connectedAccounts.id });
  if (!updated.length) return;
  await recordEvent({ userId, actor: "system", type: "connection.needs_reconnect", data: { provider } });
  await notify(userId, { kind: "mailbox_disconnected", provider });
}

export async function touchConnection(userId: string, provider: "google" | "microsoft"): Promise<void> {
  await db
    .update(connectedAccounts)
    .set({ lastUsedAt: new Date() })
    .where(and(eq(connectedAccounts.userId, userId), eq(connectedAccounts.provider, provider)));
}

/** Removes the connection and asks the provider to revoke our access (best effort). */
export async function disconnect(userId: string, provider: "google" | "microsoft"): Promise<boolean> {
  const [row] = await db
    .delete(connectedAccounts)
    .where(and(eq(connectedAccounts.userId, userId), eq(connectedAccounts.provider, provider)))
    .returning();
  if (!row) return false;
  if (provider === "google") {
    await revokeToken(unseal(row.refreshToken)).catch((err) => logger.warn({ err: String(err) }, "Could not revoke Google token"));
  }
  await recordEvent({ userId, actor: "candidate", type: "connection.removed", data: { provider } });
  return true;
}
