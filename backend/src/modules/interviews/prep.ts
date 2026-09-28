/**
 * Interview preparation: a short brief on the role and employer (from the vacancy only — the assistant does not
 * guess about companies), likely questions with answer points backed by the candidate's confirmed facts, and
 * feedback on practice answers. Uses AI when configured; otherwise templates and simple rules.
 */
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { aiProvider, generateObject } from "../../ai/index.js";
import { db } from "../../db/client.js";
import {
  applications,
  interviews,
  users,
  vacancies,
  type InterviewPrep,
  type MaterialLanguage,
  type PracticeFeedback,
} from "../../db/schema.js";
import { canonicalSkill, findSkills } from "../../lib/skills.js";
import { normalize } from "../../lib/text.js";
import { buildCheckContext, confirmedFacts, LANGUAGE_NAMES, unsupported } from "../applications/materials.js";
import { sourceUrl } from "../notifications/telegram.js";
import { getInterview, InterviewError, type InterviewRow } from "./service.js";

type VacancyRow = typeof vacancies.$inferSelect;
type FactRow = Awaited<ReturnType<typeof confirmedFacts>>[number];

// ── Templates (no AI) ───────────────────────────────────────────────────────

type Lang = "uz" | "ru" | "en";
const Q: Record<Lang, Record<string, string>> = {
  uz: {
    about: "O‘zingiz haqingizda gapirib bering.",
    why_company: "Nega aynan {company}da ishlamoqchisiz?",
    why_role: "Nega aynan shu lavozim sizga qiziq?",
    skill: "{skill} bilan ishlash tajribangiz haqida gapirib bering.",
    gap: "{skill} bilan ishlaganmisiz?",
    achievement: "Eng katta yutug‘ingiz haqida gapirib bering.",
    salary: "Qancha maosh kutyapsiz?",
    future: "3 yildan keyin o‘zingizni qayerda ko‘rasiz?",
    why_common: "Deyarli har bir suhbatda so‘raladi.",
    why_requirement: "Vakansiya talablarida bor.",
    why_gap: "Vakansiya talab qiladi, profilingizda yo‘q: halol javob bering va qanday o‘rganishingizni ayting.",
  },
  ru: {
    about: "Расскажите о себе.",
    why_company: "Почему вы хотите работать в {company}?",
    why_role: "Почему вас интересует эта должность?",
    skill: "Расскажите о своём опыте работы с {skill}.",
    gap: "Работали ли вы с {skill}?",
    achievement: "Расскажите о своём главном достижении.",
    salary: "Какую зарплату вы ожидаете?",
    future: "Кем вы видите себя через 3 года?",
    why_common: "Задают почти на каждом собеседовании.",
    why_requirement: "Есть в требованиях вакансии.",
    why_gap: "Вакансия требует, а в профиле этого нет: ответьте честно и расскажите, как будете учиться.",
  },
  en: {
    about: "Tell me about yourself.",
    why_company: "Why do you want to work at {company}?",
    why_role: "Why are you interested in this role?",
    skill: "Tell me about your experience with {skill}.",
    gap: "Have you worked with {skill}?",
    achievement: "What is your biggest professional achievement?",
    salary: "What salary do you expect?",
    future: "Where do you see yourself in three years?",
    why_common: "Asked in almost every interview.",
    why_requirement: "It is in the vacancy's requirements.",
    why_gap: "The vacancy asks for it and your profile doesn't show it: answer honestly and say how you would learn it.",
  },
};

const langOf = (l: MaterialLanguage): Lang => (l === "ru" ? "ru" : l === "en" ? "en" : "uz");
const fill = (s: string, p: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k: string) => p[k] ?? "");

/** Experience, achievements and certificates that mention the skill: things the candidate can talk about. */
function factsMentioning(facts: FactRow[], skill: string): FactRow[] {
  const n = normalize(skill);
  const corpus = (f: FactRow) => `${f.text} ${typeof f.data.description === "string" ? f.data.description : ""}`;
  return facts.filter(
    (f) =>
      ["experience", "achievement", "certificate"].includes(f.kind) &&
      (normalize(corpus(f)).includes(n) || findSkills(corpus(f)).includes(skill)),
  );
}

