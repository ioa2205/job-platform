import { useState } from "react";
import type { Locale } from "@/i18n/locales";
import { useI18n } from "@/i18n";

/**
 * An employer's vacancy in the reader's language (HIRING_PLAN.md H10). The API sends only translations that are
 * current for the original; Uzbek readers (Latin or Cyrillic) get the Uzbek version, Russian readers the Russian
 * one, English readers the original. "Show original" is always beside it.
 */
type Text = { title: string; description: string; responsibilities: string[]; requirements: string[]; benefits: string[] };
export type VacancyTranslation = Text & { source: "machine" | "edited" };
type Translatable = Text & { translations?: { uz_latn?: VacancyTranslation; ru?: VacancyTranslation } };

export function readerLanguage(locale: Locale): "uz_latn" | "ru" | null {
  if (locale === "ru") return "ru";
  if (locale === "uz-Latn" || locale === "uz-Cyrl") return "uz_latn";
  return null;
}

export function translationFor(v: Translatable, locale: Locale): VacancyTranslation | null {
  const language = readerLanguage(locale);
  return (language && v.translations?.[language]) || null;
}

/** The vacancy with its readable text swapped for the translation; everything else stays the original's. */
export function translated<V extends Translatable>(v: V, t: VacancyTranslation | null): V {
  if (!t) return v;
  return {
    ...v,
    title: t.title || v.title,
    description: t.description || v.description,
    // A list is used only when it pairs line by line with the original's.
    responsibilities: t.responsibilities.length === v.responsibilities.length ? t.responsibilities : v.responsibilities,
    requirements: t.requirements.length === v.requirements.length ? t.requirements : v.requirements,
    benefits: t.benefits.length === v.benefits.length ? t.benefits : v.benefits,
  };
}

/** The vacancy as shown (translated unless the reader chose the original), and the switch's state. */
export function useTranslatedVacancy<V extends Translatable>(v: V) {
  const { locale } = useI18n();
  const [original, setOriginal] = useState(false);
  const translation = translationFor(v, locale);
  return {
    shown: original ? v : translated(v, translation),
    translation,
    original,
    toggle: () => setOriginal((value) => !value),
  };
}
