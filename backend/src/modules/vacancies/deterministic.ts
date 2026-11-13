/**
 * Tier 1 deterministic filtering and structured template parsing for job posts.
 * Handles clear non-job posts (seekers, mentorships, ads, channel rubrics) and
 * recurring channel/key-value templates without spending LLM tokens.
 */
import type { ApplyMethod, Schedule, WorkFormat } from "../../db/schema.js";
import { canonicalCity, detectCity } from "../../lib/geo.js";
import { parseSalary, parseSalaryLine } from "../../lib/salary.js";
import { canonicalSkill, findSkills } from "../../lib/skills.js";
import {
  detectLanguage,
  extractContacts,
  normalize,
  normalizePhone,
  transliterate,
  type Contacts,
  type PostLanguage,
} from "../../lib/text.js";
import type { ExtractedVacancy, ExtractionResult, ListingInput } from "./extract.js";

const SPOKEN_LANGUAGES = new Set(["English", "Russian", "Uzbek", "Korean", "Turkish", "Chinese"]);

const HIRING_SIGNAL =
  /(xodim(?:lar)?\s+kerak|ishga\s+(?:taklif|qabul|olamiz)|bo['‘’ʻ]?sh\s+ish\s+o['‘’ʻ]?rn|vakansiya|ваканси|требует|требуются|приглашаем\s+на\s+работу|мы\s+ищем|в\s+команду|we\s+are\s+(?:hiring|looking\s+for)|join\s+our\s+team|o['‘’ʻ]?qituvchi\s+(?:taklif|kerak)|mentor\s+kerak|dars\s+bera\s+oladigan|(?:^|\n)[^\p{L}\d\n]*(?:lavozim|dolzhnost|должность|position|role)\s*[:\-–])/iu;

const SEEKER_OPENING =
  /^\s*(?:#[\p{L}\d_]+\s+)*(?:ish\s+joyi\s+kerak|ish\s+izlayapman|ish\s+qidiryapman|ищу\s+работу|в\s+поиске\s+работы|looking\s+for\s+a\s+job|open\s+to\s+work)\b/iu;

const USTOZ_NON_VACANCY = /^\s*(?:shogird\s+kerak|ustoz\s+kerak|sherik\s+kerak)\s*[:!]/im;

const SEEKER_TAGS = /(?:^|\s)#(?:rezyume|rezume|резюме|ishjoyikerak|ищуработу)\b/i;

const AD_PATTERNS =
  /(?:kursga\s+yozil|o['‘’ʻ]?quv\s+kurs|бесплатную\s+образовательную\s+программу|открыт\s+набор\s+на\s+.*программу|crash\s+course|career\s+fair|rezyumengizni\s+bepul\s+e['‘’ʻ]?lon\s+qiling|kanalimizdagi\s+e['‘’ʻ]?lon\s+orqali|kanalimizda\s+reklama|reklama\s+bo['‘’ʻ]?yicha|chegirma|skidka|tezkor\s+test|test\s+sizning\s+.*darajangizni)/iu;

const RUBRIC_OTHER_HEADER = /^\s*#(?:kayfiyat|foydali|mulohaza|motivatsiya|hikmat|tabrik|bayram)\b/im;
const HOLIDAY_OR_NEWS = /(?:bayrami\s+bilan|mustaqilligining\s+\d+\s+yilligi|muborakbod\s+etadi|qarori\b.*qabul\s+qilindi)/iu;

const MULTI_ROLE_HEADERS = /(?:^|\n)[^\p{L}\d\n]*(?:lavozim|должность|вакансия|position|role)\s*[:\-–]/giu;
const MULTI_BULLET_ROLES =
  /(?:^|\n)\s*(?:▪️|🔸|🔹|\d+[.)])\s*[^\n]{3,80}\n\s*(?:vazifalar|talablar|oylik|ish\s+vaqti|требования|обязанности)/giu;
const MULTI_LIST_HEADING = /(?:bo['‘’ʻ]?sh\s+ish\s+o['‘’ʻ]?rinlari|quyidagi\s+lavozimlarga|требуются\s+специалисты)\s*:/iu;

const FOOTER_LINE =
  /(?:kanalga\s+obuna|kanaliga\s+ulanish|kanalda\s+e['‘’ʻ]?lon\s+joylash|e['‘’ʻ]?lon\s+yoki\s+reklama|ish\s+oluvchi\s+va\s+beruvchilarni\s+uchrashtiramiz|@click_jobs\s*—|job\s+opportunities\s+for\s+students\s+and\s+graduates|^👉\s*@[a-z0-9_]+(?:\s|$))/i;

const TITLE_KV =
  /^(?:lavozim|vakansiya|bo['‘’ʻ]?sh\s+ish\s+o['‘’ʻ]?rni|mutaxassislik|yo['‘’ʻ]?nalish|вакансия|должность|позиция|position|role|job\s*title|vacancy)\s*[:\-–]\s*(.+)$/i;
const COMPANY_KV =
  /^(?:kompaniya(?:\s+nomi)?|idora|tashkilot|korxona|firma|ish\s+beruvchi|компания|организация|работодатель|company|employer)\s*[:\-–]\s*(.+)$/i;
const SALARY_KV =
  /^(?:maosh|oylik|ish\s+haqi|ish\s+haqqi|daromad|kunlik|зарплата|з\/п|зп|оплата|оклад|доход|salary|compensation|pay)\s*[:\-–]\s*(.+)$/i;
const LOCATION_KV = /^(?:shahar|hudud|manzil|joylashuv|город|локация|адрес|регион|city|location|address)\s*[:\-–]\s*(.+)$/i;
const FORMAT_KV =
  /^(?:ish\s+formati|ish\s+turi|ish\s+vaqti|ish\s+tartibi|ish\s+grafigi|формат\s+работы|формат|график\s+работы|график|занятость|work\s+format|format|schedule)\s*[:\-–]\s*(.+)$/i;
const EXP_KV = /^(?:tajriba|ish\s+tajribasi|daraja|опыт\s+работы|опыт|уровень|experience|level|seniority)\s*[:\-–]\s*(.+)$/i;
const SKILLS_KV =
  /^(?:texnologiya|texnologiyalar|ko['‘’ʻ]?nikmalar|stek|технологии|стек|навыки|skills|tech\s*stack|stack)\s*[:\-–]\s*(.+)$/i;
const APPLY_KV =
  /^(?:murojaat(?:\s+uchun)?|aloqa|rezyume|bog['‘’ʻ]?lanish|telefon|tel|telegram|контакты|для\s+отклика|откликнуться|резюме|связь|телефон|apply|how\s+to\s+apply|contact(?:s)?)\s*[:\-–]\s*(.*)$/i;

const SECTION_REQ =
  /^(?:talablar|nomzodga\s+talablar|talab\s+qilinadi|biz\s+kutamiz|требования(?:\s+к\s+кандидату)?|что\s+мы\s+ждем|requirements|core\s+competencies|what\s+we\s+(?:expect|are\s+looking\s+for))\b/i;
const SECTION_RESP =
  /^(?:vazifalar|majburiyatlar|ish\s+vazifalari|sizing\s+vazifangiz|sizning\s+vazifangiz|обязанности|основные\s+обязанности|задачи|чем\s+предстоит\s+заниматься|responsibilities|what\s+you\s+will\s+do|key\s+responsibilities)\b/i;
const SECTION_BEN =
  /^(?:sharoitlar|imtiyozlar|afzalliklar|biz\s+(?:taklif|nimani\s+taklif\s+qilamiz)|kompaniya\s+tomonidan|условия(?:\s+работы)?|мы\s+предлагаем|что\s+предлагаем|benefits|we\s+offer|what\s+we\s+offer|why\s+apply)\b/i;
const SECTION_STOP =
  /^(?:rezyume|rezume|resume|cv|anketa|telegram|tel|telefon|email|pochta|maosh|oylik|ish\s+haqi|kunlik|zarplata|manzil|lokatsiya|adres|mo['‘’ʻ]?ljal|ориентир|aloqa|kontakt|murojaat|grafik|ish\s+vaqti|ish\s+tartibi|ish\s+grafigi|qo['‘’ʻ]?shimcha|ish\s+holati)\b/i;

/** Removes channel promo footers so admin handles never become employer apply contacts. */
export function stripPromoFooter(text: string): string {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const kept: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.trim();
    if (/^—{6,}$/.test(line)) {
      const rest = lines.slice(i + 1).join("\n");
      if (/job\s+opportunities|@[a-z0-9_]+/i.test(rest)) break;
    }
    if (FOOTER_LINE.test(line)) continue;
    kept.push(lines[i]!);
  }
  return kept.join("\n").trim();
}

export function cleanLine(line: string): string {
  return line
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, "")
    .replace(/^(?:[\s•·*▪►✅☑✔✓➖🔹🔸–—-]|\uFE0F)+/u, "")
    .trim();
}

/** '"Ironex" kompaniyasi' → 'Ironex': outer quotes and Uzbek descriptors removed; legal forms (ООО, MChJ) kept. */
export function cleanCompany(name: string | null | undefined): string | null {
  let cleaned = (name ?? "").trim().replace(/\s+(kompaniyasi|korxonasi|tashkiloti|firmasi|guruhi|markazi|jamoasi)$/i, "");
  const quoted = /^["«“'‘](.+)["»”'’]$/.exec(cleaned);
  if (quoted && !/["«»“”]/.test(quoted[1]!)) cleaned = quoted[1]!;
  return cleaned.trim() || null;
}

export function explicitOfficeFormat(text: string, title: string): boolean {
  const withoutTitle = transliterate(text).replaceAll(transliterate(title), "");
  return /(?:work\s*format|format(?:\s*raboti)?|ish\s*formati)\s*[:\-–]?\s*(?:office|ofis)|(?:work(?:ing)?\s+(?:in|from|at)\s+(?:the\s+)?office|office[- ]based|on[- ]?site|ofisda|ofisdan|v\s+ofise|ofisniy|ofisnaya)/i.test(
    withoutTitle,
  );
}

export function detectWorkFormat(n: string): WorkFormat | null {
  if (/(gibrid|hybrid)/.test(n)) return "hybrid";
  if (/(masofaviy|masofadan|udalen|udalyon|remote|onlayn ish|online ish|uydan turib)/.test(n)) return "remote";
  if (/(oflayn|offline|ofis|ofisda|office|manzil|adres)/.test(n)) return "office";
  return null;
}

export function detectSchedule(n: string): Schedule | null {
  if (/(smena|smenali|shift|sutkali|smennik)/.test(n)) return "shift";
  if (/(yarim stavka|chastichn|part.?time|polstavki|yarim kun)/.test(n)) return "part_time";
  if (/(erkin grafik|svobodn\w* grafik|gibkiy grafik|flexible|moslashuvchan)/.test(n)) return "flexible";
  if (/(toliq stavka|toliq kun|toliq ish kun|polniy den|polnaya zanyatost|full.?time|5\/2|6\/1|09 00|9 00 18 00|9 00 dan 18 00)/.test(n))
    return "full_time";
  return null;
}

export function detectExperience(n: string): number | null {
  const patterns = [
    /(\d+(?:[.,]\d)?)\s*(?:yil|yildan|yillik)\s*(?:ortiq\s*)?(?:ish\s*)?tajriba/,
    /tajriba\w*\s*[:-]?\s*(?:kamida\s*)?(\d+(?:[.,]\d)?)\s*(?:yil|oy)/,
    /opit\w*\s*(?:raboti\s*)?(?:ot\s*)?(\d+(?:[.,]\d)?)\s*(?:let|goda|god)/,
    /(\d+)\+?\s*years?\s*(?:of\s*)?experience/,
  ];
  for (const re of patterns) {
    const m = n.match(re);
    if (m) {
      const value = Number(m[1]!.replace(",", "."));
      return /oy\b/.test(m[0]) ? Math.round((value / 12) * 10) / 10 : value;
    }
  }
  if (/(tajribasiz|tajriba shart emas|bez opita|opit ne obyazatelen|no experience)/.test(n)) return 0;
  return null;
}

/**
 * How to apply. The model's contacts win when it found any; otherwise local contacts are used,
 * keeping generic URLs only when nothing else exists.
 */
export function mergeApplyMethods(fromModel: ApplyMethod[], contacts: Contacts): ApplyMethod[] {
  const out: ApplyMethod[] = [];
  const seen = new Set<string>();
  const add = (m: ApplyMethod) => {
    const raw = m.value.trim();
    const value = m.type === "telegram" ? raw.replace(/^@/, "").toLowerCase() : m.type === "phone" ? (normalizePhone(raw) ?? raw) : raw;
    const key = `${m.type}:${value.toLowerCase()}`;
    if (!value || seen.has(key)) return;
    seen.add(key);
    out.push({ type: m.type, value });
  };
  for (const m of fromModel) add(m);
  if (out.length) return out.slice(0, 10);
  const links: ApplyMethod[] = [];
  for (const u of contacts.urls) {
    if (/forms\.gle|docs\.google\.com\/forms|forms\.clickup\.com/.test(u)) add({ type: "form", value: u });
    else if (/^https?:\/\/([\w-]+\.)*hh\.(uz|ru|kz)(\/|$)/i.test(u)) add({ type: "hh", value: u });
    else links.push({ type: "url", value: u });
  }
  for (const t of contacts.telegram) add({ type: "telegram", value: t });
  for (const e of contacts.emails) add({ type: "email", value: e });
  for (const p of contacts.phones) add({ type: "phone", value: p });
  if (!out.length) links.forEach(add);
  return out.slice(0, 10);
}

function badTitle(title: string | null): boolean {
  if (!title) return true;
  const trimmed = title.trim();
  if (trimmed.length < 2 || trimmed.length > 120) return true;
  return /^(?:xodim(?:lar)? kerak|ishga taklif|vakansiya|вакансия|требуется|vacancy|diqqat|внимание)[!.\s]*$/i.test(trimmed);
}

function hasMultipleRoles(text: string): boolean {
  if ((text.match(MULTI_ROLE_HEADERS)?.length ?? 0) >= 2) return true;
  if ((text.match(MULTI_BULLET_ROLES)?.length ?? 0) >= 2) return true;
  const listHeading = text.match(MULTI_LIST_HEADING);
  if (listHeading) {
    const after = text.slice((listHeading.index ?? 0) + listHeading[0].length).split(/\n\s*\n/)[0] ?? "";
    const bullets = after
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l.length > 2 && !/^ish\s+tartibi/i.test(l));
    if (bullets.length >= 2) return true;
  }
  return false;
}

function splitSkillsAndLanguages(text: string, extraSkills: string[] = []): { skills: string[]; languagesRequired: string[] } {
  const merged = [...new Set([...extraSkills.map(canonicalSkill), ...findSkills(text)])];
  return {
    skills: merged.filter((s) => !SPOKEN_LANGUAGES.has(s)).slice(0, 30),
    languagesRequired: merged.filter((s) => SPOKEN_LANGUAGES.has(s)),
  };
}

function extractSections(lines: string[]): { requirements: string[]; responsibilities: string[]; benefits: string[] } {
  const requirements: string[] = [];
  const responsibilities: string[] = [];
  const benefits: string[] = [];
  let section: "req" | "resp" | "ben" | null = null;
  for (const raw of lines) {
    const line = cleanLine(raw);
    if (!line) continue;
    const stripped = line.replace(/[:\-–]$/, "").trim();
    if (SECTION_REQ.test(stripped)) {
      section = "req";
      continue;
    }
    if (SECTION_RESP.test(stripped)) {
      section = "resp";
      continue;
    }
    if (SECTION_BEN.test(stripped)) {
      section = "ben";
      continue;
    }
    if (SECTION_STOP.test(line) || TITLE_KV.test(line) || COMPANY_KV.test(line) || APPLY_KV.test(line)) {
      section = null;
      continue;
    }
    if (section && line.length > 2 && line.length < 300 && !line.startsWith("#")) {
      (section === "req" ? requirements : section === "resp" ? responsibilities : benefits).push(line);
    }
  }
  return {
    requirements: requirements.slice(0, 20),
    responsibilities: responsibilities.slice(0, 20),
    benefits: benefits.slice(0, 20),
  };
}

function buildVacancy(params: {
  title: string;
  company: string | null;
  salaryTextSource: string;
  citySource: string | null;
  locationText: string | null;
  workFormatText: string;
  scheduleText: string;
  experienceText: string;
  requirements: string[];
  responsibilities: string[];
  benefits: string[];
  extraSkills?: string[];
  fullBody: string;
  lang: PostLanguage;
}): ExtractedVacancy {
  const salary = parseSalary(params.salaryTextSource) ?? parseSalaryLine(params.salaryTextSource);
  const effectiveSalary = salary.min !== null || salary.max !== null || salary.negotiable ? salary : parseSalary(params.fullBody);
  const city =
    (params.citySource ? (canonicalCity(params.citySource) ?? detectCity(params.citySource)) : null) ?? detectCity(params.fullBody);
  const normBody = normalize(`${params.workFormatText}\n${params.fullBody}`);
  const normSched = normalize(`${params.scheduleText}\n${params.fullBody}`);
  const { skills, languagesRequired } = splitSkillsAndLanguages(params.fullBody, params.extraSkills);
  const contacts = extractContacts(params.fullBody);
  return {
    title: params.title.trim().slice(0, 200),
    company: cleanCompany(params.company),
    salaryMin: effectiveSalary.min,
    salaryMax: effectiveSalary.max,
    salaryCurrency: effectiveSalary.currency,
    salaryPeriod: effectiveSalary.min !== null || effectiveSalary.max !== null ? effectiveSalary.period : null,
    salaryGross: null,
    salaryNegotiable: effectiveSalary.negotiable,
    salaryText: effectiveSalary.text,
    city,
    locationText: params.locationText,
    workFormat: detectWorkFormat(normBody),
    schedule: detectSchedule(normSched),
    experienceYearsMin: detectExperience(normalize(`${params.experienceText}\n${params.fullBody}`)),
    requirements: params.requirements,
    responsibilities: params.responsibilities,
    benefits: params.benefits,
    skills,
    languagesRequired,
    applyMethods: mergeApplyMethods([], contacts),
    deadline: null,
    postLanguage: params.lang,
    redFlags: [],
  };
}

// ── Channel & Format Parsers ────────────────────────────────────────────────

/** Parser A: @UstozShogird `Xodim kerak:` template. */
function parseUstozShogird(body: string, lang: PostLanguage): ExtractedVacancy | null {
  if (!/^\s*xodim\s+kerak\s*:/im.test(body) || !/(?:^|\n)[^\p{L}\d\n]*idora\s*:/imu.test(body)) return null;
  const lines = body.split("\n");
  let company: string | null = null;
  let techRaw: string | null = null;
  let cityRaw: string | null = null;
  let workTimeRaw = "";
  let salaryLine = "";
  let explicitTitle: string | null = null;
  let inExtra = false;
  const extraLines: string[] = [];

  for (const rawLine of lines) {
    const line = cleanLine(rawLine);
    if (!line) continue;
    if (/^lavozim\s*:/i.test(line)) {
      explicitTitle = line.slice(line.indexOf(":") + 1).trim();
      inExtra = false;
    } else if (/^idora\s*:/i.test(line)) {
      company = line.slice(line.indexOf(":") + 1).trim();
      inExtra = false;
    } else if (/^texnologiya\s*:/i.test(line)) {
      techRaw = line.slice(line.indexOf(":") + 1).trim();
      inExtra = false;
    } else if (/^hudud\s*:/i.test(line)) {
      cityRaw = line.slice(line.indexOf(":") + 1).trim();
      inExtra = false;
    } else if (/^ish\s+vaqti\s*:/i.test(line)) {
      workTimeRaw = line.slice(line.indexOf(":") + 1).trim();
      inExtra = false;
    } else if (/^maosh\s*:/i.test(line)) {
      salaryLine = rawLine.trim();
      inExtra = false;
    } else if (/^qo['‘’ʻ`]?shimcha\s*:/i.test(line)) {
      const rest = line.slice(line.indexOf(":") + 1).trim();
      if (rest) extraLines.push(rest);
      inExtra = true;
    } else if (/^(?:telegram|aloqa|mas['‘’ʻ]?ul|murojaat\s+vaqti|#)/i.test(line)) {
      inExtra = false;
    } else if (inExtra) {
      extraLines.push(rawLine);
    }
  }

  const extraText = extraLines.join("\n");
  let title = explicitTitle;
  if (
    !title &&
    techRaw &&
    /(?:administratori|developer|engineer|dizayner|designer|buxgalter|menejer|manager|o['‘’ʻ]?qituvchi|mentor|usta|analitik)/i.test(techRaw)
  ) {
    title = techRaw;
  }
  if (!title && extraText) {
    const roleMatch =
      extraText.match(
        /([^\n.!?,]{2,50}?\b(?:o['‘’ʻ]?qituvchi(?:si)?|mentor|dasturchi(?:si)?|mutaxassis(?:i)?|administratori|developer|engineer))\s+(?:taklif qiladi|kerak)/i,
      ) ?? extraText.match(/\b(it[- ]o['‘’ʻ]?qituvchi(?:si)?|mentor)\b/i);
    if (roleMatch) {
      const candidate = roleMatch[1]!.replace(/^(?:uchun|va|yaxshi\s+bo['‘’ʻ]?lgan|egallagan)\s+/i, "").trim();
      if (candidate.length >= 4 && candidate.length <= 80 && !/\b(?:bo['‘’ʻ]?lgan|oladigan)\b/i.test(candidate)) {
        title = candidate;
      }
    }
    if (!title && /dars\s+bera\s+oladigan/i.test(extraText)) {
      const firstTech = techRaw?.split(",")[0]?.trim();
      title = firstTech ? `${firstTech} o'qituvchisi` : "O'qituvchi";
    }
  }
  if (!title && techRaw) {
    const primary = techRaw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 2)
      .join(" / ");
    if (primary) title = `${primary} dasturchi`;
  }
  if (!title || badTitle(title)) return null;

  const sections = extractSections(extraLines);
  const extraSkills = techRaw
    ? techRaw
        .split(/[,;/]/)
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
  const v = buildVacancy({
    title,
    company,
    salaryTextSource: salaryLine || body,
    citySource: cityRaw,
    locationText: cityRaw,
    workFormatText: `${workTimeRaw}\n${extraText}`,
    scheduleText: workTimeRaw,
    experienceText: extraText,
    requirements: sections.requirements,
    responsibilities: sections.responsibilities,
    benefits: sections.benefits,
    extraSkills,
    fullBody: body,
    lang,
  });
  return v.applyMethods.length > 0 && (v.company || v.city || v.salaryMin !== null || v.salaryNegotiable) ? v : null;
}

/** Parser B: @click_jobs em-dash (`— Kompaniya:`) template. */
function parseClickJobs(body: string, lang: PostLanguage): ExtractedVacancy | null {
  if (!/(?:^|\n)\s*[—–-]\s*kompaniya\s*:/im.test(body)) return null;
  if (!/(?:^|\n)\s*[—–-]\s*(?:ish\s+holati|hudud|ish\s+turi|maosh|talablar|murojaat\s+uchun)\s*:/im.test(body)) return null;
  const lines = body
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const firstLine = cleanLine(lines[0] ?? "");
  const title = firstLine
    .replace(/\s*\([^)]*(?:tilida|bo['‘’ʻ]?limiga|ayol-qizlar)[^)]*\)\s*$/i, "")
    .replace(/\s*kerak!*$/i, "")
    .replace(/!+\s*$/, "")
    .replace(/\s*\([^)]*(?:tilida|bo['‘’ʻ]?limiga|ayol-qizlar)[^)]*\)\s*$/i, "")
    .trim();
  if (badTitle(title)) return null;

  let company: string | null = null;
  let cityRaw: string | null = null;
  let workTypeRaw = "";
  let salaryLine = "";
  for (const line of lines.slice(1)) {
    const cleaned = cleanLine(line);
    if (/^kompaniya\s*:/i.test(cleaned)) company = cleaned.slice(cleaned.indexOf(":") + 1).trim();
    else if (/^hudud\s*:/i.test(cleaned)) cityRaw = cleaned.slice(cleaned.indexOf(":") + 1).trim();
    else if (/^ish\s+turi\s*:/i.test(cleaned)) workTypeRaw = cleaned.slice(cleaned.indexOf(":") + 1).trim();
    else if (/^maosh\s*:/i.test(cleaned)) salaryLine = line;
  }
  const sections = extractSections(lines);
  const v = buildVacancy({
    title,
    company,
    salaryTextSource: salaryLine || body,
    citySource: cityRaw,
    locationText: cityRaw,
    workFormatText: workTypeRaw,
    scheduleText: workTypeRaw,
    experienceText: body,
    requirements: sections.requirements,
    responsibilities: sections.responsibilities,
    benefits: sections.benefits,
    fullBody: body,
    lang,
  });
  return v.company && v.applyMethods.length > 0 ? v : null;
}

/** Parser C: @toshkent_ish `#ish` announcement template (UZ & RU). */
function parseToshkentIsh(body: string, lang: PostLanguage): ExtractedVacancy | null {
  const isTaggedIsh = /^\s*#ish\b/im.test(body);
  const quotedHeader = body.match(
    /["«“]([^"»”\n]{2,80})["»”]\s*(?:kompaniyasi(?:ga)?|jamoasi(?:ga)?|mchj\s+jamoasiga|firmasi(?:ga)?|korxonasi(?:ga)?|markazi(?:ga)?|do['‘’ʻ]?koniga)\s+([^\n.!?]+?)\s+(?:ishga\s+taklif\s+qilinadi|kerak)\b/i,
  );
  const plainOrgHeader = body.match(
    /(?:^|\n)(?!#)([^\n":]{3,60}?\b(?:kompaniyasiga|jamoasiga|firmasiga|korxonasiga|markaziga|xonaga))\s+([^\n.!?]+?)\s+(?:ishga\s+taklif\s+qilinadi|kerak)\b/im,
  );
  const ruHeader = body.match(/в\s+компанию\s+["«“]?([^"»”\n]{2,80}?)["»”]?\s+требуется\s+([^\n.!]+)/i);
  const genericHeader = body.match(/(?:^|\n)(?!#)([^\n.:]{3,70}?)\s+ishga\s+taklif\s+qilinadi\b/im);

  if (!isTaggedIsh && !quotedHeader && !ruHeader) return null;

  let company: string | null = null;
  let title: string | null = null;
  if (quotedHeader) {
    company = quotedHeader[1]!.trim();
    title = quotedHeader[2]!.trim();
  } else if (ruHeader) {
    company = ruHeader[1]!.trim();
    title = ruHeader[2]!.trim();
  } else if (plainOrgHeader) {
    title = plainOrgHeader[2]!.trim();
  } else if (genericHeader) {
    title = genericHeader[1]!.trim();
  }
  if (badTitle(title)) return null;

  const lines = body.split("\n");
  const salaryLines: string[] = [];
  let cityRaw: string | null = null;
  let scheduleRaw = "";
  for (const rawLine of lines) {
    const line = cleanLine(rawLine);
    if (!line) continue;
    if (/^(?:oylik|kunlik|maosh|зарплата)\s*[:\-–]?/i.test(line)) salaryLines.push(rawLine);
    else if (/^(?:manzil|lokatsiya|локация|адрес|hudud)\s*[:\-–]/i.test(line)) cityRaw = line.slice(line.indexOf(":") + 1).trim();
    else if (/^(?:ish\s+vaqti|ish\s+grafigi|график)\s*[:\-–]/i.test(line)) scheduleRaw = line;
  }
  const sections = extractSections(lines);
  const v = buildVacancy({
    title: title!,
    company,
    salaryTextSource: salaryLines.join("\n") || body,
    citySource: cityRaw,
    locationText: cityRaw,
    workFormatText: `${cityRaw ?? ""}\n${body}`,
    scheduleText: scheduleRaw,
    experienceText: body,
    requirements: sections.requirements,
    responsibilities: sections.responsibilities,
    benefits: sections.benefits,
    fullBody: body,
    lang,
  });
  return v.applyMethods.length > 0 && (v.company || v.city || v.salaryMin !== null || v.salaryNegotiable || v.requirements.length > 0)
    ? v
    : null;
}

/** Parser D: Generic structured key-value post (`Lavozim:` / `Вакансия:` / `Position:` etc.). */
function parseKeyValue(body: string, lang: PostLanguage): ExtractedVacancy | null {
  const lines = body.split("\n");
  let title: string | null = null;
  let company: string | null = null;
  const salaryLines: string[] = [];
  let cityRaw: string | null = null;
  const formatLines: string[] = [];
  const expLines: string[] = [];
  const extraSkills: string[] = [];
  let structuredCount = 0;

  for (const rawLine of lines) {
    const line = cleanLine(rawLine);
    if (!line) continue;
    const titleMatch = line.match(TITLE_KV);
    if (titleMatch && !title) {
      title = titleMatch[1]!.trim();
      continue;
    }
    const companyMatch = line.match(COMPANY_KV);
    if (companyMatch && !company) {
      company = companyMatch[1]!.trim();
      structuredCount++;
      continue;
    }
    if (SALARY_KV.test(line)) {
      salaryLines.push(rawLine);
      structuredCount++;
      continue;
    }
    const locationMatch = line.match(LOCATION_KV);
    if (locationMatch && !cityRaw) {
      cityRaw = locationMatch[1]!.trim();
      structuredCount++;
      continue;
    }
    const formatMatch = line.match(FORMAT_KV);
    if (formatMatch) {
      formatLines.push(formatMatch[1]!.trim());
      structuredCount++;
      continue;
    }
    const expMatch = line.match(EXP_KV);
    if (expMatch) {
      expLines.push(expMatch[1]!.trim());
      structuredCount++;
      continue;
    }
    const skillsMatch = line.match(SKILLS_KV);
    if (skillsMatch) {
      extraSkills.push(
        ...skillsMatch[1]!
          .split(/[,;/]/)
          .map((s) => s.trim())
          .filter(Boolean),
      );
      structuredCount++;
    }
  }

  if (badTitle(title) || structuredCount < 2) return null;
  const sections = extractSections(lines);
  const v = buildVacancy({
    title: title!,
    company,
    salaryTextSource: salaryLines.join("\n") || body,
    citySource: cityRaw,
    locationText: cityRaw,
    workFormatText: formatLines.join("\n"),
    scheduleText: formatLines.join("\n"),
    experienceText: expLines.join("\n"),
    requirements: sections.requirements,
    responsibilities: sections.responsibilities,
    benefits: sections.benefits,
    extraSkills,
    fullBody: body,
    lang,
  });
  return v.applyMethods.length > 0 ? v : null;
}

// ── Public Tier 1 Entrypoint ────────────────────────────────────────────────

/**
 * Deterministic first-pass classifier & parser.
 * Returns an ExtractionResult when confident (0 LLM calls), or null to delegate
 * unstructured/ambiguous/image-dependent posts to the cheap LLM fallback.
 */
export function deterministicExtract(input: ListingInput): ExtractionResult | null {
  const rawText = input.text.trim();
  const hasImages = input.images.length > 0;
  if (!rawText && !hasImages) return { kind: "other", vacancies: [], extractedBy: "heuristic" };
  if (!rawText && hasImages) return null;

  const lang = detectLanguage(rawText);
  const body = stripPromoFooter(rawText);
  const hasHiring = HIRING_SIGNAL.test(body);

  // Image-heavy posts with short text need the vision-capable Lite model unless clearly non-job without hiring signals.
  if (hasImages && rawText.length < 300) {
    if (RUBRIC_OTHER_HEADER.test(body) && !hasHiring) return { kind: "other", vacancies: [], extractedBy: "heuristic" };
    return null;
  }

  // 1. Deterministic Non-Job Filtering (zero LLM calls).
  if (USTOZ_NON_VACANCY.test(body) && !/^\s*xodim\s+kerak\s*:/im.test(body)) {
    return { kind: "job_seeker", vacancies: [], extractedBy: "heuristic" };
  }
  if ((SEEKER_OPENING.test(body) || SEEKER_TAGS.test(body)) && !hasHiring) {
    return { kind: "job_seeker", vacancies: [], extractedBy: "heuristic" };
  }
  if (/(?:^|\s)#xodim\b/i.test(body) && !/^\s*xodim\s+kerak\s*:/im.test(body) && !/(?:^|\n)[^\p{L}\d\n]*idora\s*:/imu.test(body)) {
    return { kind: "job_seeker", vacancies: [], extractedBy: "heuristic" };
  }
  if (!hasHiring && AD_PATTERNS.test(body)) {
    return { kind: "advertisement", vacancies: [], extractedBy: "heuristic" };
  }
  if (!hasHiring && (RUBRIC_OTHER_HEADER.test(body) || HOLIDAY_OR_NEWS.test(body))) {
    return { kind: "other", vacancies: [], extractedBy: "heuristic" };
  }
  if (!hasHiring && body.length < 25) {
    return { kind: "other", vacancies: [], extractedBy: "heuristic" };
  }

  // 2. Multi-job digests delegate to Gemini Flash Lite so each role and its contacts stay separate.
  if (hasMultipleRoles(body)) return null;

  // 3. Deterministic Channel Template & Key-Value Parsers (zero LLM calls).
  const parsed = parseUstozShogird(body, lang) ?? parseClickJobs(body, lang) ?? parseToshkentIsh(body, lang) ?? parseKeyValue(body, lang);

  if (parsed) {
    return { kind: "vacancy", vacancies: [parsed], extractedBy: "heuristic" };
  }

  // Unstructured or incomplete posts fall back to Tier 2 (gemini-3.1-flash-lite).
  return null;
}

// ── Last-Resort Heuristic Extractor (No AI Provider Configured / Permanent Failure) ──

const HEURISTIC_SEEKER =
  /(ish joyi kerak|ish qidir|ishga kirmoqchi|ishu rabotu|ishchu rabotu|rezyume\s*:|looking for a job|open to work|#rezyume|#ishjoyikerak|#ishchi)/;
const HEURISTIC_VACANCY =
  /(\w{3,} kerak\b|ishem|nujen|nujna|v komandu|ishga taklif|xodim kerak|xodimlar kerak|vakansiya|vakansii|trebuetsya|trebuyutsya|ishga qabul|hiring|we are looking|join our team|ishga olamiz|kerak bolgan xodim|ish orni|position|lavozim|#vakansiya|#xodim)/;
const HEURISTIC_AD = /(kursga yozil|kurs boshlanadi|chegirma|aksiya|skidka|nabor na kurs|kurslari|reklama)/;

export function heuristicExtract(input: ListingInput): ExtractionResult {
  const deterministic = deterministicExtract(input);
  if (deterministic) return deterministic;

  const text = stripPromoFooter(input.text) || input.text;
  const n = normalize(text);
  const lang = detectLanguage(text);
  if (HEURISTIC_SEEKER.test(n) && !/(xodim kerak|vakansiya|trebuetsya)/.test(n))
    return { kind: "job_seeker", vacancies: [], extractedBy: "heuristic" };
  if (!HEURISTIC_VACANCY.test(n))
    return { kind: HEURISTIC_AD.test(n) ? "advertisement" : "other", vacancies: [], extractedBy: "heuristic" };

  const lines = text.split(/\n+/).map(cleanLine).filter(Boolean);
  let title: string | null = null;
  let company: string | null = null;

  for (const line of lines) {
    const labelForm = transliterate(line).replace(/[‘’ʻʼ`']/g, "");
    const t = labelForm.match(
      /^(lavozim|vakansiya|kasb|dolzhnost|position|role|mutaxassislik|yonalish|texnologiya|trebuetsya)\s*[:\-–]\s*(.+)$/,
    );
    if (t && !title) title = line.slice(line.search(/[:\-–]/) + 1).trim();
    const c = labelForm.match(
      /^(kompaniya|tashkilot|idora|firma|korxona|kompaniya nomi|company|employer|rabotodatel|organizatsiya|ish beruvchi)\s*[:\-–]\s*(.+)$/,
    );
    if (c && !company) company = line.slice(line.search(/[:\-–]/) + 1).trim();
  }
  if (!company) {
    const quoted =
      text.match(
        /["«“„']([^"»”'\n]{2,60})["»”']\s*(?:kompaniya|mchj|mas'?uliyati|korxona|tashkiloti|o[‘'ʻ]?quv markaz|klinika|bank|ооо|компани)/i,
      ) ?? text.match(/(?:ООО|MChJ|МЧЖ|АО|AJ|XK|ЧП)\s*["«“]([^"»”\n]{2,60})["»”]/i);
    if (quoted) company = quoted[1]!.trim();
  }
  if (!title) {
    const cleanTitle = (line: string) =>
      line
        .replace(/^(xodim(lar)? kerak|vakansiya|вакансия|требуется|trebuetsya|hiring|we are hiring|diqqat|внимание)[!:.\s-]*/i, "")
        .replace(/#\S+/g, "")
        .replace(/^.*?["»”']\s*(?:kompaniyasi(?:ga|da)?|korxonasi(?:ga)?|tashkilotiga|o[‘'ʻ]?quv markazi(?:ning|ga)?|mchj(?:ga)?)\s+/i, "")
        .replace(/\s*(?:ishga\s+)?(?:taklif\s+(?:qilinadi|qiladi|etiladi|qilamiz|etamiz)|kerak|qabul qilinadi|ishga olinadi)[!.\s]*$/i, "")
        .trim();
    const candidates = lines.filter((l) => !/^#/.test(l) && normalize(l).length > 2).slice(0, 3);
    title = candidates.map(cleanTitle).find((t) => t.length > 2) ?? candidates[0] ?? "Vacancy";
  }

  const sections = extractSections(lines);
  return {
    kind: "vacancy",
    extractedBy: "heuristic",
    vacancies: [
      buildVacancy({
        title,
        company,
        salaryTextSource: text,
        citySource: null,
        locationText: null,
        workFormatText: text,
        scheduleText: text,
        experienceText: text,
        requirements: sections.requirements,
        responsibilities: sections.responsibilities,
        benefits: sections.benefits,
        fullBody: text,
        lang,
      }),
    ],
  };
}