export function templatePrep(vacancy: VacancyRow, facts: FactRow[], lang: MaterialLanguage): Omit<InterviewPrep, "brief" | "generatedAt"> {
  const q = Q[langOf(lang)];
  const questions: InterviewPrep["questions"] = [];
  const add = (question: string, why: string, support: FactRow[] = []) =>
    questions.push({
      id: randomUUID(),
      question,
      why,
      outline: support.slice(0, 3).map((f) => ({ text: f.text, factIds: [f.id] })),
      practice: [],
    });
  const experience = facts.filter((f) => f.kind === "experience");
  add(q.about!, q.why_common!, [...facts.filter((f) => f.kind === "summary" || f.kind === "headline"), ...experience].slice(0, 2));
  add(vacancy.company ? fill(q.why_company!, { company: vacancy.company }) : q.why_role!, q.why_common!);
  const candidateSkills = new Set(facts.filter((f) => f.kind === "skill").map((f) => canonicalSkill(String(f.data.name ?? f.text))));
  const wanted = vacancy.skills.map(canonicalSkill);
  for (const skill of wanted.filter((s) => candidateSkills.has(s)).slice(0, 3)) {
    add(fill(q.skill!, { skill }), q.why_requirement!, factsMentioning(facts, skill));
  }
  for (const skill of wanted.filter((s) => !candidateSkills.has(s)).slice(0, 2)) add(fill(q.gap!, { skill }), q.why_gap!);
  add(
    q.achievement!,
    q.why_common!,
    facts.filter((f) => f.kind === "achievement"),
  );
  add(q.salary!, q.why_common!);
  add(q.future!, q.why_common!);
  return { questions, language: lang, generatedBy: "template" };
}

// ── AI ──────────────────────────────────────────────────────────────────────

const PrepSchema = z.object({
  role: z.array(z.string()).max(6),
  company: z.array(z.string()).max(4),
  questions: z
    .array(
      z.object({
        question: z.string(),
        why: z.string(),
        outline: z.array(z.object({ text: z.string(), factIds: z.array(z.string()) })).max(4),
      }),
    )
    .max(10),
});

const PREP_PROMPT = `You prepare a job candidate in Uzbekistan for an interview.
Use ONLY the vacancy text and the candidate facts you are given.
- "role": up to 6 short points on what the job involves and what the employer values, taken from the vacancy.
- "company": up to 4 points the vacancy says about the employer (industry, size, benefits, office). If the vacancy says nothing, return an empty list. Never add knowledge about the company from elsewhere.
- "questions": 8 to 10 questions this interviewer is likely to ask for this role, most likely first. "why" says in one sentence why it is likely (a requirement, a gap, a common question).
- "outline": for each question, up to 4 points the candidate could make. Each point must be supported by the candidate facts listed in factIds (use the F-numbers). Do not invent employers, numbers, tools or results. If no fact supports an answer, return an empty outline.
Write everything in the requested language.`;

const FeedbackSchema = z.object({
  score: z.number().int().min(1).max(5),
  strengths: z.array(z.string()).max(3),
  improvements: z.array(z.string()).max(3),
  suggestion: z.string().nullable(),
});

const FEEDBACK_PROMPT = `You are an interview coach. Rate the candidate's practice answer from 1 (weak) to 5 (excellent) for this question and role.
Give up to 3 strengths and up to 3 concrete improvements, and optionally a better version of the answer ("suggestion").
The suggestion may only use what the answer and the candidate facts say; never invent employers, numbers, tools or results.
Be warm and direct. Write in the requested language.`;

async function vacancyFor(i: InterviewRow): Promise<VacancyRow | null> {
  if (i.vacancyId) return (await db.query.vacancies.findFirst({ where: eq(vacancies.id, i.vacancyId) })) ?? null;
  return null;
}

async function languageFor(i: InterviewRow): Promise<MaterialLanguage> {
  if (i.applicationId) {
    const app = await db.query.applications.findFirst({ where: eq(applications.id, i.applicationId), columns: { language: true } });
    if (app) return app.language;
  }
  const user = await db.query.users.findFirst({ where: eq(users.id, i.userId), columns: { locale: true } });
  return user?.locale ?? "uz";
}

