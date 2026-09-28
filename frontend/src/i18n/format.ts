import { localeInfo, type Locale } from "./locales";
import type { Leaf, ParamValue } from "./types";

const pluralRules = new Map<Locale, Intl.PluralRules>();
const numberFormats = new Map<Locale, Intl.NumberFormat>();

function pluralRulesFor(locale: Locale): Intl.PluralRules {
  let rules = pluralRules.get(locale);
  if (!rules) {
    rules = new Intl.PluralRules(localeInfo[locale].tag);
    pluralRules.set(locale, rules);
  }
  return rules;
}

export function formatNumber(locale: Locale, value: number): string {
  let format = numberFormats.get(locale);
  if (!format) {
    format = new Intl.NumberFormat(localeInfo[locale].tag);
    numberFormats.set(locale, format);
  }
  return format.format(value);
}

/** The plural categories a locale needs ("one", "few", "many", "other" for Russian). */
export function pluralCategories(locale: Locale): readonly string[] {
  return pluralRulesFor(locale).resolvedOptions().pluralCategories;
}

/**
 * Renders a message: picks the plural form for params.count, then fills {placeholders}.
 * Numbers are formatted for the locale (1 284 in Uzbek and Russian, 1,284 in English).
 * A missing parameter stays visible as {name} so the gap is noticed rather than silently dropped.
 */
export function formatMessage(locale: Locale, message: Leaf, params?: Readonly<Record<string, ParamValue>>): string {
  let template: string;
  if (typeof message === "string") {
    template = message;
  } else {
    const count = params?.count;
    const category = typeof count === "number" ? pluralRulesFor(locale).select(count) : "other";
    template = message[category as keyof typeof message] ?? message.other;
  }
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name];
    if (value === undefined) return match;
    return typeof value === "number" ? formatNumber(locale, value) : value;
  });
}
