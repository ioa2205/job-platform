/**
 * Interface languages. Uzbek has two scripts; the API stores one "uz" locale, so the script choice
 * is kept on this device (see preference.ts) and both scripts map to "uz" when talking to the API.
 */
export const locales = ["uz-Latn", "uz-Cyrl", "ru", "en"] as const;
export type Locale = (typeof locales)[number];
export const defaultLocale: Locale = "uz-Latn";

/** Locale codes the API accepts (users.locale, bot and notification language). */
export type ApiLocale = "uz" | "ru" | "en";

export interface LocaleInfo {
  /** The language's own name, shown in pickers. */
  endonym: string;
  /** Two-letter label for compact pickers. */
  short: string;
  /** BCP 47 tag for the lang attribute and Intl. */
  tag: string;
  /** "Hello" in the language, for the onboarding picker. */
  greeting: string;
}

export const localeInfo: Record<Locale, LocaleInfo> = {
  "uz-Latn": { endonym: "O‘zbekcha", short: "UZ", tag: "uz-Latn", greeting: "Salom!" },
  "uz-Cyrl": { endonym: "Ўзбекча", short: "ЎЗ", tag: "uz-Cyrl", greeting: "Салом!" },
  ru: { endonym: "Русский", short: "RU", tag: "ru", greeting: "Привет!" },
  en: { endonym: "English", short: "EN", tag: "en", greeting: "Hello!" },
};

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (locales as readonly string[]).includes(value);
}

export function toApiLocale(locale: Locale): ApiLocale {
  return locale === "uz-Latn" || locale === "uz-Cyrl" ? "uz" : locale;
}

/** The interface locale for an API locale, keeping the Uzbek script already in use on this device. */
export function fromApiLocale(api: ApiLocale, current: Locale): Locale {
  if (api === "uz") return current === "uz-Cyrl" ? "uz-Cyrl" : "uz-Latn";
  return api;
}

/**
 * Picks a locale from browser or Telegram language tags. Only Uzbek and Russian are detected:
 * in Uzbekistan an English device language usually means the system had no Uzbek option,
 * so English (and anything else) falls back to the default, Uzbek Latin.
 */
export function detectLocale(tags: readonly string[]): Locale | null {
  for (const raw of tags) {
    const tag = raw.toLowerCase();
    if (tag === "uz-cyrl" || tag.startsWith("uz-cyrl-")) return "uz-Cyrl";
    if (tag === "uz" || tag.startsWith("uz-")) return "uz-Latn";
    if (tag === "ru" || tag.startsWith("ru-")) return "ru";
  }
  return null;
}
