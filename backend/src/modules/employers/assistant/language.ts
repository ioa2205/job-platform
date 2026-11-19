/**
 * The company's working language (HIRING_PLAN.md D10, H0): the language and script of everything the assistant
 * writes for the team. Quotes from a CV and vacancy text stay in their own language, so evidence stays exact.
 */
import { WORKING_LANGUAGES, type Locale, type WorkingLanguage } from "../../../db/schema.js";

export { WORKING_LANGUAGES, type WorkingLanguage };

const NAMES: Record<WorkingLanguage, string> = {
  uz_latn: "Uzbek in the Latin script (o‘zbek tili, lotin yozuvi; use ‘ for o‘ and g‘)",
  uz_cyrl: "Uzbek in the Cyrillic script (ўзбек тили, кирилл ёзуви)",
  ru: "Russian (русский язык)",
  en: "English",
};

/** The line every employer prompt carries, so the model writes in the team's language and script. */
export function languageLine(language: WorkingLanguage): string {
  return (
    `Write every text for the hiring team in ${NAMES[language]}. ` +
    "Copy quotes from the CV, the message and the vacancy exactly as written, in their own language and script; never translate a quote."
  );
}

/** A new company's default: the creator's language. The account stores `uz` without the script, so Latin. */
export function workingLanguageFor(locale: Locale | null | undefined): WorkingLanguage {
  return locale === "ru" ? "ru" : locale === "en" ? "en" : "uz_latn";
}

/** The account locale for a working language, for texts that exist only in uz, ru and en (Telegram). */
export function localeOf(language: WorkingLanguage): Locale {
  return language === "ru" ? "ru" : language === "en" ? "en" : "uz";
}
