/**
 * The team's interview messages in Telegram (HIRING_PLAN.md H7): the reminder two hours before and "How did it go?"
 * with Next round / Offer / Not a fit / Didn't come. The name is read from the snapshot when the message is sent
 * (`applicantName`), never stored in the notification.
 */
import { InlineKeyboard } from "grammy";
import type { InterviewOutcome, Locale } from "../../db/schema.js";
import { t } from "../../i18n.js";
import type { Notification } from "../notifications/types.js";
import { openButton } from "./applicant-cards.js";

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
/** `io:<n|o|f|d>:<inviteId>`: next round, offer, not a fit, didn't come. */
export const OUTCOME_RE = new RegExp(`^io:(n|o|f|d):(${UUID})$`);
export const OUTCOME_CODES: Record<string, InterviewOutcome> = { n: "next_round", o: "offer", f: "not_fit", d: "no_show" };
const CODE_OF: Record<InterviewOutcome, string> = { next_round: "n", offer: "o", not_fit: "f", no_show: "d" };

type Fmt = { date: (iso: string) => string; time: (iso: string) => string };

export function reminderMessage(
  locale: Locale,
  n: Extract<Notification, { kind: "employer_interview_reminder" }>,
  name: string,
  fmt: Fmt,
): { text: string; keyboard: InlineKeyboard } {
  const lines = [
    t(locale, "employer_interview_reminder_note", { name, title: n.title, date: fmt.date(n.startsAt), time: fmt.time(n.startsAt) }),
  ];
  if (n.format === "in_person" && n.location) lines.push(t(locale, "interview_place", { place: n.location }));
  if (n.meetingUrl) lines.push(t(locale, "interview_link", { url: n.meetingUrl }));
  return { text: lines.join("\n"), keyboard: openButton(new InlineKeyboard(), locale, `/employer/applicants/${n.submissionId}`) };
}

export function outcomeKeyboard(locale: Locale, inviteId: string, submissionId: string): InlineKeyboard {
  const kb = new InlineKeyboard();
  const order: InterviewOutcome[] = ["next_round", "offer", "not_fit", "no_show"];
  order.forEach((o, i) => {
    kb.text(t(locale, `outcome.${o}`), `io:${CODE_OF[o]}:${inviteId}`);
    if (i % 2 === 1) kb.row();
  });
  return openButton(kb, locale, `/employer/applicants/${submissionId}`);
}

export function outcomeMessage(
  locale: Locale,
  n: Extract<Notification, { kind: "employer_interview_outcome" }>,
  name: string,
): { text: string; keyboard: InlineKeyboard } {
  return {
    text: t(locale, "employer_interview_outcome_note", { name, title: n.title }),
    keyboard: outcomeKeyboard(locale, n.inviteId, n.submissionId),
  };
}
