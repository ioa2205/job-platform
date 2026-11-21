/**
 * Blind input for the hiring assistant (HIRING_PLAN.md principle 4, H0). When the assistant reads a CV for an
 * employer, the model never receives the person's name, contacts, photo, age or birth date, marital status or
 * nationality.
 *
 * `blindText` builds plain text from the CV's working content only (headline, summary, experience, education,
 * projects, volunteering, skills, languages, certificates, achievements) plus the message body. It never reads the
 * name, contacts or photo fields; location is kept only down to the city. Inside that text it then replaces the
 * person's name, phone numbers, emails, @handles and links with placeholders, and removes age, birth-date, marital
 * status and nationality phrases. `removed` lists codes only, never the removed words.
 *
 * The result is untrusted input like any CV: prompts still tell the model to ignore instructions inside it.
 */
import type { ApplicationMaterials } from "../../../db/schema.js";
import { canonicalCity, detectCity } from "../../../lib/geo.js";
import { normalizePhone } from "../../../lib/text.js";

export type BlindCv = ApplicationMaterials["cv"];

export type BlindRemoval =
  "name" | "email" | "phone" | "handle" | "link" | "id_number" | "age" | "birth_date" | "marital_status" | "nationality";

export const PLACEHOLDERS = {
  name: "[name]",
  email: "[email]",
  phone: "[phone]",
  handle: "[handle]",
  link: "[link]",
  id_number: "[number]",
} as const;

// ── Contacts ────────────────────────────────────────────────────────────────

