export type CvLanguage = "en" | "ru" | "uz" | "uz_cyrl";
export type LanguageChoice = CvLanguage | "auto";

const aliases: Record<string, CvLanguage> = { en: "en", ru: "ru", uz: "uz", uz_latn: "uz", uz_cyrl: "uz_cyrl" };
const names = "english|russian|uzbek|английском|английский|русском|русский|узбекском|узбекский|ingliz|rus|o[‘’']?zbek";
const languageName = (value: string): CvLanguage =>
  /english|англий|ingliz/i.test(value) ? "en" : /russian|русск|^rus$/i.test(value) ? "ru" : "uz";

/** A request for a CV in a language is different from a proficiency requirement. */
export function requiredCvLanguage(text: string): CvLanguage | null {
  const patterns = [
    new RegExp(
      `(?:cv|resume|résumé|cover letter|application)\\s+(?:(?:must|should|needs? to)\\s+be\\s+|written\\s+|submitted\\s+|only\\s+)?(?:in|on)\\s+(${names})`,
      "i",
    ),
    new RegExp(`(${names})[ -](?:language[ -])?(?:cv|resume|résumé|cover letter)`, "i"),
    new RegExp(`(?:резюме|сопроводительное письмо)\\s+(?:(?:должно|должен)\\s+быть\\s+|только\\s+)?на\\s+(${names})`, "i"),
    new RegExp(`(${names})\\s+tilida(?:gi)?\\s+(?:cv|rezyume|rezume)`, "i"),
    new RegExp(`(?:cv|rezyume|rezume)\\s+(${names})\\s+tilida`, "i"),
  ];
  const found = patterns.flatMap((pattern) => {
    const match = text.match(pattern);
    return match ? [languageName(match[1]!)] : [];
  });
  // Conflicting or alternative instructions need a candidate choice, not a guess.
  return new Set(found).size === 1 ? found[0]! : null;
}

/** Conservative fallback for source CVs and posts with missing language metadata. */
export function detectCvLanguage(text: string): CvLanguage | null {
  if (/[ўқғҳЎҚҒҲ]/.test(text)) return "uz_cyrl";
  const cyrillic = (text.match(/[а-яёА-ЯЁ]/g) ?? []).length;
  const latin = (text.match(/[a-zA-Z]/g) ?? []).length;
  if (cyrillic > 20 && cyrillic > latin / 2) return "ru";
  if (/\b(?:tajriba|ko‘nikmalar|ko'nikmalar|rezyume|loyiha|ishlash|talablar|vazifalar|ma’lumot)\b/i.test(text)) return "uz";
  if (/\b(?:experience|education|skills|responsibilities|requirements|engineer|developed|built)\b/i.test(text) && latin > 25) return "en";
  return null;
}

export function selectMaterialLanguage(args: {
  choice?: LanguageChoice;
  description: string;
  postLanguage: string | null;
  sourceText?: string;
  locale: CvLanguage;
}): CvLanguage {
  if (args.choice && args.choice !== "auto") return args.choice;
  return (
    requiredCvLanguage(args.description) ??
    aliases[args.postLanguage ?? ""] ??
    detectCvLanguage(args.description) ??
    detectCvLanguage(args.sourceText ?? "") ??
    args.locale
  );
}
