import { createContext, use } from "react";
import type { Translator } from "./catalog";
import type { Locale } from "./locales";

export interface I18n extends Translator {
  /** Switches the interface language. Persisting it and telling the API is the caller's job (see useChangeLocale). */
  setLocale(locale: Locale): void;
}

export const I18nContext = createContext<I18n | null>(null);

export function useI18n(): I18n {
  const context = use(I18nContext);
  if (!context) throw new Error("useI18n must be used inside <I18nProvider>");
  return context;
}
