/**
 * Saved answers to questions employers often ask. Answered once, reused in every application.
 */
import { and, eq } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { db } from "../../db/client.js";
import { answers, type Locale } from "../../db/schema.js";
import { badRequest, notFound } from "../../http/errors.js";
import { currentUser, requireUser } from "../../http/security.js";
import { recordEvent } from "../events/service.js";

export const STANDARD_QUESTIONS: Record<string, Record<Locale, string>> = {
  salary_expectation: { uz: "Qancha maosh kutyapsiz?", ru: "Какую зарплату вы ожидаете?", en: "What salary do you expect?" },
  start_date: { uz: "Qachondan ishga chiqa olasiz?", ru: "Когда вы можете приступить к работе?", en: "When can you start?" },
  notice_period: {
    uz: "Hozirgi ishingizdan ketish uchun qancha vaqt kerak?",
    ru: "Какой у вас срок отработки на текущем месте?",
    en: "What is your notice period?",
  },
  work_format: {
    uz: "Qaysi ish formati sizga mos: ofis, masofaviy yoki gibrid?",
    ru: "Какой формат работы вам подходит: офис, удалённо или гибрид?",
    en: "Which work format suits you: office, remote or hybrid?",
  },
  relocation: { uz: "Boshqa shaharga ko‘chishga tayyormisiz?", ru: "Готовы ли вы к переезду?", en: "Are you open to relocation?" },
  business_travel: {
    uz: "Xizmat safarlariga chiqa olasizmi?",
    ru: "Готовы ли вы к командировкам?",
    en: "Are you open to business travel?",
  },
  about_me: { uz: "O‘zingiz haqingizda qisqacha gapirib bering.", ru: "Кратко расскажите о себе.", en: "Tell us briefly about yourself." },
  why_this_field: {
    uz: "Nega aynan shu sohada ishlamoqchisiz?",
    ru: "Почему вы хотите работать в этой сфере?",
    en: "Why do you want to work in this field?",
  },
  portfolio: {
    uz: "Portfolio yoki ishlaringizga havola",
    ru: "Ссылка на портфолио или примеры работ",
    en: "Link to your portfolio or work samples",
  },
};

/** Saved answers per account. */
export const SAVED_ANSWERS_MAX = 100;

/** Saves or replaces one answer (also used when a candidate keeps an employer's question's answer, HIRING_PLAN.md H9). */
export async function upsertSavedAnswer(userId: string, key: string, question: string, answer: string) {
  const existing = await db.query.answers.findFirst({
    where: and(eq(answers.userId, userId), eq(answers.questionKey, key)),
    columns: { id: true },
  });
  if (!existing && (await db.$count(answers, eq(answers.userId, userId))) >= SAVED_ANSWERS_MAX) {
    throw badRequest("Too many saved answers", "too_many_answers");
  }
  const [row] = await db
    .insert(answers)
    .values({ userId, questionKey: key, question, answer })
    .onConflictDoUpdate({ target: [answers.userId, answers.questionKey], set: { question, answer, updatedAt: new Date() } })
    .returning();
  await recordEvent({ userId, actor: "candidate", type: "answer.saved", data: { key } });
  return row!;
}

const Key = z.string().regex(/^[a-z][a-z0-9_]{1,49}$/, "Use lowercase letters, digits and underscores");

const AnswerOut = z.object({ id: z.uuid(), key: z.string(), question: z.string(), answer: z.string(), updatedAt: z.string() });

export const answersRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook("preHandler", requireUser);

  app.get(
    "/profile/answers",
    {
      schema: {
        tags: ["profile"],
        description: "Saved answers, plus common questions not answered yet (in the candidate's language).",
        response: {
          200: z.object({ answers: z.array(AnswerOut), suggested: z.array(z.object({ key: z.string(), question: z.string() })) }),
        },
      },
    },
    async (request) => {
      const user = currentUser(request);
      const rows = await db.select().from(answers).where(eq(answers.userId, user.id)).orderBy(answers.questionKey);
      const answered = new Set(rows.map((r) => r.questionKey));
      return {
        answers: rows.map((r) => ({
          id: r.id,
          key: r.questionKey,
          question: r.question,
          answer: r.answer,
          updatedAt: r.updatedAt.toISOString(),
        })),
        suggested: Object.entries(STANDARD_QUESTIONS)
          .filter(([key]) => !answered.has(key))
          .map(([key, q]) => ({ key, question: q[user.locale] })),
      };
    },
  );

  app.put(
    "/profile/answers/:key",
    {
      schema: {
        tags: ["profile"],
        params: z.object({ key: Key }),
        body: z.object({ answer: z.string().trim().min(1).max(2000), question: z.string().trim().min(3).max(300).optional() }),
        response: { 200: z.object({ answer: AnswerOut }) },
      },
    },
    async (request) => {
      const user = currentUser(request);
      const { key } = request.params;
      const question = request.body.question ?? STANDARD_QUESTIONS[key]?.[user.locale];
      if (!question) throw badRequest("Custom questions need the question text");
      const row = await upsertSavedAnswer(user.id, key, question, request.body.answer);
      return {
        answer: {
          id: row!.id,
          key: row!.questionKey,
          question: row!.question,
          answer: row!.answer,
          updatedAt: row!.updatedAt.toISOString(),
        },
      };
    },
  );

  app.delete("/profile/answers/:key", { schema: { tags: ["profile"], params: z.object({ key: Key }) } }, async (request, reply) => {
    const user = currentUser(request);
    const deleted = await db
      .delete(answers)
      .where(and(eq(answers.userId, user.id), eq(answers.questionKey, request.params.key)))
      .returning({ id: answers.id });
    if (!deleted.length) throw notFound("Answer");
    return reply.status(204).send();
  });
};
