/**
 * The employer's screening questions on the candidate's side (HIRING_PLAN.md H9 step 2). A platform application to a
 * vacancy with questions carries them in its materials, filled in from the candidate's saved answers. It can't be
 * approved, scheduled or delivered while one is unanswered (`answers_missing`); Autopilot leaves it prepared and tells
 * the candidate once.
 *
 * The posting's questions are read again at every step, so a question the employer added after the application was
 * prepared is asked too, and one they removed is not sent.
 */
import { and, eq, sql } from "drizzle-orm";
import { db } from "../../db/client.js";
import { applications, notifications, postings, users, vacancies, type MaterialsQuestion, type PostingQuestion } from "../../db/schema.js";
import { recordEvent } from "../events/service.js";
import { ANSWER_MAX, savedKeyOf, syncQuestions, unanswered, YES_NO_WORDS, yesNoOf } from "../employers/questions.js";
import { notify } from "../notifications/service.js";
import { upsertSavedAnswer } from "../profile/answers.js";
import { savedAnswers } from "./materials.js";
import { ApplicationError, getApplication, type ApplicationRow } from "./service.js";

/** The questions of the employer's posting behind a vacancy; none for collected vacancies. */
export async function postingQuestionsOf(vacancyId: string): Promise<PostingQuestion[]> {
  const [row] = await db
    .select({ content: postings.content })
    .from(postings)
    .innerJoin(vacancies, and(eq(vacancies.id, postings.vacancyId), eq(vacancies.companyId, postings.companyId)))
    .where(eq(postings.vacancyId, vacancyId))
    .limit(1);
  return row?.content.questions ?? [];
}

async function localeOf(userId: string) {
  const user = await db.query.users.findFirst({ where: eq(users.id, userId), columns: { locale: true } });
  return user?.locale ?? "uz";
}

/**
 * The application's questions for the posting as it is now (answers kept, new questions filled in from saved
 * answers). Only platform applications have them; for every other channel this is an empty list.
 */
export async function currentQuestions(app: Pick<ApplicationRow, "channel" | "vacancyId" | "userId" | "materials">) {
  if (app.channel !== "platform") return { questions: [] as MaterialsQuestion[], changed: false };
  const [questions, saved, locale] = await Promise.all([postingQuestionsOf(app.vacancyId), savedAnswers(app.userId), localeOf(app.userId)]);
  return syncQuestions(questions, app.materials?.questions, saved, locale);
}

/** Writes the synced questions back while the application is still prepared. */
async function storeQuestions(app: ApplicationRow, questions: MaterialsQuestion[]): Promise<ApplicationRow> {
  if (!app.materials) return app;
  const [updated] = await db
    .update(applications)
    .set({ materials: { ...app.materials, questions }, updatedAt: new Date() })
    .where(and(eq(applications.id, app.id), eq(applications.status, app.status)))
    .returning();
  if (!updated) throw new ApplicationError("invalid_transition", "The application changed meanwhile; reload and try again");
  return updated;
}

/**
 * Before approving or scheduling: brings the questions up to date and refuses while one is unanswered. Returns the
 * application as stored (with the current questions).
 */
export async function refuseMissingAnswers(app: ApplicationRow): Promise<ApplicationRow> {
  if (app.channel !== "platform") return app;
  const { questions, changed } = await currentQuestions(app);
  const current = changed ? await storeQuestions(app, questions) : app;
  const missing = unanswered(questions).length;
  if (missing) {
    throw new ApplicationError("answers_missing", `Answer the employer's ${missing === 1 ? "question" : "questions"} before sending`, 409);
  }
  return current;
}

export type AnswerInput = { id: string; answer: string; save?: boolean };

/**
 * The candidate's answers (an empty answer clears one). Yes/no questions take "yes" or "no". With `save`, an answer is
 * also kept in the candidate's saved answers for next time (a yes/no answer as a word in their language).
 */
export async function answerQuestions(userId: string, id: string, input: AnswerInput[]): Promise<ApplicationRow> {
  const app = await getApplication(userId, id);
  if (app.status !== "prepared" || !app.materials) {
    throw new ApplicationError("not_editable", "Answers can be changed while the application waits for you");
  }
  const { questions } = await currentQuestions(app);
  const locale = await localeOf(userId);
  const next = questions.map((q) => ({ ...q }));
  for (const given of input) {
    const q = next.find((item) => item.id === given.id);
    if (!q) throw new ApplicationError("not_found", "This question is not asked for this vacancy", 404);
    const text = given.answer.trim();
    if (!text) {
      q.answer = null;
      q.fromSaved = false;
      continue;
    }
    const value = q.type === "yes_no" ? yesNoOf(text) : text.slice(0, ANSWER_MAX);
    if (!value) throw new ApplicationError("invalid_answer", "Answer yes or no", 400);
    q.answer = value;
    q.fromSaved = false;
    if (given.save) {
      const saved = q.type === "yes_no" ? YES_NO_WORDS[locale][value as "yes" | "no"] : value;
      await upsertSavedAnswer(userId, savedKeyOf({ type: q.type, key: q.key ?? undefined, text: q.text }), q.text, saved);
    }
  }
  const updated = await storeQuestions(app, next);
  // Ids and counts only: never the answers.
  await recordEvent({
    userId,
    actor: "candidate",
    type: "application.answers_given",
    entityType: "application",
    entityId: app.id,
    data: { answered: next.length - unanswered(next).length, total: next.length },
  });
  return updated;
}

/**
 * Autopilot prepared an application to a vacancy with unanswered questions: it stays prepared and the candidate is
 * told once per application ("Answer 1 question to apply to …"). Returns how many are missing.
 */
export async function askForAnswers(app: ApplicationRow): Promise<number> {
  const { questions, changed } = await currentQuestions(app);
  if (changed) await storeQuestions(app, questions).catch(() => undefined);
  const missing = unanswered(questions).length;
  if (!missing) return 0;
  const [told] = await db
    .select({ id: notifications.id })
    .from(notifications)
    .where(
      and(
        eq(notifications.userId, app.userId),
        eq(notifications.kind, "application_answers_needed"),
        sql`${notifications.data}->>'applicationId' = ${app.id}`,
      ),
    )
    .limit(1);
  if (told) return missing;
  const vacancy = await db.query.vacancies.findFirst({ where: eq(vacancies.id, app.vacancyId), columns: { title: true, company: true } });
  await notify(app.userId, {
    kind: "application_answers_needed",
    applicationId: app.id,
    vacancyId: app.vacancyId,
    title: vacancy?.title ?? "",
    company: vacancy?.company ?? null,
    count: missing,
  });
  return missing;
}
