/**
 * Verifies data signed by Telegram:
 * - Mini App `initData` (https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app)
 * - Login Widget payload (https://core.telegram.org/widgets/login#checking-authorization)
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export type TelegramUser = {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
  language_code?: string;
};

// Sign-in data is exchanged for a session right away; a short window limits replay of leaked data.
const MAX_AGE_SECONDS = 60 * 60;

function safeEqualHex(a: string, b: string): boolean {
  const ba = Buffer.from(a, "hex");
  const bb = Buffer.from(b, "hex");
  return ba.length === bb.length && ba.length > 0 && timingSafeEqual(ba, bb);
}

function dataCheckString(entries: Array<[string, string]>): string {
  return entries
    .filter(([k]) => k !== "hash")
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");
}

function fresh(authDate: string | undefined, now: number): boolean {
  const ts = Number(authDate);
  return Number.isFinite(ts) && ts > 0 && now / 1000 - ts <= MAX_AGE_SECONDS && ts - now / 1000 < 300;
}

export function verifyMiniAppInitData(initData: string, botToken: string, now = Date.now()): TelegramUser | null {
  if (!botToken || !initData) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash) return null;
  const secret = createHmac("sha256", "WebAppData").update(botToken).digest();
  const expected = createHmac("sha256", secret)
    .update(dataCheckString([...params.entries()]))
    .digest("hex");
  if (!safeEqualHex(hash, expected) || !fresh(params.get("auth_date") ?? undefined, now)) return null;
  try {
    const user = JSON.parse(params.get("user") ?? "null") as TelegramUser | null;
    return user && Number.isInteger(user.id) ? user : null;
  } catch {
    return null;
  }
}

export function verifyLoginWidget(payload: Record<string, string | number>, botToken: string, now = Date.now()): TelegramUser | null {
  if (!botToken || typeof payload.hash !== "string") return null;
  const entries = Object.entries(payload).map(([k, v]): [string, string] => [k, String(v)]);
  const secret = createHash("sha256").update(botToken).digest();
  const expected = createHmac("sha256", secret).update(dataCheckString(entries)).digest("hex");
  if (!safeEqualHex(payload.hash, expected) || !fresh(String(payload.auth_date), now)) return null;
  const id = Number(payload.id);
  if (!Number.isInteger(id)) return null;
  return {
    id,
    first_name: payload.first_name ? String(payload.first_name) : undefined,
    last_name: payload.last_name ? String(payload.last_name) : undefined,
    username: payload.username ? String(payload.username) : undefined,
  };
}
