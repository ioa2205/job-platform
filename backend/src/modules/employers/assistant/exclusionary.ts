/**
 * Exclusionary wording in vacancy text (HIRING_PLAN.md D11, H0; used by H2): age ranges, one gender only, looks,
 * height and weight, marital status, nationality, religion and residence registration. It is common in local posts,
 * shrinks the pool and can conflict with labour law. The assistant points it out and leaves it out of its drafts;
 * it never blocks publishing.
 *
 * Word lists per language: English, Russian, Uzbek Latin (apostrophes folded to ') and Uzbek Cyrillic. Each entry
 * is a pattern matched at the start of a word in folded text (lower case, one space between words).
 */
import { fold, originalSpan, wordStart } from "./fold.js";

export const EXCLUSIONARY_CATEGORIES = [
  "age",
  "gender",
  "appearance",
  "height_weight",
  "marital_status",
  "nationality",
  "religion",
  "registration",
] as const;
export type ExclusionaryCategory = (typeof EXCLUSIONARY_CATEGORIES)[number];

/** Two-digit ages: 16–79, never years of experience ("3 yil", "5 лет опыта" use one digit or other words). */
const AGE = "(1[6-9]|[2-7]\\d)";
const RANGE = "\\s?(-|to|до|dan|gacha)\\s?";

export const WORD_LISTS: Record<ExclusionaryCategory, { en: string[]; ru: string[]; uz: string[]; uzCyrl: string[] }> = {
  age: {
    en: [
      `(aged?|age) (from )?${AGE}${RANGE}${AGE}`,
      `${AGE}${RANGE}${AGE} (years old|y\\.?o\\.?)`,
      `(under|not older than|younger than|no older than|up to) ${AGE}( years)?( old)?`,
      `age (limit|up to|under|max)`,
    ],
    ru: [`возраст\\p{L}* (от |до )?${AGE}`, `от ${AGE}${RANGE}${AGE} (лет|года)`, `(не старше|до) ${AGE} (лет|года)`, `в возрасте`],
    uz: [
      `${AGE}${RANGE}${AGE} (yosh|yoshgacha|yoshdagi)`,
      `yosh\\p{L}* ${AGE}${RANGE}${AGE}`,
      `${AGE} ?(yoshdan|dan) ${AGE} ?(yoshgacha|gacha)`,
      `${AGE} yoshgacha`,
      `${AGE} yoshdan (oshmagan|katta bo'lmagan)`,
      `yosh chegarasi`,
    ],
    uzCyrl: [`${AGE}${RANGE}${AGE} (ёш|ёшгача|ёшдаги)`, `ёш\\p{L}* ${AGE}${RANGE}${AGE}`, `${AGE} ёшгача`, `ёш чегараси`],
  },
  gender: {
    en: [
      "(male|female|men|women|man|woman|girls?|ladies|boys?) only",
      "only (male|female|men|women|girls|ladies|boys)",
      "(young )?(girls?|ladies) (wanted|required|needed)",
      "gender ?: ?(male|female)",
    ],
    ru: [
      "только (мужчин|женщин|девушк|парн|юнош)",
      "(требуется|требуются|нужна|нужны|нужен|ищем|ищу) (молод\\p{L}* )?(девушк|женщин|мужчин|парн|юнош)",
      "пол ?: ?(муж|жен)",
      "(девушк\\p{L}*|мужчин\\p{L}*|женщин\\p{L}*) (от|до) \\d{2}",
    ],
    uz: [
      "faqat (erkak|ayol|qiz|yigit)",
      "(qizlar|ayollar|erkaklar|yigitlar|qiz|ayol|erkak|yigit) (kerak|talab qilinadi)",
      "jinsi ?: ?(erkak|ayol)",
    ],
    uzCyrl: [
      "фақат (эркак|аёл|қиз|йигит)",
      "(қизлар|аёллар|эркаклар|йигитлар|қиз|аёл|эркак|йигит) (керак|талаб қилинади)",
      "жинси ?: ?(эркак|аёл)",
    ],
  },
  appearance: {
    en: ["(good|attractive|pleasant|presentable|nice) (appearance|looks)", "good-looking"],
    ru: ["(приятн|привлекательн|хорош|презентабельн)\\p{L}* внешност", "внешние данные"],
    uz: ["(chiroyli|yoqimli|ko'rkam) (tashqi )?ko'rinish", "tashqi ko'rinishi", "ko'rinishi (chiroyli|yoqimli|yaxshi)"],
    uzCyrl: ["(чиройли|ёқимли|кўркам) (ташқи )?кўриниш", "ташқи кўриниши", "кўриниши (чиройли|ёқимли|яхши)"],
  },
  height_weight: {
    en: ["height (from |of |at least |min\\.? )?\\d{3}", "\\d{3} ?cm (tall|height)", "weight (up to|under|max\\.?|no more than)"],
    ru: ["рост (от |не ниже |не менее )?\\d{3}", "вес (до|не более|не больше)", "ростом (от|не ниже)"],
    uz: ["bo'y\\p{L}* (kamida |dan )?\\d{3}", "\\d{3} ?sm (dan )?(baland|bo'y)", "vazn\\p{L}* \\d{2,3} ?(kg|kilo)"],
    uzCyrl: ["бўй\\p{L}* (камида )?\\d{3}", "\\d{3} ?см (дан )?(баланд|бўй)", "вазн\\p{L}* \\d{2,3} ?(кг|кило)"],
  },
  marital_status: {
    en: ["(unmarried|single|married) (only|preferred|candidates?|women|men|girls)", "(without|no) (children|kids)", "marital status"],
    ru: ["не замужем", "незамужн", "холост", "без детей", "не женат", "семейное положение", "(замужн|женат)\\p{L}* (предпочт|только)"],
    uz: ["turmush qurmagan", "turmushga chiqmagan", "uylanmagan", "bo'ydoq", "farzandsiz", "oilaviy holati", "oilali (bo'lmagan|bo'lishi)"],
    uzCyrl: ["турмуш қурмаган", "турмушга чиқмаган", "уйланмаган", "бўйдоқ", "фарзандсиз", "оилавий ҳолати"],
  },
  nationality: {
    en: [
      "nationality ?:",
      "(slavic|european|asian) (appearance|looks|nationality)",
      "(uzbek|russian|slavic|korean|kazakh) (only|nationals only|nationality)",
      "only (uzbeks?|russians?|slavs?|locals)",
    ],
    ru: [
      "национальност\\p{L}* ?:",
      "(определённ|определенн)\\p{L}* национальност",
      "(славянск|европейск|азиатск|восточн)\\p{L}* (внешност|национальност)",
      "только (узбек|русск|славян|корей|местн)",
    ],
    uz: ["millati ?:", "faqat (o'zbek|rus|koreys|qozoq|mahalliy)", "o'zbek millatiga mansub", "(slavyan|yevropa)cha? (ko'rinish|tashqi)"],
    uzCyrl: ["миллати ?:", "фақат (ўзбек|рус|корейс|қозоқ|маҳаллий)", "ўзбек миллатига мансуб"],
  },
  religion: {
    en: ["(muslim|christian|religious|practicing|practising) (only|candidates?|required|preferred|men|women)", "must pray", "religion ?:"],
    ru: ["(только|для) (мусульман|христиан|верующ)", "вероисповедани", "религи\\p{L}* ?:", "соблюдающ\\p{L}* (намаз|пост)"],
    uz: ["namoz o'qiydigan", "namozxon", "dindor", "faqat musulmon", "dini ?:"],
    uzCyrl: ["намоз ўқийдиган", "намозхон", "диндор", "фақат мусулмон", "дини ?:"],
  },
  registration: {
    en: ["(residence|local|permanent) registration", "propiska", "registered in (tashkent|the city)"],
    ru: ["прописк", "регистраци\\p{L}* (в|по) (ташкент|городе|г\\.|месту)", "постоянн\\p{L}* регистрац"],
    uz: ["propiska", "doimiy ro'yxat", "(toshkent|shahar)( shahri)? ro'yxatida"],
    uzCyrl: ["прописка", "доимий рўйхат", "(тошкент|шаҳар)( шаҳри)? рўйхатида"],
  },
};

