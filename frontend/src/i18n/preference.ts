import { readStored, writeStored } from "@/lib/storage";
import { defaultLocale, detectLocale, isLocale, type Locale } from "./locales";

/**
 * The language chosen on this device. Signed in, the account's locale on the server is the source of
 * truth (it also drives bot messages); this device remembers the Uzbek script, which the API does not store.
 * A new device choice stays pending until the account saves it; signed-out choices save after sign-in.
 */
const LOCALE_KEY = "ui.locale";
const PENDING_KEY = "ui.locale.pending";

export function storedLocale(): Locale | null {
  const value = readStored(LOCALE_KEY);
  return isLocale(value) ? value : null;
}

export function initialLocale(extraTags: readonly string[] = []): Locale {
  const browserTags = typeof navigator === "undefined" ? [] : (navigator.languages ?? [navigator.language]);
  return storedLocale() ?? detectLocale([...extraTags, ...browserTags]) ?? defaultLocale;
}

export function rememberLocale(locale: Locale, options: { pendingSync: boolean }): void {
  writeStored(LOCALE_KEY, locale);
  writeStored(PENDING_KEY, options.pendingSync ? "1" : null);
}

export function hasPendingSync(): boolean {
  return readStored(PENDING_KEY) === "1";
}

export function clearPendingSync(): void {
  writeStored(PENDING_KEY, null);
}
