/**
 * HeadHunter (hh.uz) through the official API (https://api.hh.ru, host=hh.uz, area 97 = Uzbekistan).
 *
 * HH vacancies are structured, so they are mapped field by field instead of going through AI extraction:
 * salary with its real period, city, work format, schedule, experience, key skills and languages come from
 * HH; requirements, duties and benefits come from the description's sections. Verified live on 28 Sep 2026.
 */
import * as cheerio from "cheerio";
import { config } from "../../config.js";
import type { ApplyMethod, Currency, SalaryPeriod, Schedule, WorkFormat } from "../../db/schema.js";
import { canonicalCity } from "../../lib/geo.js";
import { canonicalSkill, findSkills } from "../../lib/skills.js";
import { detectLanguage, normalize, normalizePhone } from "../../lib/text.js";
import type { ExtractedVacancy } from "../vacancies/extract.js";
import { hhGet } from "./hh-auth.js";

type Named = { id: string; name: string };

export type HhVacancy = {
  id: string;
  name: string;
  alternate_url: string;
  published_at: string;
  archived?: boolean;
  closed_for_applicants?: boolean;
  employer?: { name?: string; trusted?: boolean } | null;
  area?: Named | null;
  address?: { raw?: string | null } | null;
  salary_range?: HhSalary | null;
  salary?: HhSalary | null;
  experience?: Named | null;
  schedule?: Named | null;
  employment_form?: Named | null;
  work_format?: Named[] | null;
  work_schedule_by_days?: Named[] | null;
  working_hours?: Named[] | null;
  night_shifts?: boolean | null;
  key_skills?: { name: string }[];
  languages?: (Named & { level?: Named })[];
  contacts?: { email?: string | null; phones?: { country?: string; city?: string; number?: string; formatted?: string }[] | null } | null;
  response_url?: string | null;
  snippet?: { requirement?: string | null; responsibility?: string | null } | null;
  description?: string;
};

type HhSalary = { from?: number | null; to?: number | null; currency?: string | null; gross?: boolean | null; mode?: Named | null };

export type HhItem = { id: string; url: string; text: string; postedAt: Date };

const vacancyUrl = (id: string, host = config.HH_HOST) => `https://${host}/vacancy/${id}`;

/** Which HeadHunter site and region a source reads. Uzbekistan by default; other countries via source settings. */
export type HhScope = { host: string; area: string };
export const UZBEKISTAN: HhScope = { host: config.HH_HOST, area: "97" };

/** Vacancies published after `since` in the scope's region, newest first, up to `pages` × 100 (HH caps depth at 2000). */
export async function fetchHhVacancies(since: Date | null, pages = 10, scope: HhScope = UZBEKISTAN): Promise<HhItem[]> {
  const items: HhItem[] = [];
  for (let page = 0; page < pages; page++) {
    const params = new URLSearchParams({
      host: scope.host,
      area: scope.area,
      per_page: "100",
      page: String(page),
      order_by: "publication_time",
    });
    if (since) params.set("date_from", since.toISOString().replace(/\.\d{3}Z$/, "+0000"));
    const body = await hhGet<{ items: HhVacancy[]; pages: number }>("/vacancies", params);
    for (const v of body.items)
      items.push({ id: v.id, url: vacancyUrl(v.id, scope.host), text: hhToText(v), postedAt: new Date(v.published_at) });
    if (page + 1 >= body.pages) break;
  }
  return items;
}

export async function fetchHhVacancy(id: string): Promise<HhVacancy> {
  if (!/^\d+$/.test(id)) throw new Error(`Invalid HH vacancy id: ${id}`);
  return hhGet<HhVacancy>(`/vacancies/${id}`, new URLSearchParams({ host: config.HH_HOST }));
}

// ── Mapping ────────────────────────────────────────────────────────────────

const CURRENCIES: Record<string, Currency> = { UZS: "UZS", USD: "USD", EUR: "EUR", RUR: "RUB", RUB: "RUB" };
const PERIODS: Record<string, SalaryPeriod> = { MONTH: "month", SHIFT: "day", HOUR: "hour", SERVICE: "project", FLY_IN_FLY_OUT: "month" };
const EXPERIENCE: Record<string, number> = { noExperience: 0, between1And3: 1, between3And6: 3, moreThan6: 6 };
const LANGUAGES: Record<string, string> = {
  eng: "English",
  rus: "Russian",
  uzb: "Uzbek",
  kor: "Korean",
  tur: "Turkish",
  zho: "Chinese",
  deu: "German",
  fra: "French",
  ara: "Arabic",
  jpn: "Japanese",
  kaz: "Kazakh",
};