/** A vacancy stand-in for interviews added without one: only the title and company are known. */
function bareVacancy(i: InterviewRow): VacancyRow {
  return {
    title: i.title,
    company: i.company,
    skills: findSkills(i.title),
    requirements: [],
    responsibilities: [],
    benefits: [],
    description: "",
  } as unknown as VacancyRow;
}

export async function generatePrep(userId: string, interviewId: string, now = new Date()): Promise<InterviewRow> {
  const interview = await getInterview(userId, interviewId);
  const vacancy = (await vacancyFor(interview)) ?? bareVacancy(interview);
  const facts = await confirmedFacts(userId);
  const lang = await languageFor(interview);
  const source = interview.vacancyId ? await sourceUrl(interview.vacancyId) : null;
  const sources = interview.vacancyId ? [{ label: "vacancy", url: source }] : [];

  let prep: InterviewPrep = {
    ...templatePrep(vacancy, facts, lang),
    brief: { role: [...vacancy.responsibilities, ...vacancy.requirements].slice(0, 6), company: vacancy.benefits.slice(0, 4), sources },
    generatedAt: now.toISOString(),
  };

  const provider = aiProvider();
  if (provider) {
    const usable = facts.filter((f) => f.kind !== "contact");
    const idOf = new Map(usable.map((f, n) => [`F${n + 1}`, f.id]));
    const factLines = usable.map((f, n) => `F${n + 1} [${f.kind}] ${f.text.replace(/\s+/g, " ").slice(0, 500)}`).join("\n");
    const vacancyText = [
      `Title: ${vacancy.title}`,
      vacancy.company ? `Company: ${vacancy.company}` : "",
      vacancy.skills.length ? `Skills: ${vacancy.skills.join(", ")}` : "",
      vacancy.requirements.length ? `Requirements:\n- ${vacancy.requirements.join("\n- ")}` : "",
      vacancy.responsibilities.length ? `Responsibilities:\n- ${vacancy.responsibilities.join("\n- ")}` : "",
      vacancy.benefits.length ? `Benefits:\n- ${vacancy.benefits.join("\n- ")}` : "",
      vacancy.description ? `Description:\n${vacancy.description.slice(0, 3000)}` : "",
    ]
      .filter(Boolean)
      .join("\n");
    const { data, model } = await generateObject(
      { task: "interview_prep", userId },
      {
        schema: PrepSchema,
        schemaName: "interview_prep",
        system: PREP_PROMPT,
        tier: "main",
        maxOutputTokens: 6000,
        parts: [
          {
            type: "text",
            text: `<vacancy>\n${vacancyText}\n</vacancy>\n\n<candidate_facts>\n${factLines}\n</candidate_facts>\n\nWrite in ${LANGUAGE_NAMES[lang]}.`,
          },
        ],
      },
    );
    // Answer points must be backed by confirmed facts; anything else is dropped.
    const ctx = buildCheckContext(facts, vacancy.title);
    prep = {
      brief: { role: data.role, company: data.company, sources },
      questions: data.questions.map((q) => ({
        id: randomUUID(),
        question: q.question,
        why: q.why,
        outline: q.outline
          .map((p) => ({ text: p.text, factIds: p.factIds.map((id) => idOf.get(id.trim()) ?? "").filter(Boolean) }))
          .filter((p) => unsupported(p.text, p.factIds, ctx, true) === null),
        practice: [],
      })),
      language: lang,
      generatedBy: `${provider.name}:${model}`,
      generatedAt: now.toISOString(),
    };
  }

  const [row] = await db.update(interviews).set({ prep, updatedAt: now }).where(eq(interviews.id, interviewId)).returning();
  return row!;
}

// ── Practice ────────────────────────────────────────────────────────────────

