import { useEffect, useMemo, useState, type ReactNode } from "react";
import { createTranslator } from "./catalog";
import { I18nContext, type I18n } from "./context";
import { localeInfo, type Locale } from "./locales";

export function I18nProvider({ initialLocale, children }: { initialLocale: Locale; children: ReactNode }) {
  const [locale, setLocale] = useState(initialLocale);

  useEffect(() => {
    document.documentElement.lang = localeInfo[locale].tag;
  }, [locale]);

  const value = useMemo<I18n>(() => ({ ...createTranslator(locale), setLocale }), [locale]);
  return <I18nContext value={value}>{children}</I18nContext>;
}
