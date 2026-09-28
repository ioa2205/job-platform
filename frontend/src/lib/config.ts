export const config = {
  apiUrl: (import.meta.env.VITE_API_URL ?? "").replace(/\/+$/, ""),
  /** Product name. "ish" is a placeholder until the owner picks the final name; this one variable changes it everywhere. */
  appName: import.meta.env.VITE_APP_NAME || "ish",
  /** Telegram username of the support account, without "@". A placeholder until the owner creates it. */
  supportTelegram: (import.meta.env.VITE_SUPPORT_TELEGRAM || "ish_support").replace(/^@/, ""),
} as const;

/** A link to a Telegram username (a person, a bot or a channel). */
export const telegramLink = (username: string) => `https://t.me/${encodeURIComponent(username)}`;

export const supportLink = telegramLink(config.supportTelegram);
