/**
 * Google OAuth 2.0 (authorization code with PKCE): "Sign in with Google" (openid, email, profile) and the Gmail
 * connection for sending. For sending, only `gmail.send` is requested (plus `openid email` to know which
 * address is connected): it lets the assistant send from the candidate's mailbox, and it cannot read mail
 * (PLAN.md → Decisions 3 and 4). Both use the same Google client with two redirect URIs.
 */
import { createHash } from "node:crypto";
import { config } from "../../config.js";
import { fetchTrusted } from "../../lib/http.js";

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const SEND_URL = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send";

export const GMAIL_SEND_SCOPE = "https://www.googleapis.com/auth/gmail.send";
export const SEND_SCOPES = ["openid", "email", GMAIL_SEND_SCOPE];
export const SIGN_IN_SCOPES = ["openid", "email", "profile"];

export class GoogleError extends Error {
  constructor(
    readonly status: number | null,
    // invalid_grant: the refresh token was revoked or expired; the candidate must reconnect.
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "GoogleError";
  }
}

export function googleConfigured(): boolean {
  return !!config.GOOGLE_CLIENT_ID && !!config.GOOGLE_CLIENT_SECRET;
}

export function pkceChallenge(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

export function authorizationUrl(opts: {
  state: string;
  verifier: string;
  scopes: string[];
  redirectUri: string;
  // Sending needs a refresh token (to send later without the candidate present); sign-in does not.
  offline: boolean;
  loginHint?: string;
}): string {
  const q = new URLSearchParams({
    client_id: config.GOOGLE_CLIENT_ID,
    redirect_uri: opts.redirectUri,
    response_type: "code",
    scope: opts.scopes.join(" "),
    include_granted_scopes: "false",
    state: opts.state,
    code_challenge: pkceChallenge(opts.verifier),
    code_challenge_method: "S256",
  });
  if (opts.offline) {
    q.set("access_type", "offline");
    // A sending mailbox may differ from the account used to sign in to the platform.
    q.set("prompt", "consent select_account");
  } else {
    q.set("prompt", "select_account");
  }
  if (opts.loginHint) q.set("login_hint", opts.loginHint);
  return `${AUTH_URL}?${q.toString()}`;
}

export type TokenSet = { accessToken: string; refreshToken: string | null; expiresIn: number; scopes: string[]; idToken: string | null };

async function tokenRequest(params: Record<string, string>): Promise<TokenSet> {
  const res = await fetchTrusted(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams({ client_id: config.GOOGLE_CLIENT_ID, client_secret: config.GOOGLE_CLIENT_SECRET, ...params }).toString(),
    timeoutMs: 15_000,
  });
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(res.body.toString("utf8"));
  } catch {
    // handled below
  }
  if (res.status !== 200 || typeof json.access_token !== "string") {
    const code = typeof json.error === "string" ? json.error : `http_${res.status}`;
    throw new GoogleError(res.status, code, `Google token request failed: ${code}`);
  }
  return {
    accessToken: json.access_token,
    refreshToken: typeof json.refresh_token === "string" ? json.refresh_token : null,
    expiresIn: typeof json.expires_in === "number" ? json.expires_in : 3600,
    scopes: typeof json.scope === "string" ? json.scope.split(" ") : [],
    idToken: typeof json.id_token === "string" ? json.id_token : null,
  };
}

export function exchangeCode(code: string, verifier: string, redirectUri: string): Promise<TokenSet> {
  return tokenRequest({ grant_type: "authorization_code", code, redirect_uri: redirectUri, code_verifier: verifier });
}

export function refreshAccessToken(refreshToken: string): Promise<TokenSet> {
  return tokenRequest({ grant_type: "refresh_token", refresh_token: refreshToken });
}

export async function revokeToken(token: string): Promise<void> {
  await fetchTrusted(REVOKE_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ token }).toString(),
    timeoutMs: 10_000,
  });
}

/**
 * The email address in an ID token received directly from Google's token endpoint over TLS. Google's docs allow
 * skipping signature checks in that case, because the token did not pass through anyone else.
 */
export function emailFromIdToken(idToken: string | null): string | null {
  return claimsFromIdToken(idToken)?.email ?? null;
}

export type GoogleIdentity = { sub: string; email: string | null; name: string | null; locale: string | null };

/** The Google account behind an ID token from the token endpoint; the email only when Google verified it. */
export function claimsFromIdToken(idToken: string | null): GoogleIdentity | null {
  if (!idToken) return null;
  try {
    const p = JSON.parse(Buffer.from(idToken.split(".")[1] ?? "", "base64url").toString("utf8")) as Record<string, unknown>;
    if (typeof p.sub !== "string" || !p.sub) return null;
    // Issued by Google for this client only (Google always sets both claims).
    if (p.aud !== config.GOOGLE_CLIENT_ID) return null;
    if (p.iss !== "https://accounts.google.com" && p.iss !== "accounts.google.com") return null;
    const verified = p.email_verified === true || p.email_verified === "true";
    return {
      sub: p.sub,
      email: typeof p.email === "string" && verified ? p.email.toLowerCase() : null,
      name: typeof p.name === "string" ? p.name : null,
      locale: typeof p.locale === "string" ? p.locale : null,
    };
  } catch {
    return null;
  }
}

export type GmailSendResult =
  | { ok: true; id: string }
  // ambiguous: the request may have reached Gmail (timeout, dropped connection, server error), so it may have been sent.
  | { ok: false; status: number | null; reason: string; ambiguous: boolean };

/** Sends a raw MIME message. Never throws: the caller decides what a failure means. */
export async function gmailSend(accessToken: string, mime: string): Promise<GmailSendResult> {
  try {
    const res = await fetchTrusted(SEND_URL, {
      method: "POST",
      headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ raw: Buffer.from(mime, "utf8").toString("base64url") }),
      timeoutMs: 30_000,
    });
    const json = (() => {
      try {
        return JSON.parse(res.body.toString("utf8")) as Record<string, unknown>;
      } catch {
        return {};
      }
    })();
    if (res.status === 200 && typeof json.id === "string") return { ok: true, id: json.id };
    const error = json.error as { status?: string; errors?: Array<{ reason?: string }> } | undefined;
    const reason = error?.errors?.[0]?.reason ?? error?.status ?? `http_${res.status}`;
    return { ok: false, status: res.status, reason, ambiguous: res.status >= 500 };
  } catch (err) {
    // Connection refused or DNS failure: nothing reached Gmail. Anything else may have.
    const code = (err as { cause?: { code?: string } }).cause?.code;
    const unreachable = code === "ECONNREFUSED" || code === "ENOTFOUND" || code === "EAI_AGAIN";
    return { ok: false, status: null, reason: unreachable ? "unreachable" : "timeout_or_network", ambiguous: !unreachable };
  }
}
