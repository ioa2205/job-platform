/**
 * After an application is sent: ask the candidate about silence after a week ("Any reply from …?"), offer a
 * polite follow-up they approve, and mark it "no response" after three weeks. Replies are not read from the
 * mailbox before launch (PLAN.md → Decisions 4), so the candidate's answer is the source of truth.
 */
import { and, eq, inArray, isNull, lte } from "drizzle-orm";
import { db } from "../../db/client.js";
import { applications, users, vacancies, type MaterialLanguage } from "../../db/schema.js";
import { buildMime } from "../../lib/mime.js";
import { ApplicationError, getApplication, setStatus, transition } from "../applications/service.js";
import { gmailSend } from "../connections/google.js";
import { googleAccess } from "../connections/service.js";
import { recordEvent } from "../events/service.js";
import { notify } from "../notifications/service.js";

export const FOLLOW_UP_DAYS = 7;
export const NO_RESPONSE_DAYS = 21;
const WAITING = ["submitted", "viewed"] as const;

const TEMPLATES: Record<MaterialLanguage, { subject: string; body: string }> = {
  uz: {
    subject: "Ariza: {title}",
    body: "Assalomu alaykum!\n\n{date} kuni “{title}” lavozimiga ariza yuborgan edim. Bu lavozim menga hali ham juda qiziq. Arizam bo‘yicha yangilik bormi?\n\nOldindan rahmat,\n{name}",
  },
  uz_cyrl: {
    subject: "Ариза: {title}",
    body: "Ассалому алайкум!\n\n{date} куни “{title}” лавозимига ариза юборган эдим. Бу лавозим менга ҳали ҳам жуда қизиқ. Аризам бўйича янгилик борми?\n\nОлдиндан раҳмат,\n{name}",
  },
  ru: {
    subject: "Отклик: {title}",
    body: "Здравствуйте!\n\n{date} я отправил(а) отклик на вакансию «{title}». Эта позиция мне по-прежнему очень интересна. Подскажите, пожалуйста, есть ли новости по моей кандидатуре?\n\nСпасибо,\n{name}",
  },
  en: {
    subject: "Application: {title}",
    body: "Hello,\n\nOn {date} I applied for the {title} position, and I'm still very interested in the role. Could you let me know if there is any news about my application?\n\nThank you,\n{name}",
  },
};

export function followUpTemplate(
  lang: MaterialLanguage,
  channel: string,
  args: { title: string; submittedAt: Date | null; name: string | null },
): { subject: string | null; body: string } {
  const t = TEMPLATES[lang];
  const d = args.submittedAt ?? new Date();
  const date = `${String(d.getUTCDate()).padStart(2, "0")}.${String(d.getUTCMonth() + 1).padStart(2, "0")}.${d.getUTCFullYear()}`;
  const fill = (s: string) =>
    s
      .replace(/\{title\}/g, args.title)
      .replace(/\{date\}/g, date)
      .replace(/\{name\}/g, args.name ?? "")
      .trimEnd();
  return { subject: channel === "email" ? fill(t.subject) : null, body: fill(t.body) };
}

/** Daily: ask about silent applications, and close those silent for three weeks. */
export async function runFollowUps(now = new Date()): Promise<{ asked: number; closed: number }> {
  const closeBefore = new Date(now.getTime() - NO_RESPONSE_DAYS * 86_400_000);
  const stale = await db
    .select()
    .from(applications)
    .where(and(inArray(applications.status, [...WAITING]), lte(applications.submittedAt, closeBefore)));
  let closed = 0;
  for (const app of stale) {
    try {
      await transition(app, "no_response");
      await recordEvent({
        userId: app.userId,
        actor: "system",
        type: "application.no_response",
        entityType: "application",
        entityId: app.id,
      });
      closed++;
    } catch {
      // Changed meanwhile (the candidate updated it): nothing to do.
    }
  }

  const askBefore = new Date(now.getTime() - FOLLOW_UP_DAYS * 86_400_000);
  const due = await db
    .select({ app: applications, title: vacancies.title, company: vacancies.company })
    .from(applications)
    .innerJoin(vacancies, eq(vacancies.id, applications.vacancyId))
    .where(and(inArray(applications.status, [...WAITING]), lte(applications.submittedAt, askBefore), isNull(applications.checkInAt)));
  let asked = 0;
  for (const { app, title, company } of due) {
    const days = Math.floor((now.getTime() - app.submittedAt!.getTime()) / 86_400_000);
    const sent = await notify(app.userId, { kind: "follow_up_due", applicationId: app.id, vacancyId: app.vacancyId, title, company, days });
    // Paused candidates are asked after they resume.
    if (!sent) continue;
    await db.update(applications).set({ checkInAt: now }).where(eq(applications.id, app.id));
    asked++;
  }
  return { asked, closed };
}