const COMPILED: { category: ExclusionaryCategory; re: RegExp }[] = EXCLUSIONARY_CATEGORIES.flatMap((category) =>
  Object.values(WORD_LISTS[category])
    .flat()
    .map((source) => ({ category, re: new RegExp(wordStart(source), "giu") })),
);

export type ExclusionaryMatch = {
  category: ExclusionaryCategory;
  /** Start and end (exclusive) in the original text. */
  start: number;
  end: number;
  /** The words as written. */
  text: string;
};

/** Every exclusionary phrase in a text, in reading order, one per span and category. */
export function findExclusionary(text: string): ExclusionaryMatch[] {
  if (!text) return [];
  const folded = fold(text);
  const found = new Map<string, ExclusionaryMatch>();
  for (const { category, re } of COMPILED) {
    re.lastIndex = 0;
    for (const m of folded.text.matchAll(re)) {
      if (!m[0]) continue;
      const span = originalSpan(folded, m.index, m.index + m[0].length);
      const key = `${category}:${span.start}`;
      if (!found.has(key)) found.set(key, { category, ...span, text: text.slice(span.start, span.end) });
    }
  }
  return [...found.values()].sort((a, b) => a.start - b.start || a.category.localeCompare(b.category));
}

/** The categories present in a text (for counts and checks). */
export function exclusionaryCategories(text: string): ExclusionaryCategory[] {
  return [...new Set(findExclusionary(text).map((m) => m.category))];
}
