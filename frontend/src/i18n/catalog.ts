import { formatMessage, formatNumber } from "./format";
import { type Locale } from "./locales";
import { en } from "./messages/en";
import { ru } from "./messages/ru";
import { uzCyrl } from "./messages/uz-cyrl";
import { uzLatn } from "./messages/uz-latn";
import type { ArgsFor, CatalogOf, KeyPath, Leaf, NamespacePath, ParamValue, ValueAt } from "./types";

export type Source = typeof en;
export type Messages = CatalogOf<Source>;
export type MessageKey = KeyPath<Source>;
export type CodeNamespace = NamespacePath<Source>;

export const catalogs: Record<Locale, Messages> = {
  "uz-Latn": uzLatn,
  "uz-Cyrl": uzCyrl,
  ru,
  en,
};

function lookup(catalog: Messages, path: string): Leaf | undefined {
  let node: unknown = catalog;
  for (const part of path.split(".")) {
    if (node === null || typeof node !== "object") return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  if (typeof node === "string") return node;
  if (node !== null && typeof node === "object" && typeof (node as { other?: unknown }).other === "string") return node as Leaf;
  return undefined;
}

export interface Translator {
  readonly locale: Locale;
  /** A message by key. Keys and {placeholders} are checked at compile time against the English catalog. */
  t<K extends MessageKey>(key: K, ...args: ArgsFor<ValueAt<Source, K>>): string;
  /**
   * A message for a code the API returned (match notes, lock reasons, error codes), or null when this
   * version of the app has no text for it yet. Callers choose the fallback; raw codes are never shown.
   */
  tCode(namespace: CodeNamespace, code: string, params?: Readonly<Record<string, ParamValue>>): string | null;
  formatNumber(value: number): string;
}

export function createTranslator(locale: Locale): Translator {
  const catalog = catalogs[locale];
  const resolve = (path: string) => lookup(catalog, path) ?? lookup(en, path);

  return {
    locale,
    t(key, ...args) {
      const message = resolve(key);
      if (message === undefined) return key;
      return formatMessage(locale, message, args[0] as Readonly<Record<string, ParamValue>> | undefined);
    },
    tCode(namespace, code, params) {
      const message = /^[\w-]+$/.test(code) ? resolve(`${namespace}.${code}`) : undefined;
      if (message === undefined) {
        if (import.meta.env.DEV) console.warn(`[i18n] No text for ${namespace}.${code}`);
        return null;
      }
      return formatMessage(locale, message, params);
    },
    formatNumber: (value) => formatNumber(locale, value),
  };
}