const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,}/gu;
// Links with a scheme, www., or a bare known host (t.me/x, linkedin.com/in/x, github.com/x, wa.me/…).
const LINK =
  /\b(?:https?:\/\/|www\.)[^\s<>"')\]]+|\b(?:t\.me|telegram\.me|wa\.me|linkedin\.com|github\.com|gitlab\.com|instagram\.com|facebook\.com|fb\.com|vk\.com|behance\.net|dribbble\.com|hh\.uz|hh\.ru)\/[^\s<>"')\]]*/giu;
const HANDLE = /(?<![\p{L}\p{N}_.@/])@[a-zA-Z][a-zA-Z0-9_]{2,31}\b/gu;
// Uzbek numbers in any common grouping (checked with normalizePhone), and international numbers written with "+".
// Years and periods ("2019-2021", "01.2019 – 03.2021") never match.
const PHONE_UZ = /(?<![\p{N}])(?:\+?998[\s()-]*)?\(?\d{2}\)?[\s-]*\d{3}[\s-]*\d{2}[\s-]*\d{2}(?![\p{N}])/gu;
const PHONE_INTL = /(?<![\p{N}])\+\d(?:[\s().-]?\d){7,14}(?![\p{N}])/gu;
// Passport series (AA1234567), 14-digit personal numbers (JShShIR / PINFL).
const ID_NUMBER = /\b[A-Z]{2}\s?\d{7}\b|\b\d{14}\b/g;

// ── Personal phrases (uz Latin and Cyrillic, ru, en) ────────────────────────

/** Apostrophes as typed in Uzbek Latin: ʻ ‘ ’ ʼ ' `. */
const A = "[\\u02BB\\u02BC\\u2018\\u2019'`]";
const DATE =
  "(?:\\d{1,2}[./-]\\d{1,2}[./-](?:19|20)\\d{2}|(?:19|20)\\d{2}(?:[./-]\\d{1,2}[./-]\\d{1,2})?|\\d{1,2}\\s+\\p{L}+\\s+(?:19|20)\\d{2})";
/**
 * The rest of a labelled value ("Nationality: Uzbek"), up to the end of the line, the next separator or the end of
 * the sentence (a period followed by a space; periods inside dates such as 12.03.1996 stay part of the value).
 */
const VALUE = "(?:[^\\n;|•.]|\\.(?=\\S)){0,60}";
const LABEL = "\\s*[:：-]\\s*";
const start = (source: string) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${source})`, "giu");

const BIRTH: RegExp[] = [
  // Labels: "Date of birth: 12.03.1996", "Дата рождения: …", "Tug‘ilgan sana: …", "Туғилган сана: …"
  start(`(?:date of birth|birth ?date|d\\.?o\\.?b\\.?|born)${LABEL}?(?:on |in )?${DATE}`),
  start(`(?:дата рождения|д\\.?\\s?р\\.?|родил(?:ся|ась))${LABEL}?(?:в )?${DATE}(?:\\s?(?:г\\.?|года?))?`),
  start(`tug${A}?ilgan(?:\\s(?:sana(?:si)?|yil(?:i)?|kun(?:i)?))?${LABEL}?${DATE}(?:[\\s-]*(?:yil(?:da)?|y\\.?))?`),
  start(`туғилган(?:\\s(?:сана(?:си)?|йил(?:и)?|кун(?:и)?))?${LABEL}?${DATE}(?:[\\s-]*(?:йил(?:да)?|й\\.?))?`),
  // "1996 г.р.", "1996-yilda tug‘ilgan", "1996 йилда туғилган"
  start(`(?:19|20)\\d{2}\\s?г\\.?\\s?р\\.?(?![\\p{L}])`),
  start(`(?:19|20)\\d{2}[\\s-]*(?:yil(?:da)?|йил(?:да)?)\\s+(?:tug${A}?ilgan|туғилган)(?:man|miz|ман|миз)?`),
  // A bare birth label with nothing parseable after it.
  start(`(?:date of birth|дата рождения|tug${A}?ilgan sana(?:si)?|туғилган сана(?:си)?)${LABEL}${VALUE}`),
];

const AGE_NUMBER = "(?:1[6-9]|[2-7]\\d|80)";
const AGE: RegExp[] = [
  start(`(?:age|aged)${LABEL}?${AGE_NUMBER}(?:\\s?(?:years?(?: old)?|y\\.?o\\.?))?`),
  start(`${AGE_NUMBER}\\s?(?:years? old|y\\.?o\\.?)`),
  // "28 лет" is an age unless it is about experience ("10 лет опыта", "опыт работы более 20 лет", "5 лет в продажах").
  start(
    `(?<!(?:опыт|стаж|в течение|более|свыше|около|почти|за)\\p{L}*\\s+(?:\\p{L}+\\s+){0,2})(?:возраст${LABEL}?)?${AGE_NUMBER}\\s?(?:лет|года?)(?!\\s*(?:опыт|стаж|работ|в\\s|на\\s|руковод|занима|подряд))`,
  ),
  start(`возраст${LABEL}${VALUE}`),
  start(`(?:yosh(?:im|i)?${LABEL}?)?${AGE_NUMBER}\\s?yosh(?:da|li|im)?(?![\\p{L}])`),
  start(`yosh(?:im|i)${LABEL}?${AGE_NUMBER}`),
  start(`(?:ёш(?:им|и)?${LABEL}?)?${AGE_NUMBER}\\s?ёш(?:да|ли|им)?(?![\\p{L}])`),
  start(`ёш(?:им|и)${LABEL}?${AGE_NUMBER}`),
];

const MARITAL: RegExp[] = [
  start(`(?:marital status|семейное положение|oilaviy holat(?:i)?|оилавий ҳолат(?:и)?)${LABEL}${VALUE}`),
  // "single" alone is too common in CVs ("single-page app", "single sign-on"); only "I am single" counts.
  start(`(?:married|unmarried|divorced|widowed)(?:,?\\s*(?:with\\s+)?\\d\\s+(?:children|kids))?(?![\\p{L}-])`),
  start(`(?:i am|i'm|status${LABEL})\\s*single(?![\\p{L}-])`),
  start(`(?:i have|i've got|have|has)\\s+(?:\\d|one|two|three|four)\\s+(?:children|kids|sons?|daughters?)(?![\\p{L}])`),
  start(`(?:женат|замужем|не замужем|не женат|холост|разведен[аы]?|разведён|вдов(?:ец|а))(?![\\p{L}])`),
  // "Есть двое детей", "имею 2 детей"; a teacher's "обучал 30 детей" stays.
  start(
    `(?:есть|имею)\\s+(?:\\d\\s+|двое\\s+|трое\\s+|четверо\\s+)?дет(?:ей|и)(?![\\p{L}])|(?:двое|трое|четверо)\\s+детей|дети${LABEL}${VALUE}`,
  ),
  start(
    `(?:uylangan|uylanmagan|turmush qurgan|turmush qurmagan|turmushga chiqqan|turmushga chiqmagan|ajrashgan|beva|oilali|bo${A}?ydoq)(?![\\p{L}])`,
  ),
  start(`(?:\\d+|ikki|uch|to${A}?rt)\\s+(?:nafar\\s+)?farzand(?:larim|lari|im|i)?|farzand(?:lar)?(?:im|i)?${LABEL}${VALUE}`),
  start(`(?:уйланган|уйланмаган|турмуш қурган|турмуш қурмаган|турмушга чиққан|турмушга чиқмаган|ажрашган|бева|оилали|бўйдоқ)(?![\\p{L}])`),
  start(`(?:\\d+|икки|уч|тўрт)\\s+(?:нафар\\s+)?фарзанд(?:ларим|лари|им|и)?`),
];

