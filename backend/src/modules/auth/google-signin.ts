/**
 * "Sign in with Google": sign-up and sign-in with a Google account (openid, email, profile — no mailbox access).
 *
 * Accounts are matched by Google's stable account id, never by email alone: email/password accounts do not
 * verify their address, so linking by email would let someone who registered a victim's address first take
 * over the victim's Google sign-in. When an account with that email already exists, the candidate signs in
 * the usual way and links Google in Settings (intent "link").
 */
import { eq } from "drizzle-orm";
import { config } from "../../config.js";
import { db } from "../../db/client.js";
import { users, type Locale } from "../../db/schema.js";
import { randomToken } from "../../lib/crypto.js";
import { keyedHash } from "../../lib/storage.js";
import { authorizationUrl, claimsFromIdToken, exchangeCode, GoogleError, googleConfigured, SIGN_IN_SCOPES } from "../connections/google.js";
import { recordEvent } from "../events/service.js";
import type { User } from "./service.js";

export type GoogleIntent = "sign_in" | "link";

export class GoogleSignInError extends Error {
  constructor(
    readonly code:
      "not_configured" | "invalid_state" | "provider_error" | "no_identity" | "account_exists" | "google_in_use" | "signed_out",
    message: string,
  ) {
    super(message);
  }
}

const verifierFor = (state: string) => keyedHash("pkce-signin", state);

/** Returns Google's consent URL and the state the browser must present again (kept in an httpOnly cookie). */
export function startGoogleSignIn(intent: GoogleIntent): { url: string; cookie: string } {
  if (!googleConfigured()) throw new GoogleSignInError("not_configured", "Google sign-in is not available yet");
  const state = randomToken(24);
  const url = authorizationUrl({
    state,
    verifier: verifierFor(state),
    scopes: SIGN_IN_SCOPES,
    redirectUri: config.GOOGLE_LOGIN_REDIRECT_URL,
    offline: false,
  });
  return { url, cookie: `${state}.${intent}` };
}

function localeFrom(value: string | null): Locale {
  if (value?.startsWith("ru")) return "ru";
  if (value?.startsWith("en")) return "en";
  return "uz";
}

export async function finishGoogleSignIn(args: {
  code: string;
  state: string;
  cookie: string | undefined;
  signedIn: User | null;
}): Promise<{ user: User; created: boolean; intent: GoogleIntent }> {
  if (!googleConfigured()) throw new GoogleSignInError("not_configured", "Google sign-in is not available yet");
  const [expected, intentRaw] = (args.cookie ?? "").split(".");
  // The state must match the one this browser started with (stops login CSRF and replay).
  if (!expected || expected !== args.state) throw new GoogleSignInError("invalid_state", "This sign-in link expired. Please try again.");
  const intent: GoogleIntent = intentRaw === "link" ? "link" : "sign_in";

  let identity;
  try {
    const tokens = await exchangeCode(args.code, verifierFor(args.state), config.GOOGLE_LOGIN_REDIRECT_URL);
    identity = claimsFromIdToken(tokens.idToken);
  } catch (err) {
    if (err instanceof GoogleError) throw new GoogleSignInError("provider_error", err.message);
    throw err;
  }
  if (!identity) throw new GoogleSignInError("no_identity", "Google did not share the account");

  const owner = await db.query.users.findFirst({ where: eq(users.googleSub, identity.sub) });
  if (intent === "link") {
    if (!args.signedIn) throw new GoogleSignInError("signed_out", "Sign in first, then link Google");
    if (owner && owner.id !== args.signedIn.id)
      throw new GoogleSignInError("google_in_use", "This Google account is linked to another profile");
    const emailFree =
      identity.email && !(await db.query.users.findFirst({ where: eq(users.email, identity.email), columns: { id: true } }));
    const [user] = await db
      .update(users)
      .set({ googleSub: identity.sub, ...(!args.signedIn.email && emailFree ? { email: identity.email } : {}), updatedAt: new Date() })
      .where(eq(users.id, args.signedIn.id))
      .returning();
    await recordEvent({ userId: user!.id, actor: "candidate", type: "account.google_linked" });
    return { user: user!, created: false, intent };
  }

  if (owner) {
    await recordEvent({ userId: owner.id, actor: "candidate", type: "auth.login", data: { method: "google" } });
    return { user: owner, created: false, intent };
  }
  if (identity.email && (await db.query.users.findFirst({ where: eq(users.email, identity.email), columns: { id: true } }))) {
    throw new GoogleSignInError("account_exists", "An account with this email exists. Sign in with it, then link Google in Settings.");
  }
  const [user] = await db
    .insert(users)
    .values({
      googleSub: identity.sub,
      email: identity.email,
      // `claimsFromIdToken` returns the email only when Google verified it.
      emailVerifiedAt: identity.email ? new Date() : null,
      displayName: identity.name,
      locale: localeFrom(identity.locale),
    })
    .onConflictDoNothing()
    .returning();
  if (!user)
    throw new GoogleSignInError("account_exists", "An account with this email exists. Sign in with it, then link Google in Settings.");
  await recordEvent({ userId: user.id, actor: "candidate", type: "account.created", data: { method: "google" } });
  return { user, created: true, intent };
}