function workFormatOf(v: HhVacancy): WorkFormat | null {
  const ids = new Set((v.work_format ?? []).map((w) => w.id));
  if (ids.has("HYBRID") || (ids.has("REMOTE") && ids.has("ON_SITE"))) return "hybrid";
  if (ids.has("REMOTE") || v.schedule?.id === "remote") return "remote";
  if (ids.has("ON_SITE") || ids.has("FIELD_WORK")) return "office";
  return null;
}

function scheduleOf(v: HhVacancy): Schedule | null {
  const days = (v.work_schedule_by_days ?? []).map((d) => d.id);
  const hours = (v.working_hours ?? []).map((h) => h.id);
  if (v.employment_form?.id === "PART") return "part_time";
  if (days.includes("FLEXIBLE") || hours.includes("FLEXIBLE") || v.schedule?.id === "flexible") return "flexible";
  if (v.night_shifts || v.schedule?.id === "shift" || days.some((d) => /_ON_/.test(d) && !/^(FIVE_ON_TWO_OFF|SIX_ON_ONE_OFF)$/.test(d)))
    return "shift";
  if (v.employment_form?.id === "FULL" || v.schedule?.id === "fullDay") return "full_time";
  return null;
}

const amount = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");

function salaryText(s: HhSalary): string {
  const range = [s.from, s.to]
    .filter((x): x is number => x != null)
    .map(amount)
    .join(" – ");
  const gross = s.gross === false ? ", на руки" : s.gross ? ", до вычета налогов" : "";
  return `${range} ${s.currency ?? ""}${s.mode?.name ? ` (${s.mode.name.toLowerCase()})` : ""}${gross}`.trim();
}