const NATIONALITY: RegExp[] = [
  start(`(?:nationality|ethnicity|национальность|millat(?:i)?|миллат(?:и)?)${LABEL}${VALUE}`),
  // "Uzbek by nationality", "по национальности узбек", "millatim o‘zbek"
  start(`\\p{L}+\\s+by (?:nationality|ethnicity)`),
  start(`по национальности\\s+\\p{L}+`),
  start(`millatim\\s+\\p{L}+(?:${A}\\p{L}+)?|миллатим\\s+\\p{L}+`),
];

// ── Building the text ───────────────────────────────────────────────────────

function cityOnly(location: string | null | undefined): string | null {
  if (!location?.trim()) return null;
  const city = detectCity(location) ?? null;
  if (city) return city;
  // Unknown places: keep the first part only ("Andijan, Bobur ko‘chasi 12" → "Andijan"), never a street.
  const first = location.split(/[,;\n]/)[0]!.trim();
  return first && !/\d/.test(first) && first.length <= 40 ? (canonicalCity(first) ?? first) : null;
}

type Entry = NonNullable<BlindCv["projects"]>[number];

function entryLines(entry: Entry): string[] {
  const where = cityOnly(entry.location);
  const head = [entry.title, entry.company].filter(Boolean).join(" — ");
  const meta = [entry.period, where].filter(Boolean).join("; ");
  return [`- ${head}${meta ? ` (${meta})` : ""}`, ...entry.bullets.map((b) => `  • ${b.text}`)];
}

function section(title: string, lines: string[]): string[] {
  const body = lines.map((l) => l.trimEnd()).filter((l) => l.trim());
  return body.length ? [`${title}:`, ...body, ""] : [];
}

