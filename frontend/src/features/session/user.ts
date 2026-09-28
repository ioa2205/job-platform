import type { User } from "@/api/types";

/** The name to show for a user: their name, then Telegram username, phone or email. */
export function displayNameOf(user: User): string | null {
  return user.displayName?.trim() || (user.telegram.username ? `@${user.telegram.username}` : null) || user.phone || user.email;
}

/** First letter of a display name, for the avatar. */
export function initialOf(name: string | null, locale: string): string | null {
  const letter = name?.replace(/^[@+]/, "").match(/\p{L}/u)?.[0];
  return letter ? letter.toLocaleUpperCase(locale) : null;
}