function applyMethodsOf(v: HhVacancy): ApplyMethod[] {
  const out: ApplyMethod[] = [{ type: "hh", value: vacancyUrl(v.id) }];
  if (v.contacts?.email) out.push({ type: "email", value: v.contacts.email.trim().toLowerCase() });
  for (const p of v.contacts?.phones ?? []) {
    const phone = normalizePhone(`${p.country ?? ""}${p.city ?? ""}${p.number ?? ""}`);
    if (phone) out.push({ type: "phone", value: phone });
  }
  if (v.response_url && /^https:\/\//.test(v.response_url)) out.push({ type: "url", value: v.response_url });
  return out;
}

const SECTION_PATTERNS: [RegExp, "req" | "resp" | "ben"][] = [
  [
    /(trebovaniya|ojidaem|jdem ot|nashi ojidaniya|kogo mi ishchem|talablar|nomzodga|requirements|qualifications|what we expect|who you are|must have|about you|you have|what you bring)/,
    "req",
  ],
  [
    /(obyazannosti|zadachi|predstoit|chto nujno delat|funktsional|vazifalar|majburiyatlar|responsibilities|duties|scope of|what you will do|your role|key tasks)/,
    "resp",
  ],
  [
    /(usloviya|predlagaem|mi daem|preimushchestva|lgoti|sharoitlar|imkoniyatlar|biz taklif|we offer|benefits|perks|why join|compensation)/,
    "ben",
  ],
];

// HH key skills often name a language ("Английский язык"); those are language requirements, not skills.
const LANGUAGE_SKILLS: [RegExp, string][] = [
  [/^(angliyskiy|ingliz tili|english)\b/, "English"],
  [/^(russkiy|rus tili|russian)\b/, "Russian"],
  [/^(uzbekskiy|ozbek tili|uzbek)\b/, "Uzbek"],
  [/^(koreyskiy|korean)\b/, "Korean"],
  [/^(turetskiy|turkish)\b/, "Turkish"],
  [/^(kitayskiy|chinese)\b/, "Chinese"],
  [/^(nemetskiy|german)\b/, "German"],
];

const languageOfSkill = (skill: string) => LANGUAGE_SKILLS.find(([re]) => re.test(normalize(skill)))?.[1] ?? null;

/** Plain text of an HH description, and its list items grouped by section heading. */
export function readDescription(html: string): { text: string; requirements: string[]; responsibilities: string[]; benefits: string[] } {
  const $ = cheerio.load(`<div id="root">${html}</div>`);
  const sections = { req: [] as string[], resp: [] as string[], ben: [] as string[] };
  const lines: string[] = [];
  let current: keyof typeof sections | null = null;
  $("#root")
    .find("p, h1, h2, h3, h4, li, strong, b")
    .each((_, el) => {
      const node = $(el);
      if ((el.tagName === "strong" || el.tagName === "b") && node.parent().is("p, li")) return;
      if (el.tagName === "p" && node.parent().is("li")) return;
      const text = node.text().replace(/\s+/g, " ").trim();
      if (!text) return;
      if (el.tagName === "li") {
        lines.push(`- ${text}`);
        if (current && sections[current].length < 20) sections[current].push(text.replace(/[;.]$/, ""));
        return;
      }
      lines.push(text);
      // A short line is a heading when it names a section; anything else ends the current section.
      if (text.length <= 80) {
        const n = normalize(text);
        current = SECTION_PATTERNS.find(([re]) => re.test(n))?.[1] ?? null;
      } else current = null;
    });
  return { text: lines.join("\n"), requirements: sections.req, responsibilities: sections.resp, benefits: sections.ben };
}

/** Header lines used as the listing text before details are fetched, and above the description after. */
export function hhToText(v: HhVacancy): string {
  const s = v.salary_range ?? v.salary;
  return [
    v.name,
    v.employer?.name ? `Компания: ${v.employer.name}` : "",
    s && (s.from || s.to) ? `Зарплата: ${salaryText(s)}` : "",
    v.area?.name ? `Город: ${v.area.name}` : "",
    v.address?.raw ? `Адрес: ${v.address.raw}` : "",
    v.experience?.name ? `Опыт: ${v.experience.name}` : "",
    v.snippet?.requirement ? `Требования: ${v.snippet.requirement.replace(/<[^>]+>/g, "")}` : "",
    v.snippet?.responsibility ? `Обязанности: ${v.snippet.responsibility.replace(/<[^>]+>/g, "")}` : "",
    `Откликнуться: ${vacancyUrl(v.id)}`,
  ]
    .filter(Boolean)
    .join("\n");
}

/** A full HH vacancy as our standard record, plus the text kept as its description. */
export function hhToVacancy(v: HhVacancy): { vacancy: ExtractedVacancy; text: string } {
  const s = v.salary_range ?? v.salary ?? null;
  const currency = s?.currency ? (CURRENCIES[s.currency] ?? null) : null;
  const hasAmount = !!s && (!!s.from || !!s.to) && !!currency;
  const desc = readDescription(v.description ?? "");
  const header = hhToText({ ...v, snippet: null })
    .split("\n")
    .slice(0, -1)
    .join("\n");
  const text = `${header}\n\n${desc.text}\n\nОткликнуться: ${vacancyUrl(v.id)}`.trim();
  const allSkills = [...new Set([...(v.key_skills ?? []).map((k) => canonicalSkill(k.name)), ...findSkills(desc.text)])];
  const languages = [
    ...new Set([
      ...(v.languages ?? []).map((l) => LANGUAGES[l.id] ?? l.name),
      ...allSkills.map(languageOfSkill).filter((l): l is string => !!l),
    ]),
  ];
  const skills = allSkills.filter((x) => !languageOfSkill(x) && !languages.includes(x));
  const snippet = (value: string | null | undefined) =>
    (value ?? "")
      .replace(/<[^>]+>/g, "")
      .split(/(?<=\.)\s+/)
      .map((x) => x.trim().replace(/\.$/, ""))
      .filter((x) => x.length > 3 && !x.endsWith("..."));
  return {
    text,
    vacancy: {
      title: v.name.trim().slice(0, 200),
      company: v.employer?.name?.trim() || null,
      salaryMin: hasAmount ? (s!.from ?? null) : null,
      salaryMax: hasAmount ? (s!.to ?? null) : null,
      salaryCurrency: hasAmount ? currency : null,
      salaryPeriod: hasAmount ? (PERIODS[s!.mode?.id ?? "MONTH"] ?? "month") : null,
      salaryGross: hasAmount ? (s!.gross ?? null) : null,
      salaryNegotiable: false,
      salaryText: s && (s.from || s.to) ? salaryText(s) : null,
      city: canonicalCity(v.area?.name?.replace(/\s*\(.*\)$/, "")),
      locationText: v.address?.raw ?? null,
      workFormat: workFormatOf(v),
      schedule: scheduleOf(v),
      experienceYearsMin: v.experience ? (EXPERIENCE[v.experience.id] ?? null) : null,
      requirements: desc.requirements.length ? desc.requirements : snippet(v.snippet?.requirement),
      responsibilities: desc.responsibilities.length ? desc.responsibilities : snippet(v.snippet?.responsibility),
      benefits: desc.benefits,
      skills: skills.slice(0, 30),
      languagesRequired: languages,
      applyMethods: applyMethodsOf(v),
      deadline: null,
      postLanguage: detectLanguage(`${v.name}\n${desc.text}`),
      redFlags: [],
    },
  };
}
