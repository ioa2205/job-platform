/**
 * Cyrillic to Latin letters for addresses and other ASCII-only places (HIRING_PLAN.md H11: company page slugs).
 *
 * Follows the Uzbek Latin alphabet (х → x, ж → j, ц → ts, ч → ch, ш → sh, қ → q, ғ → g‘, ў → o‘), which also reads
 * well for Russian names. Not a linguistic transliteration: it is for slugs, where apostrophes are dropped anyway.
 */
const MAP: Record<string, string> = {
  а: "a",
  б: "b",
  в: "v",
  г: "g",
  ғ: "g‘",
  д: "d",
  е: "e",
  ё: "yo",
  ж: "j",
  з: "z",
  и: "i",
  й: "y",
  к: "k",
  қ: "q",
  л: "l",
  м: "m",
  н: "n",
  о: "o",
  п: "p",
  р: "r",
  с: "s",
  т: "t",
  у: "u",
  ў: "o‘",
  ф: "f",
  х: "x",
  ҳ: "h",
  ц: "ts",
  ч: "ch",
  ш: "sh",
  щ: "sh",
  ъ: "",
  ы: "i",
  ь: "",
  э: "e",
  ю: "yu",
  я: "ya",
  // Kazakh, Kyrgyz and Tajik letters that appear in company names.
  ә: "a",
  ө: "o",
  ү: "u",
  ң: "ng",
  і: "i",
  ї: "yi",
  є: "ye",
  ҷ: "j",
  ӣ: "i",
  ӯ: "u",
};

/** Cyrillic letters become Latin ones; everything else is kept. Capital letters stay capital. */
export function cyrillicToLatin(text: string): string {
  let out = "";
  for (const ch of text) {
    const lower = ch.toLowerCase();
    const latin = MAP[lower];
    if (latin === undefined) {
      out += ch;
    } else if (ch !== lower && latin) {
      out += latin[0]!.toUpperCase() + latin.slice(1);
    } else {
      out += latin;
    }
  }
  return out;
}

export const SLUG_MAX = 50;

/**
 * A lower-case ASCII slug: letters and digits joined by single dashes, at most 50 characters. Accents are removed,
 * Cyrillic is transliterated, and anything else separates words. Empty when nothing usable is left.
 */
export function slugify(text: string): string {
  return cyrillicToLatin(text)
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/['‘’ʻʼ`]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, SLUG_MAX)
    .replace(/-+$/g, "");
}

/** What an admin may set: 3–50 characters, lower-case letters and digits in dash-separated words. */
export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const isSlug = (value: string) => value.length >= 3 && value.length <= SLUG_MAX && SLUG_PATTERN.test(value);
