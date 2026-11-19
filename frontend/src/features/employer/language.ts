import type { Locale } from "@/i18n";
import type { WorkingLanguage } from "./types";

/** A new company's working language: the language and script the person uses the site in (HIRING_PLAN.md 3.6). */
export function workingLanguageFor(locale: Locale): WorkingLanguage {
  switch (locale) {
    case "uz-Cyrl":
      return "uz_cyrl";
    case "ru":
      return "ru";
    case "en":
      return "en";
    default:
      return "uz_latn";
  }
}
