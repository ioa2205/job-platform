/**
 * HeadHunter API access: the application token and authorized requests.
 *
 * HH issues one application token per registered app and revokes the previous token whenever a new one is
 * requested (https://api.hh.ru/openapi/redoc#tag/Avtorizaciya-prilozheniya). So the token is requested once
 * from HH_CLIENT_ID / HH_CLIENT_SECRET, stored encrypted, and shared by every process. HH_APP_TOKEN, when set,
 * is used as is. Use a separate HH app per environment, or environments will revoke each other's tokens.
 */
import { sql } from "drizzle-orm";
import { config } from "../../config.js";
import { db } from "../../db/client.js";
import { readCredential, saveCredential, deleteCredential } from "../../lib/credentials.js";
import { fetchTrusted, HttpError } from "../../lib/http.js";
import { logger } from "../../logger.js";

const TOKEN = "hh_app_token";
const API = "https://api.hh.ru";
// HH asks clients not to request application tokens often; this also stops a revoke-and-request loop.
const MIN_TOKEN_INTERVAL_MS = 5 * 60_000;

let memo: string | null = null;
let lastObtainedAt = 0;

export function hhConfigured(): boolean {
  return !!config.HH_APP_TOKEN || (!!config.HH_CLIENT_ID && !!config.HH_CLIENT_SECRET);
}

function baseHeaders(): Record<string, string> {
  // HH requires an app name and contact; HH-User-Agent takes precedence over User-Agent.
  const agent = config.HH_USER_AGENT || `${config.APP_NAME}/0.1`;
  return { "user-agent": agent, "hh-user-agent": agent };
}

async function obtainToken(): Promise<string> {
  if (!config.HH_CLIENT_ID || !config.HH_CLIENT_SECRET) {
    throw new HttpError("HeadHunter is not configured: set HH_CLIENT_ID and HH_CLIENT_SECRET (https://dev.hh.ru/admin)");
  }
  return db.transaction(async (tx) => {
    // One process at a time; another process may have stored a token while this one waited.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${TOKEN}))`);
    const stored = await readCredential(TOKEN, tx);
    if (stored && stored !== memo) return stored;
    if (Date.now() - lastObtainedAt < MIN_TOKEN_INTERVAL_MS) {
      throw new HttpError("HeadHunter rejected a token obtained minutes ago; check the app at https://dev.hh.ru/admin");
    }
    const res = await fetchTrusted(`${API}/token`, {
      method: "POST",
      headers: { ...baseHeaders(), "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "client_credentials",
        client_id: config.HH_CLIENT_ID,
        client_secret: config.HH_CLIENT_SECRET,
      }).toString(),
      timeoutMs: 20_000,
    });
    const body = JSON.parse(res.body.toString("utf8") || "{}") as { access_token?: string; error?: string; error_description?: string };
    if (res.status !== 200 || !body.access_token) {
      throw new HttpError(
        `HeadHunter token request failed (${res.status}): ${body.error_description ?? body.error ?? "no token"}`,
        res.status,
      );
    }
    lastObtainedAt = Date.now();
    await saveCredential(TOKEN, body.access_token, tx);
    logger.info("Obtained a HeadHunter application token");
    return body.access_token;
  });
}

async function token(): Promise<string> {
  if (config.HH_APP_TOKEN) return config.HH_APP_TOKEN;
  memo ??= await readCredential(TOKEN);
  memo ??= await obtainToken();
  return memo;
}

function isAuthError(status: number, body: string): boolean {
  return status === 401 || (status === 403 && /"type"\s*:\s*"oauth"/.test(body));
}

/** GET an HH API path with the application token. A revoked stored token is replaced once. */
export async function hhGet<T>(path: string, params: URLSearchParams): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    const current = await token();
    const res = await fetchTrusted(`${API}${path}?${params}`, {
      headers: { ...baseHeaders(), authorization: `Bearer ${current}` },
      timeoutMs: 20_000,
    });
    const text = res.body.toString("utf8");
    if (res.status === 200) return JSON.parse(text) as T;
    if (isAuthError(res.status, text) && !config.HH_APP_TOKEN && attempt === 1) {
      logger.warn({ status: res.status }, "HeadHunter rejected the stored token; requesting a new one");
      await deleteCredential(TOKEN);
      memo = await obtainToken();
      continue;
    }
    throw new HttpError(`HH API returned ${res.status} for ${path}: ${text.slice(0, 200)}`, res.status);
  }
}
