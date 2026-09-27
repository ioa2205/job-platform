/**
 * Uzbekistan cities and regions with the spellings seen in job posts (Uzbek Latin/Cyrillic, Russian, English).
 * Aliases are in normalized form (see text.ts → normalize).
 */
import { normalize } from "./text.js";

export const CITIES: Record<string, string[]> = {
  Tashkent: [
    "toshkent",
    "tashkent",
    "tashkent shahri",
    "toshkent shahri",
    "chilonzor",
    "yunusobod",
    "yunusabad",
    "mirzo ulugbek",
    "yakkasaroy",
    "shayxontoxur",
    "shayxontohur",
    "olmazor",
    "sergeli",
    "uchtepa",
    "yashnobod",
    "yashnabad",
    "mirobod",
    "mirabad",
    "bektemir",
    "yangihayot",
    "chilanzar",
    "almazar",
    "yakkasaray",
    "sergeli tumani",
    "chorsu",
    "novza",
  ],
  "Tashkent region": [
    "toshkent viloyati",
    "tashkentskaya oblast",
    "chirchiq",
    "chirchik",
    "olmaliq",
    "almalik",
    "angren",
    "bekobod",
    "nurafshon",
    "yangiyol",
    "zangiota",
    "qibray",
    "kibray",
    "ohangaron",
    "axangaran",
    "akhangaran",
    "almalyk",
    "olmalik",
    "bekabad",
    "yangiyul",
    "parkent",
    "gazalkent",
    "piskent",
    "chinoz",
    "chinaz",
  ],
  Samarkand: ["samarqand", "samarkand", "urgut", "kattaqorgon", "kattakurgan"],
  Bukhara: ["buxoro", "buxara", "bukhara", "kogon", "kagan", "gijduvon"],
  Andijan: ["andijon", "andijan", "asaka", "xonobod", "khanabad"],
  Fergana: ["fargona", "fergana", "ferghana", "qoqon", "kokand", "margilon", "margilan", "quvasoy", "kuvasay", "rishton"],
  Namangan: ["namangan", "chust"],
  Nukus: ["nukus", "qoraqalpogiston", "karakalpakstan", "beruniy", "tortkol", "xojayli", "chimboy"],
  Karshi: ["qarshi", "karshi", "qashqadaryo", "kashkadarya", "shahrisabz", "kitob", "guzor"],
  Termez: ["termiz", "termez", "surxondaryo", "surxandarya", "surkhandarya", "denov", "denau", "sherobod", "sherabad"],
  Jizzakh: ["jizzax", "djizak", "jizzakh", "dijzak", "zomin"],
  Navoi: ["navoiy", "navoi", "zarafshon", "zarafshan", "uchquduq", "uchkuduk", "karmana"],
  Gulistan: ["guliston", "gulistan", "sirdaryo", "sirdarya", "syrdarya", "yangiyer"],
  Urgench: ["urganch", "urgench", "xorazm", "xorezm", "khorezm", "xiva", "khiva"],
};

const ALIAS_TO_CITY: Array<[RegExp, string]> = Object.entries(CITIES).flatMap(([city, aliases]) =>
  aliases.map((a): [RegExp, string] => [new RegExp(`(^|\\s)${a.replace(/ /g, "\\s")}`), city]),
);

/** Best-guess city for a text. Region aliases win over Tashkent districts only when Tashkent is absent. */
export function detectCity(text: string): string | null {
  const n = normalize(text);
  for (const [re, city] of ALIAS_TO_CITY) if (re.test(n)) return city;
  return null;
}

/** Map a free-form city name (e.g. from AI or a candidate's preferences) to the canonical name. */
export function canonicalCity(name: string | null | undefined): string | null {
  if (!name) return null;
  const n = normalize(name);
  for (const [city, aliases] of Object.entries(CITIES)) {
    if (normalize(city) === n || aliases.includes(n)) return city;
  }
  return detectCity(name) ?? name.trim();
}

export const CITY_NAMES = Object.keys(CITIES);