const FB: Record<Lang, Record<string, string>> = {
  uz: {
    short: "Batafsilroq gapiring: bitta aniq misol keltiring.",
    numbers_ok: "Raqamlar bilan natijani ko‘rsatdingiz.",
    numbers_missing: "O‘lchanadigan natija qo‘shing (foiz, summa, muddat).",
    skill_ok: "Vakansiyadagi ko‘nikmani tilga oldingiz: {skill}.",
    structure_ok: "Vaziyat, harakat va natija aniq.",
    structure_missing: "Vaziyat → nima qildingiz → natija tartibida gapiring.",
  },
  ru: {
    short: "Расскажите подробнее: приведите один конкретный пример.",
    numbers_ok: "Вы показали результат в цифрах.",
    numbers_missing: "Добавьте измеримый результат (процент, сумма, сроки).",
    skill_ok: "Вы упомянули навык из вакансии: {skill}.",
    structure_ok: "Понятны ситуация, действия и результат.",
    structure_missing: "Стройте ответ так: ситуация → что вы сделали → результат.",
  },
  en: {
    short: "Say more: give one concrete example.",
    numbers_ok: "You showed the result in numbers.",
    numbers_missing: "Add a measurable result (a percentage, an amount, a deadline).",
    skill_ok: "You mentioned a skill the vacancy asks for: {skill}.",
    structure_ok: "The situation, what you did and the result are clear.",
    structure_missing: "Structure it as: situation → what you did → the result.",
  },
};

const RESULT_WORDS = /\b(natija|natijada|rezultat|v itoge|result|as a result|increased|reduced|oshirdim|kamaytirdim|uvelichil|snizil)/;

export function ruleFeedback(answer: string, vacancySkills: string[], lang: MaterialLanguage): PracticeFeedback {
  const fb = FB[langOf(lang)];
  const strengths: string[] = [];
  const improvements: string[] = [];
  const n = normalize(answer);
  if (answer.trim().length < 150) improvements.push(fb.short!);
  if (/\d/.test(answer)) strengths.push(fb.numbers_ok!);
  else improvements.push(fb.numbers_missing!);
  const skill = vacancySkills.find((s) => n.includes(normalize(s)));
  if (skill) strengths.push(fill(fb.skill_ok!, { skill }));
  if (RESULT_WORDS.test(n)) strengths.push(fb.structure_ok!);
  else improvements.push(fb.structure_missing!);
  return { score: Math.min(5, 1 + strengths.length + (answer.trim().length >= 150 ? 1 : 0)), strengths, improvements, suggestion: null };
}

export async function practice(userId: string, interviewId: string, questionId: string, answer: string, now = new Date()) {
  const interview = await getInterview(userId, interviewId);
  const prep = interview.prep;
  const question = prep?.questions.find((q) => q.id === questionId);
  if (!prep || !question) throw new InterviewError("not_found", "Question not found", 404);
  const vacancy = (await vacancyFor(interview)) ?? bareVacancy(interview);

  let feedback = ruleFeedback(answer, vacancy.skills, prep.language);
  if (aiProvider()) {
    const facts = (await confirmedFacts(userId)).filter((f) => f.kind !== "contact");
    const factLines = facts.map((f) => `- [${f.kind}] ${f.text.replace(/\s+/g, " ").slice(0, 400)}`).join("\n");
    const { data } = await generateObject(
      { task: "interview_practice", userId },
      {
        schema: FeedbackSchema,
        schemaName: "practice_feedback",
        system: FEEDBACK_PROMPT,
        tier: "fast",
        maxOutputTokens: 2000,
        parts: [
          {
            type: "text",
            text: `Role: ${vacancy.title}${vacancy.company ? ` at ${vacancy.company}` : ""}\nQuestion: ${question.question}\n\n<answer>\n${answer}\n</answer>\n\n<candidate_facts>\n${factLines}\n</candidate_facts>\n\nWrite in ${LANGUAGE_NAMES[prep.language]}.`,
          },
        ],
      },
    );
    feedback = data;
  }
  question.practice = [...question.practice, { answer, feedback, at: now.toISOString() }].slice(-3);
  await db.update(interviews).set({ prep, updatedAt: now }).where(eq(interviews.id, interviewId));
  return { feedback, practiced: prep.questions.filter((q) => q.practice.length > 0).length, total: prep.questions.length };
}
