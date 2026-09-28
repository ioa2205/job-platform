/**
 * What the assistant tells a candidate. Producers (matching, sending, follow-ups, interviews) create a
 * Notification; delivery channels (Telegram today; push and email later) decide how to show it.
 * Each notification carries a small snapshot (title, company) so the in-app inbox can show it without joins.
 */
import type { ApplicationChannel } from "../../db/schema.js";

type VacancyRef = { vacancyId: string; title: string; company: string | null };

export type Notification =
  | ({ kind: "match"; matchId: string; score: number } & VacancyRef)
  | { kind: "digest"; matchIds: string[]; sentApplicationIds: string[] }
  | ({ kind: "application_scheduled"; applicationId: string; sendAt: string; origin: "candidate" | "autopilot" } & VacancyRef)
  | ({ kind: "application_sent"; applicationId: string; test: boolean } & VacancyRef)
  | ({ kind: "application_failed"; applicationId: string; code: string } & VacancyRef)
  | ({ kind: "application_needs_you"; applicationId: string; reasons: string[] } & VacancyRef)
  | { kind: "channel_degraded"; channel: ApplicationChannel }
  | { kind: "mailbox_disconnected"; provider: "google" | "microsoft" }
  | ({ kind: "follow_up_due"; applicationId: string; days: number } & VacancyRef)
  | {
      kind: "interview_reminder";
      interviewId: string;
      startsAt: string;
      when: "day_before" | "soon";
      title: string;
      company: string | null;
    }
  | { kind: "weekly_report"; matched: number; applied: number; responses: number; interviews: number };

export type NotificationKind = Notification["kind"];

/**
 * Sent even while the candidate has paused the assistant: they report something already under way or
 * something only the candidate can fix. Everything else waits until they resume.
 */
export const ESSENTIAL_KINDS = new Set<NotificationKind>([
  "application_failed",
  "application_needs_you",
  "channel_degraded",
  "mailbox_disconnected",
  "interview_reminder",
]);