export type FollowUpView = {
  draft: { subject: string | null; body: string };
  due: boolean;
  sentAt: string | null;
  // Email applications sent from Gmail can be followed up in the same thread.
  canSendFromMailbox: boolean;
};

export async function followUp(userId: string, id: string, now = new Date()): Promise<FollowUpView> {
  const app = await getApplication(userId, id);
  if (!app.submittedAt) throw new ApplicationError("invalid_transition", "The application has not been sent yet");
  let draft = app.followUpDraft;
  if (!draft) {
    const [vacancy, user] = await Promise.all([
      db.query.vacancies.findFirst({ where: eq(vacancies.id, app.vacancyId) }),
      db.query.users.findFirst({ where: eq(users.id, userId) }),
    ]);
    draft = followUpTemplate(app.language, app.channel, {
      title: vacancy?.title ?? "",
      submittedAt: app.submittedAt,
      name: app.materials?.cv.fullName ?? user?.displayName ?? null,
    });
    await db.update(applications).set({ followUpDraft: draft, updatedAt: now }).where(eq(applications.id, id));
  }
  return {
    draft,
    due: (WAITING as readonly string[]).includes(app.status) && now.getTime() - app.submittedAt.getTime() >= FOLLOW_UP_DAYS * 86_400_000,
    sentAt: app.followUpSentAt?.toISOString() ?? null,
    canSendFromMailbox: app.channel === "email" && app.evidence?.kind === "email_sent" && !!(await googleAccessAvailable(userId)),
  };
}

async function googleAccessAvailable(userId: string): Promise<boolean> {
  try {
    return (await googleAccess(userId)) !== null;
  } catch {
    return false;
  }
}

export async function updateFollowUpDraft(userId: string, id: string, draft: { subject: string | null; body: string }): Promise<void> {
  await getApplication(userId, id);
  await db.update(applications).set({ followUpDraft: draft, updatedAt: new Date() }).where(eq(applications.id, id));
}

export async function markFollowUpSent(userId: string, id: string, via: "candidate" | "gmail", details?: string): Promise<void> {
  await getApplication(userId, id);
  await db.update(applications).set({ followUpSentAt: new Date(), updatedAt: new Date() }).where(eq(applications.id, id));
  await recordEvent({
    userId,
    actor: via === "gmail" ? "assistant" : "candidate",
    type: "application.follow_up_sent",
    entityType: "application",
    entityId: id,
    data: { via, ...(details ? { details } : {}) },
  });
}

/** The candidate tapped Send: the follow-up goes out from their Gmail in the original thread. */
export async function sendFollowUpFromGmail(userId: string, id: string): Promise<"sent" | "unavailable" | "failed"> {
  const view = await followUp(userId, id);
  if (!view.canSendFromMailbox) return "unavailable";
  const app = await getApplication(userId, id);
  const access = await googleAccess(userId);
  if (!access) return "unavailable";
  const subject = view.draft.subject ?? "";
  const mime = buildMime({
    fromName: app.materials?.cv.fullName ?? null,
    from: access.email,
    to: app.target,
    subject: /^re:/i.test(subject) ? subject : `Re: ${subject}`,
    text: view.draft.body,
  });
  const result = await gmailSend(access.token, mime);
  if (!result.ok) return "failed";
  await markFollowUpSent(userId, id, "gmail", `gmail:${result.id}`);
  return "sent";
}

/** The candidate's answer to "Any reply?" (from Telegram or the web). */
export async function answerCheckIn(
  userId: string,
  id: string,
  answer: "responded" | "interview" | "rejected" | "waiting",
): Promise<"updated" | "draft_ready"> {
  if (answer === "waiting") {
    await followUp(userId, id);
    return "draft_ready";
  }
  await setStatus(userId, id, answer);
  return "updated";
}
