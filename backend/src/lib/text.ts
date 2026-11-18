/**
 * Text helpers for Uzbek (Latin and Cyrillic), Russian and English job posts.
 * Matching works on a "normalized" form: lowercase, Cyrillic transliterated to Uzbek Latin,
 * apostrophes and punctuation removed. So "Бухгалтер", "buxgalter" and "Buxgalter!" compare equal.
 */

const CYR_TO_LAT: Record<string, string> = {
  а: "a",
  б: "b",
  в: "v",
  г: "g",
  д: "d",
  е: "e",
  ё: "yo",
  ж: "j",
  з: "z",
  и: "i",
  й: "y",
  к: "k",
  л: "l",
  м: "m",
  н: "n",
  о: "o",
  п: "p",
  р: "r",
  с: "s",
  т: "t",
  у: "u",
  ф: "f",
  х: "x",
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
  ў: "o",
  қ: "q",
  ғ: "g",
  ҳ: "h",
  і: "i",
  ї: "i",
  є: "e",
};

/** All apostrophe look-alikes used in Uzbek Latin (oʻ, g‘, o', o`). */
const APOSTROPHES = /[‘’ʻʼ`´']/g;

export function transliterate(input: string): string {
  let out = "";
  for (const ch of input.toLowerCase()) out += CYR_TO_LAT[ch] ?? ch;
  return out;
}

/** Lowercase, transliterated, no apostrophes or punctuation, single spaces. */
export function normalize(input: string): string {
  return transliterate(input)
    .replace(APOSTROPHES, "")
    .replace(/[^\p{L}\p{N}+#.$\s]/gu, " ")
    .replace(/\.(?!\w)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const STOP_WORDS = new Set([
  "va",
  "yoki",
  "uchun",
  "bilan",
  "the",
  "and",
  "or",
  "for",
  "of",
  "in",
  "a",
  "an",
  "to",
  "i",
  "v",
  "na",
  "s",
  "po",
  "dlya",
  "ili",
  "ot",
  "do",
  "kerak",
  "trebuetsya",
  "vakansiya",
]);

export function tokens(input: string): string[] {
  return normalize(input)
    .split(" ")
    .filter((t) => t.length > 1 && !STOP_WORDS.has(t));
}

export type PostLanguage = "uz_latn" | "uz_cyrl" | "ru" | "en" | "mixed";

const UZ_CYRL_LETTERS = /[ўқғҳЎҚҒҲ]/g;
const CYRILLIC = /[Ѐ-ӿ]/g;
const LATIN = /[a-zA-Z]/g;
const UZ_LATIN_MARKERS =
  /\b(va|uchun|bilan|kerak|ish|maosh|oylik|talablar|tajriba|yoki|bo'?lishi|ishga|xodim|so'?m|haqida|manzil|kompaniya)\b|[og][‘’ʻ']/gi;
const EN_MARKERS = /\b(the|and|with|we|you|are|requirements|experience|salary|job|company|apply)\b/gi;

/** Rough language of a post. Good enough to pick a reply language and to show a label. */
export function detectLanguage(text: string): PostLanguage {
  const cyr = text.match(CYRILLIC)?.length ?? 0;
  const lat = text.match(LATIN)?.length ?? 0;
  const total = cyr + lat;
  if (total === 0) return "mixed";
  if (cyr / total > 0.7) {
    const uzCyr = text.match(UZ_CYRL_LETTERS)?.length ?? 0;
    return uzCyr >= 2 ? "uz_cyrl" : "ru";
  }
  if (lat / total > 0.7) {
    const uz = text.match(UZ_LATIN_MARKERS)?.length ?? 0;
    const en = text.match(EN_MARKERS)?.length ?? 0;
    return uz >= en ? "uz_latn" : "en";
  }
  return "mixed";
}

// ── Contacts ────────────────────────────────────────────────────────────────

const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
// Uzbek numbers: +998 90 123 45 67, 998901234567, (90) 123-45-67, 90 123 45 67
const PHONE_RE = /(?:\+?998[\s()-]*)?\(?\d{2}\)?[\s-]*\d{3}[\s-]*\d{2}[\s-]*\d{2}\b/g;
const TG_USER_RE = /(?:^|[^\w@/.])@([a-zA-Z][a-zA-Z0-9_]{3,31})\b/g;
const TG_LINK_RE = /\bt\.me\/([a-zA-Z][a-zA-Z0-9_]{3,31})\b(?!\/\d)/g;
const URL_RE = /\bhttps?:\/\/[^\s<>"')]+/g;

export type Contacts = { emails: string[]; phones: string[]; telegram: string[]; urls: string[] };

/** +998XXXXXXXXX, or null. Uzbek operator and area codes never start with 0, 1 or 4, which rules out most IDs and dates. */
export function normalizePhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  const local = digits.length === 12 && digits.startsWith("998") ? digits.slice(3) : digits.length === 9 ? digits : null;
  return local && /^[235-9]/.test(local) ? `+998${local}` : null;
}

export function extractContacts(text: string): Contacts {
  const emails = new Set<string>();
  const phones = new Set<string>();
  const telegram = new Set<string>();
  const urls = new Set<string>();
  for (const m of text.matchAll(EMAIL_RE)) emails.add(m[0].toLowerCase());
  // Numbers inside links are IDs (hh.uz/vacancy/133257515), not phones.
  const plain = text.replace(EMAIL_RE, " ").replace(URL_RE, " ");
  for (const m of plain.matchAll(PHONE_RE)) {
    const p = normalizePhone(m[0]);
    if (p) phones.add(p);
  }
  for (const m of plain.matchAll(TG_USER_RE)) telegram.add(m[1]!.toLowerCase());
  for (const m of text.matchAll(TG_LINK_RE)) {
    const name = m[1]!.toLowerCase();
    if (!["joinchat", "addlist", "share", "s", "c", "proxy", "iv"].includes(name)) telegram.add(name);
  }
  for (const m of text.matchAll(URL_RE)) {
    const url = m[0].replace(/[.,;:!?]+$/, "");
    if (!/^https?:\/\/t\.me\//i.test(url)) urls.add(url);
  }
  return { emails: [...emails], phones: [...phones], telegram: [...telegram], urls: [...urls] };
}

export function stripPhones(text: string): string {
  return text.replace(PHONE_RE, (m) => (normalizePhone(m) ? " " : m));
}

/** Replace emails, phone numbers and long ID-like numbers before text leaves our servers. */
export function redactPersonalData(text: string): string {
  return text
    .replace(EMAIL_RE, "[email]")
    .replace(PHONE_RE, (m) => (normalizePhone(m) ? "[phone]" : m))
    .replace(/\b[A-Z]{2}\s?\d{7}\b/g, "[passport]")
    .replace(/\b\d{14}\b/g, "[id-number]")
    .replace(/\b(?:\d[ -]?){16}\b/g, "[card-number]");
}

/**
 * Replaces contacts with consistent fakes (the same phone always becomes the same fake), keeping their shape so
 * contact extraction still works on the result. Used to build shareable test data from real posts.
 * Handles in `keep` (public job channels) are left as they are.
 */
export function anonymizeContacts(text: string, keep: Set<string> = new Set()): string {
  const fakes = new Map<string, string>();
  const fake = (key: string, make: (n: number) => string) => {
    if (!fakes.has(key)) fakes.set(key, make(fakes.size + 1));
    return fakes.get(key)!;
  };
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    text
      .replace(EMAIL_RE, (m) => fake(`e:${m.toLowerCase()}`, (n) => `contact${n}@example.com`))
      .replace(PHONE_RE, (m) => {
        const phone = normalizePhone(m);
        return phone ? fake(`p:${phone}`, (n) => `+998 90 000 00 ${pad(n)}`) : m;
      })
      // "@name" not inside an email address, or a t.me/name link.
      .replace(/((?<![\w.])@|t\.me\/)([a-zA-Z][a-zA-Z0-9_]{3,31})\b/g, (m, prefix: string, handle: string) => {
        const h = handle.toLowerCase();
        if (keep.has(h) || ["joinchat", "addlist", "share", "proxy"].includes(h)) return m;
        return prefix + fake(`t:${h}`, (n) => `contact_${pad(n)}`);
      })
  );
}

/** Similarity of two strings by shared character trigrams (0..1). Mirrors Postgres pg_trgm. */
export function trigramSimilarity(a: string, b: string): number {
  const grams = (s: string) => {
    const set = new Set<string>();
    for (const word of normalize(s).split(" ")) {
      if (!word) continue;
      const padded = `  ${word} `;
      for (let i = 0; i < padded.length - 2; i++) set.add(padded.slice(i, i + 3));
    }
    return set;
  };
  const ga = grams(a);
  const gb = grams(b);
  if (ga.size === 0 || gb.size === 0) return 0;
  let shared = 0;
  for (const g of ga) if (gb.has(g)) shared++;
  return shared / (ga.size + gb.size - shared);
}

export function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

/** True when the text holds a control character (line breaks and tabs included) or DEL. */
export function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

/** The text without control characters (line breaks and tabs included) or DEL. */
export function stripControlChars(value: string): string {
  let out = "";
  for (const ch of value) {
    const code = ch.charCodeAt(0);
    if (code >= 0x20 && code !== 0x7f) out += ch;
  }
  return out;
}
