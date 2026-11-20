/**
 * Interviews: scheduled by the candidate (often from an application), exported to any calendar as .ics, and
 * reminded the day before and shortly before. Calendar access is not requested; an .ics file works everywhere.
 */
import { and, asc, desc, eq, gt, gte, lt, lte, ne } from "drizzle-orm";
import { config } from "../../config.js";
import { db } from "../../db/client.js";
import { interviews, vacancies } from "../../db/schema.js";
import { stripControlChars } from "../../lib/text.js";
import { ApplicationError, getApplication, setStatus } from "../applications/service.js";
import { recordEvent } from "../events/service.js";
import { notify } from "../notifications/service.js";

export type InterviewRow = typeof interviews.$inferSelect;

export type InterviewInput = {
  applicationId?: string | null;
  title?: string;
  company?: string | null;
  startsAt: Date;
  durationMinutes?: number;
  format?: InterviewRow["format"];
  location?: string | null;
  meetingUrl?: string | null;
  contactName?: string | null;
  notes?: string | null;
};

export class InterviewError extends Error {
  constructor(
    readonly code: "not_found" | "title_required",
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

export async function getInterview(userId: string, id: string): Promise<InterviewRow> {
  const row = await db.query.interviews.findFirst({ where: and(eq(interviews.id, id), eq(interviews.userId, userId)) });
  if (!row) throw new InterviewError("not_found", "Interview not found", 404);
  return row;
}

export async function createInterview(userId: string, input: InterviewInput): Promise<InterviewRow> {
  let title = input.title?.trim();
  let company = input.company ?? null;
  let vacancyId: string | null = null;
  if (input.applicationId) {
    const app = await getApplication(userId, input.applicationId);
    const vacancy = await db.query.vacancies.findFirst({ where: eq(vacancies.id, app.vacancyId) });
    vacancyId = app.vacancyId;
    title ||= vacancy?.title;
    company ??= vacancy?.company ?? null;
    if (app.status !== "interview") {
      // Recording an interview moves the application along when that is a valid step.
      await setStatus(userId, app.id, "interview").catch((err) => {
        if (!(err instanceof ApplicationError)) throw err;
      });
    }
  }
  if (!title) throw new InterviewError("title_required", "Give the interview a title or link it to an application");
  const [row] = await db
    .insert(interviews)
    .values({
      userId,
      applicationId: input.applicationId ?? null,
      vacancyId,
      title,
      company,
      startsAt: input.startsAt,
      durationMinutes: input.durationMinutes ?? 60,
      format: input.format ?? "online",
      location: input.location ?? null,
      meetingUrl: input.meetingUrl ?? null,
      contactName: input.contactName ?? null,
      notes: input.notes ?? null,
    })
    .returning();
  await recordEvent({ userId, actor: "candidate", type: "interview.created", entityType: "interview", entityId: row!.id });
  return row!;
}

export async function updateInterview(
  userId: string,
  id: string,
  patch: Partial<Omit<InterviewInput, "applicationId">> & { status?: InterviewRow["status"]; outcome?: InterviewRow["outcome"] },
): Promise<InterviewRow> {
  const current = await getInterview(userId, id);
  const moved = patch.startsAt && patch.startsAt.getTime() !== current.startsAt.getTime();
  const [row] = await db
    .update(interviews)
    .set({ ...patch, ...(moved ? { remindersSent: [] } : {}), updatedAt: new Date() })
    .where(eq(interviews.id, id))
    .returning();
  // An outcome of "offer" or "rejected" also updates the application.
  if (patch.outcome && current.applicationId && (patch.outcome === "offer" || patch.outcome === "rejected")) {
    await setStatus(userId, current.applicationId, patch.outcome).catch((err) => {
      if (!(err instanceof ApplicationError)) throw err;
    });
  }
  await recordEvent({
    userId,
    actor: "candidate",
    type: "interview.updated",
    entityType: "interview",
    entityId: id,
    data: { fields: Object.keys(patch) },
  });
  return row!;
}

export async function deleteInterview(userId: string, id: string): Promise<void> {
  await getInterview(userId, id);
  await db.delete(interviews).where(eq(interviews.id, id));
}

export async function listInterviews(userId: string, when: "upcoming" | "past" | "all", now = new Date()): Promise<InterviewRow[]> {
  // An interview stays "upcoming" until it has ended.
  const cutoff = new Date(now.getTime() - 3 * 3600_000);
  if (when === "upcoming") {
    return db
      .select()
      .from(interviews)
      .where(and(eq(interviews.userId, userId), gte(interviews.startsAt, cutoff), ne(interviews.status, "cancelled")))
      .orderBy(asc(interviews.startsAt));
  }
  const where = when === "past" ? and(eq(interviews.userId, userId), lt(interviews.startsAt, cutoff)) : eq(interviews.userId, userId);
  return db.select().from(interviews).where(where).orderBy(desc(interviews.startsAt)).limit(200);
}

// ── Calendar file (RFC 5545) ────────────────────────────────────────────────

/**
 * Escapes a text value. Any line break (CRLF, a lone CR or LF) becomes the escaped `\n`, and every other control
 * character is dropped, so text from a CV or a form (a name, a note) can never start a new calendar property.
 */
const icsText = (s: string) =>
  s
    .split(/\r\n|\r|\n/)
    .map((line) => stripControlChars(line).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,"))
    .join("\\n");
const icsDate = (d: Date) =>
  d
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");

/** Lines longer than 75 octets are folded, as the standard requires. */
function fold(line: string): string {
  const bytes = Buffer.from(line, "utf8");
  if (bytes.length <= 75) return line;
  const out: string[] = [];
  let current = "";
  for (const ch of line) {
    if (Buffer.byteLength(current + ch, "utf8") > (out.length ? 74 : 75)) {
      out.push(current);
      current = "";
    }
    current += ch;
  }
  out.push(current);
  return out.join("\r\n ");
}

export function interviewIcs(
  i: Pick<
    InterviewRow,
    "id" | "startsAt" | "durationMinutes" | "title" | "company" | "contactName" | "meetingUrl" | "notes" | "location" | "status"
  >,
  now = new Date(),
): string {
  const end = new Date(i.startsAt.getTime() + i.durationMinutes * 60_000);
  const summary = i.company ? `${i.title} — ${i.company}` : i.title;
  const description = [i.contactName ? `Contact: ${i.contactName}` : "", i.meetingUrl ?? "", i.notes ?? ""].filter(Boolean).join("\n");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:-//${icsText(config.APP_NAME)}//Interviews//EN`,
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${i.id}@${config.APP_NAME.toLowerCase()}`,
    `DTSTAMP:${icsDate(now)}`,
    `DTSTART:${icsDate(i.startsAt)}`,
    `DTEND:${icsDate(end)}`,
    `SUMMARY:${icsText(summary)}`,
    ...(i.location || i.meetingUrl ? [`LOCATION:${icsText(i.location ?? i.meetingUrl ?? "")}`] : []),
    ...(description ? [`DESCRIPTION:${icsText(description)}`] : []),
    // Control characters (a line break would start a new calendar property) never reach the file.
    ...(i.meetingUrl && /^https?:\/\//.test(i.meetingUrl) ? [`URL:${stripControlChars(i.meetingUrl)}`] : []),
    ...(i.status === "cancelled" ? ["STATUS:CANCELLED"] : []),
    "BEGIN:VALARM",
    "TRIGGER:-PT1H",
    "ACTION:DISPLAY",
    `DESCRIPTION:${icsText(summary)}`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return `${lines.map(fold).join("\r\n")}\r\n`;
}

// ── Reminders ───────────────────────────────────────────────────────────────

/** Runs every few minutes: a reminder the day before (about 24 hours) and one about two hours before. */
export async function sendInterviewReminders(now = new Date()): Promise<number> {
  const windows: Array<{ key: "day_before" | "soon"; from: number; to: number }> = [
    { key: "day_before", from: 20 * 3600_000, to: 26 * 3600_000 },
    { key: "soon", from: 0, to: 2 * 3600_000 },
  ];
  let sent = 0;
  for (const w of windows) {
    const due = await db
      .select()
      .from(interviews)
      .where(
        and(
          eq(interviews.status, "scheduled"),
          gt(interviews.startsAt, new Date(now.getTime() + w.from)),
          lte(interviews.startsAt, new Date(now.getTime() + w.to)),
        ),
      );
    for (const i of due) {
      if (i.remindersSent.includes(w.key)) continue;
      // Skip the day-before reminder for interviews booked at short notice (the "soon" one still comes).
      if (w.key === "day_before" && i.createdAt.getTime() > i.startsAt.getTime() - 26 * 3600_000) continue;
      await db
        .update(interviews)
        .set({ remindersSent: [...i.remindersSent, w.key] })
        .where(eq(interviews.id, i.id));
      await notify(i.userId, {
        kind: "interview_reminder",
        interviewId: i.id,
        startsAt: i.startsAt.toISOString(),
        when: w.key,
        title: i.title,
        company: i.company,
      });
      sent++;
    }
  }
  return sent;
}

/** Interviews of one application (for the application detail). */
export async function interviewsForApplication(userId: string, applicationId: string): Promise<InterviewRow[]> {
  return db
    .select()
    .from(interviews)
    .where(and(eq(interviews.userId, userId), eq(interviews.applicationId, applicationId)))
    .orderBy(asc(interviews.startsAt));
}
