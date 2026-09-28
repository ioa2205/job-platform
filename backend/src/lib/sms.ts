/**
 * SMS delivery for sign-in codes. Provider-neutral: Eskiz.uz today (the common gateway for Uzbek numbers);
 * another gateway is a new implementation of SmsProvider. "log" is for development and refused in production.
 */
import { config } from "../config.js";
import { logger } from "../logger.js";
import { deleteCredential, readCredential, saveCredential } from "./credentials.js";
import { fetchTrusted } from "./http.js";

export interface SmsProvider {
  readonly name: string;
  /** `phone` is +998XXXXXXXXX. Throws when the gateway does not accept the message. */
  send(phone: string, text: string): Promise<void>;
}

export class SmsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SmsError";
  }
}

const ESKIZ = "https://notify.eskiz.uz/api";
const TOKEN_NAME = "eskiz_token";

async function eskizLogin(): Promise<string> {
  const res = await fetchTrusted(`${ESKIZ}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams({ email: config.ESKIZ_EMAIL, password: config.ESKIZ_PASSWORD }).toString(),
    timeoutMs: 15_000,
  });
  const json = JSON.parse(res.body.toString("utf8") || "{}") as { data?: { token?: string } };
  if (res.status !== 200 || !json.data?.token) throw new SmsError(`Eskiz login failed (${res.status})`);
  await saveCredential(TOKEN_NAME, json.data.token);
  return json.data.token;
}

export const eskiz: SmsProvider = {
  name: "eskiz",
  async send(phone, text) {
    const post = (token: string) =>
      fetchTrusted(`${ESKIZ}/message/sms/send`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
        body: new URLSearchParams({ mobile_phone: phone.replace(/^\+/, ""), message: text, from: config.ESKIZ_FROM }).toString(),
        timeoutMs: 15_000,
      });
    let token = (await readCredential(TOKEN_NAME)) ?? (await eskizLogin());
    let res = await post(token);
    if (res.status === 401) {
      // The token lasts about a month; log in again once.
      await deleteCredential(TOKEN_NAME);
      token = await eskizLogin();
      res = await post(token);
    }
    if (res.status < 200 || res.status >= 300) throw new SmsError(`Eskiz refused the message (${res.status})`);
  },
};

const log: SmsProvider = {
  name: "log",
  async send(phone, text) {
    logger.warn({ phone, text }, "SMS (development only, not sent)");
  },
};

let override: SmsProvider | null | undefined;

/** For tests. */
export function setSmsProvider(p: SmsProvider | null | undefined): void {
  override = p;
}

export function smsProvider(): SmsProvider | null {
  if (override !== undefined) return override;
  if (config.SMS_PROVIDER === "eskiz" && config.ESKIZ_EMAIL && config.ESKIZ_PASSWORD) return eskiz;
  if (config.SMS_PROVIDER === "log" && config.NODE_ENV !== "production") return log;
  return null;
}