/** The CV's working content as plain text, without the name, contacts, photo or address. Not yet redacted. */
export function cvContentText(cv: BlindCv, message?: string | null): string {
  const city = cityOnly(cv.location);
  const lines: string[] = [];
  if (cv.headline?.trim()) lines.push(`Headline: ${cv.headline.trim()}`);
  if (city) lines.push(`City: ${city}`);
  if (lines.length) lines.push("");
  lines.push(...section("Summary", cv.summary?.text ? [cv.summary.text] : []));
  lines.push(...section("Experience", cv.experience.flatMap(entryLines)));
  lines.push(
    ...section(
      "Education",
      cv.education.flatMap((e) => {
        const head = [e.title ?? e.text, e.institution].filter(Boolean).join(" — ");
        return [`- ${head}${e.period ? ` (${e.period})` : ""}`, ...(e.details ?? []).map((d) => `  • ${d}`)];
      }),
    ),
  );
  lines.push(...section("Projects", (cv.projects ?? []).flatMap(entryLines)));
  lines.push(...section("Volunteering", (cv.volunteering ?? []).flatMap(entryLines)));
  lines.push(...section("Skills", cv.skills.length ? [cv.skills.map((s) => s.text).join(", ")] : []));
  lines.push(
    ...section(
      "Languages",
      cv.languages.map((l) => `- ${l.text}`),
    ),
  );
  lines.push(
    ...section(
      "Certificates",
      cv.certificates.map((c) => `- ${c.text}`),
    ),
  );
  lines.push(
    ...section(
      "Achievements",
      (cv.achievements ?? []).map((a) => `- ${a.text}`),
    ),
  );
  if (message?.trim()) lines.push(...section("Message", [message.trim()]));
  return lines.join("\n").trim();
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Name parts worth replacing: letters only, at least 2 long; "o‘g‘li" / "qizi" style patronymic words included. */
export function nameTokens(...names: (string | null | undefined)[]): string[] {
  const tokens = new Set<string>();
  for (const name of names) {
    for (const part of (name ?? "").split(/[\s,.()"«»]+/)) {
      const token = part.replace(/^[-'‘’ʻʼ`]+|[-'‘’ʻʼ`]+$/g, "");
      if (token.length >= 2 && /^[\p{L}'‘’ʻʼ`-]+$/u.test(token)) tokens.add(token);
    }
  }
  // Longest first, so "Aliyeva" is replaced before "Ali".
  return [...tokens].sort((a, b) => b.length - a.length);
}

function nameRegExp(token: string): RegExp {
  const apostrophes = escapeRegExp(token).replace(/['‘’ʻʼ`]/g, "['‘’ʻʼ`]?");
  // Longer names keep their grammatical endings out too ("Aliyevning", "Иванова", "Karimovага").
  const suffix = token.length >= 4 ? "\\p{L}{0,5}" : "";
  return new RegExp(`(?<![\\p{L}\\p{N}])${apostrophes}${suffix}(?![\\p{L}\\p{N}])`, "giu");
}

/** Links that reach the person directly (messengers), as opposed to their work (a portfolio, a repository). */
const MESSENGER_LINK = /\b(?:https?:\/\/)?(?:www\.)?(?:t\.me|telegram\.me|wa\.me)\/[^\s<>"')\]]*/giu;

/**
 * Removes the ways to reach a person from a text: emails, Telegram handles, phone numbers and messenger links.
 * Names, work links and everything else stay. For an interviewer's view of a CV (HIRING_PLAN.md H12): they judge
 * the work and do not contact the person.
 */
export function redactContacts(text: string): string {
  return text
    .replace(MESSENGER_LINK, PLACEHOLDERS.link)
    .replace(EMAIL, PLACEHOLDERS.email)
    .replace(HANDLE, PLACEHOLDERS.handle)
    .replace(PHONE_UZ, (m) => (normalizePhone(m) ? PLACEHOLDERS.phone : m))
    .replace(PHONE_INTL, PLACEHOLDERS.phone);
}

/** Whether a link is a messenger contact (t.me, wa.me), which an interviewer's view leaves out. */
export const isMessengerLink = (url: string) => new RegExp(MESSENGER_LINK.source, "iu").test(url);

export type BlindResult = { text: string; removed: BlindRemoval[] };

/**
 * Redacts a text that may name the person: their name tokens, contacts, ID numbers and personal phrases.
 * `names` are the person's name as written (the CV's full name and, for a platform applicant, the snapshot's).
 */
export function redactPersonal(text: string, names: (string | null | undefined)[] = []): BlindResult {
  const removed = new Set<BlindRemoval>();
  const replace = (re: RegExp, code: BlindRemoval, by: string) => {
    text = text.replace(re, () => {
      removed.add(code);
      return by;
    });
  };
  // Order matters: links and emails before handles and phones, so their parts are not matched twice.
  replace(LINK, "link", PLACEHOLDERS.link);
  replace(EMAIL, "email", PLACEHOLDERS.email);
  replace(HANDLE, "handle", PLACEHOLDERS.handle);
  for (const re of BIRTH) replace(re, "birth_date", "");
  for (const re of AGE) replace(re, "age", "");
  replace(ID_NUMBER, "id_number", PLACEHOLDERS.id_number);
  text = text.replace(PHONE_UZ, (m) => {
    if (!normalizePhone(m)) return m;
    removed.add("phone");
    return PLACEHOLDERS.phone;
  });
  replace(PHONE_INTL, "phone", PLACEHOLDERS.phone);
  for (const re of MARITAL) replace(re, "marital_status", "");
  for (const re of NATIONALITY) replace(re, "nationality", "");
  for (const token of nameTokens(...names)) replace(nameRegExp(token), "name", PLACEHOLDERS.name);
  // Tidy what the removals left: empty brackets, doubled separators, trailing spaces.
  text = text
    .replace(/\(\s*[,;]?\s*\)/g, "")
    .replace(/[ \t]*([,;])(?:[ \t]*[,;])+/g, "$1")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { text, removed: [...removed].sort() };
}

/**
 * The text the assistant may read about an applicant: the CV's working content and the message body, with the
 * name, contacts, photo, address, age, birth date, marital status and nationality left out.
 */
export function blindText(cv: BlindCv, message?: string | null, options: { names?: (string | null | undefined)[] } = {}): BlindResult {
  return redactPersonal(cvContentText(cv, message), [cv.fullName, ...(options.names ?? [])]);
}
