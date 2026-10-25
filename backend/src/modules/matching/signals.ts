/** Engineering dictionary, not a learned model. Related activities never prove a skill. */
import { canonicalRole } from "../../lib/roles.js";
import { canonicalSkill, findSkills, KNOWN_SKILLS, SPOKEN_LANGUAGES } from "../../lib/skills.js";
import { normalize, trigramSimilarity } from "../../lib/text.js";

export const DICTIONARY_VERSION = "candidate-signals-1";
export const ROLE_FAMILIES = {
  software: ["software developer", "frontend developer", "backend developer", "full stack developer", "qa engineer"],
  finance: ["accountant", "data analyst"],
  customer: ["customer support", "call center operator"],
} as const;

export function relatedRole(title: string, roles: string[]) {
  const a = canonicalRole(title);
  return Object.values(ROLE_FAMILIES).some(
    (family) => family.some((role) => phraseIn(a, role)) && roles.some((raw) => family.some((role) => phraseIn(canonicalRole(raw), role))),
  );
}

export const ACTIVITIES: Record<string, { roles: string[]; phrases: string[] }> = {
  accounting: {
    roles: ["accountant"],
    phrases: [
      "maintain accounts",
      "bookkeeping",
      "reconcile accounts",
      "buxgalteriya hisobi",
      "hisob yuritish",
      "ҳисоб юритиш",
      "ведение бухгалтерского учета",
      "сверка счетов",
    ],
  },
  reporting: {
    roles: ["accountant", "data analyst"],
    phrases: [
      "financial reporting",
      "prepare reports",
      "moliyaviy hisobot",
      "hisobot tayyorlash",
      "ҳисобот тайёрлаш",
      "финансовая отчетность",
      "подготовка отчетов",
    ],
  },
  web: {
    roles: ["frontend developer", "full stack developer"],
    phrases: [
      "build user interfaces",
      "develop web interfaces",
      "web interfeys",
      "veb interfeys",
      "веб интерфейс",
      "разработка интерфейсов",
      "user interface development",
    ],
  },
  api: {
    roles: ["backend developer", "full stack developer", "software developer"],
    phrases: ["build apis", "develop apis", "api yaratish", "api ишлаб чиқиш", "разработка api", "server side development"],
  },
  service: {
    roles: ["customer support", "call center operator"],
    phrases: [
      "resolve customer issues",
      "answer customer questions",
      "mijozlar savollariga javob",
      "мижозлар саволларига жавоб",
      "ответы на вопросы клиентов",
      "обработка обращений",
    ],
  },
  sales: {
    roles: ["sales manager"],
    phrases: ["sell products", "close deals", "mahsulot sotish", "сотув режаси", "продажа товаров", "заключение сделок"],
  },
  analysis: {
    roles: ["data analyst"],
    phrases: ["analyze datasets", "data analysis", "malumotlar tahlili", "маълумотлар таҳлили", "анализ данных"],
  },
  recruiting: {
    roles: ["recruiter"],
    phrases: [
      "screen candidates",
      "conduct candidate interviews",
      "xodimlar tanlash",
      "ходимлар танлаш",
      "подбор персонала",
      "собеседования с кандидатами",
    ],
  },
};

const SOFT = new Set([
  "Teamwork",
  "Leadership",
  "Communication",
  "Critical thinking",
  "Problem solving",
  "Customer focus",
  "Planning",
  "Time management",
  "Analytical thinking",
  "Literate speech",
  "Learning ability",
  "Business communication",
  "Presentation skills",
]);

export function phraseIn(text: string, phrase: string): boolean {
  return ` ${normalize(text)} `.includes(` ${normalize(phrase)} `);
}

/** Negated assertions cannot supply positive evidence. Conservative clause boundaries retain context. */
export function positiveClauses(text: string): string[] {
  return text
    .split(/[;\n.!?]+(?!\w)/u)
    .filter((s) => !/\b(no|not|without|never|bez|net|ne|yoq|emas|bolmaydi|ishlamayman)\b|talab qilinmaydi|bilmayman/i.test(normalize(s)));
}

export function signals(texts: string[], explicitSkills: string[] = []) {
  const clauses = texts.flatMap((text) => text.split(/[;\n.!?]+(?!\w)/u));
  const positive = clauses.flatMap(positiveClauses);
  const positiveSkills = positive.flatMap(findSkills);
  const negatedSkills = new Set(clauses.filter((text) => positiveClauses(text).length === 0).flatMap(findSkills));
  const skills = [
    ...new Set([
      ...explicitSkills
        .filter((s) => positiveClauses(s).length)
        .map(canonicalSkill)
        .filter((s) => !negatedSkills.has(s) || positiveSkills.includes(s)),
      ...positiveSkills,
    ]),
  ].filter((s) => !SPOKEN_LANGUAGES.has(s));
  const activities = Object.entries(ACTIVITIES)
    .filter(([, a]) => a.phrases.some((p) => positive.some((s) => phraseIn(s, p))))
    .map(([key]) => key);
  return { skills, substantive: skills.filter((s) => KNOWN_SKILLS.has(s) && !SOFT.has(s)), activities };
}

const GENERIC = new Set(["manager", "menejer", "menedjer", "specialist", "mutaxassis", "operator", "engineer", "developer"]);
export function roleAffinity(title: string, roles: string[]) {
  const value = canonicalRole(title);
  let best = 0;
  for (const raw of roles) {
    const role = canonicalRole(raw);
    if (!role || GENERIC.has(role)) continue;
    if (value === role) best = Math.max(best, 1);
    else if (phraseIn(value, role) || phraseIn(role, value)) best = Math.max(best, 0.65);
    else best = Math.max(best, trigramSimilarity(value, role) * 0.6);
  }
  return best;
}

/** Search broadening is explicit and conservative: translations + equivalent skills, not every related role. */
export function searchTerms(query: string): string[] {
  const canonical = canonicalRole(query);
  const skill = canonicalSkill(query);
  return [...new Set([normalize(query), canonical, normalize(skill)].filter(Boolean))];
}
