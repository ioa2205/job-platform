export const config = {
  apiUrl: (import.meta.env.VITE_API_URL ?? "").replace(/\/+$/, ""),
  /** Product name. "ish" is a placeholder until the owner picks the final name; this one variable changes it everywhere. */
  appName: import.meta.env.VITE_APP_NAME || "ish",
  /** Confirmed support account, without "@". Empty shows the unresolved-contact disclosure. */
  supportTelegram: (import.meta.env.VITE_SUPPORT_TELEGRAM || "").replace(/^@/, ""),
} as const;

/** A link to a Telegram username (a person, a bot or a channel). */
export const telegramLink = (username: string) => `https://t.me/${encodeURIComponent(username)}`;

export const supportLink = config.supportTelegram ? telegramLink(config.supportTelegram) : "/privacy";
