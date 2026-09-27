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
  ],
  Samarkand: ["samarqand", "samarkand"],
  Bukhara: ["buxoro", "buxara", "bukhara"],
  Andijan: ["andijon", "andijan"],
  Fergana: ["fargona", "fergana", "ferghana", "qoqon", "kokand", "margilon", "margilan"],
  Namangan: ["namangan"],
  Nukus: ["nukus", "qoraqalpogiston", "karakalpakstan"],
  Karshi: ["qarshi", "karshi", "qashqadaryo", "kashkadarya", "shahrisabz"],
  Termez: ["termiz", "termez", "surxondaryo", "surxandarya", "surkhandarya"],
  Jizzakh: ["jizzax", "djizak", "jizzakh", "dijzak"],
  Navoi: ["navoiy", "navoi"],
  Gulistan: ["guliston", "gulistan", "sirdaryo", "sirdarya", "syrdarya"],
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
