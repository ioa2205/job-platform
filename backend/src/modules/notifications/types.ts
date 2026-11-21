/**
 * What the assistant tells a candidate. Producers (matching, sending, follow-ups, interviews) create a
 * Notification; delivery channels (Telegram today; push and email later) decide how to show it.
 * Each notification carries a small snapshot (title, company) so the in-app inbox can show it without joins.
 */
import type { ApplicationChannel, CompanyVerification, SubmissionStage } from "../../db/schema.js";

type VacancyRef = { vacancyId: string; title: string; company: string | null };

export type Notification =
  | ({ kind: "match"; matchId: string; score: number } & VacancyRef)
  | { kind: "digest"; matchIds: string[]; sentApplicationIds: string[] }
  | ({ kind: "application_scheduled"; applicationId: string; sendAt: string; origin: "candidate" | "autopilot" } & VacancyRef)
  | ({ kind: "application_sent"; applicationId: string; test: boolean } & VacancyRef)
  | ({ kind: "application_failed"; applicationId: string; code: string } & VacancyRef)
  | ({ kind: "application_needs_you"; applicationId: string; reasons: string[] } & VacancyRef)
  // HIRING_PLAN.md H9: the employer asks questions only the candidate can answer; nothing is sent until they do.
  | ({ kind: "application_answers_needed"; applicationId: string; count: number } & VacancyRef)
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
  | { kind: "weekly_report"; matched: number; applied: number; responses: number; interviews: number }
  // Hiring workspace (EMPLOYER_ADMIN_PLAN.md M2): sent to the company's owners after an admin decision.
  | {
      kind: "employer_company_reviewed";
      companyId: string;
      companyName: string;
      verification: Exclude<CompanyVerification, "pending">;
      reason: string | null;
    }
  // Sent to every admin when a queue gets new work; at most one per queue per hour (`notifyAdminsOfReview`).
  | { kind: "admin_review_needed"; queue: ReviewQueue }
  // M3: to every member of the company after an admin approved or refused a posting (reason is a code).
  // M4: also when an admin took its vacancy out of the feed ("removed") or put it back ("restored").
  // M8: and when an admin reversed the company's claim of a collected vacancy ("unclaimed").
  | {
      kind: "employer_posting_reviewed";
      companyId: string;
      companyName: string;
      postingId: string;
      title: string;
      decision: "approved" | "rejected" | "removed" | "restored" | "unclaimed";
      reason: string | null;
    }
  // M3: once per posting, to every member, when it leaves the feed within 3 days unless extended.
  // H4: `waiting` is how many applicants still wait for an answer (absent in older rows).
  | { kind: "employer_posting_expiring"; companyId: string; postingId: string; title: string; expiresAt: string; waiting?: number }
  // M5: to every member when an application arrives on the platform. The stored notification has no candidate name.
  // At most 10 a company per local day; after that one `employer_applicants_waiting` summary.
  // H5: in Telegram it is the applicant card (`applicant-cards.ts`), with the name, summary and buttons, sent only to
  // members whose setting is `instant`, once the review is ready or 180 seconds after delivery.
  | { kind: "employer_new_applicant"; companyId: string; postingId: string | null; submissionId: string; title: string }
  // M5: applicants still waiting for an answer (stage new or viewed), from the daily job or after the daily cap.
  | { kind: "employer_applicants_waiting"; companyId: string; waiting: number; oldestDays: number }
  // H5: the morning brief (`brief.ts`), counts only. Telegram adds the first three waiting people by name when sent.
  | {
      kind: "employer_brief";
      companyId: string;
      companyName: string;
      newApplicants: number;
      waiting: number;
      interviewsToday: number;
      offersWaiting: number;
      closingSoon: number;
      reviewPostingId: string | null;
    }
  // M5: to the candidate when the employer moved their application (reason is a rejection code).
  | ({ kind: "employer_update"; applicationId: string; stage: SubmissionStage; reason: string | null } & VacancyRef)
  // M6: to the candidate when an employer invites them to an interview, or cancels an invitation (accepted or not).
  | ({
      kind: "interview_invite";
      applicationId: string;
      inviteId: string;
      startsAt: string;
      /** H7: every offered time (1–3), earliest first. Older notifications have only `startsAt`. */
      slots?: string[];
      format: "online" | "in_person" | "phone";
    } & VacancyRef)
  // H7: to the candidate when an employer sends a job offer, or withdraws it. Essential.
  | ({ kind: "employer_offer"; applicationId: string; offerId: string; event: "sent" | "withdrawn"; answerBy: string } & VacancyRef)
  // H10: to a past applicant when the company invites them to a new vacancy. Not essential: it waits while paused.
  | ({ kind: "employer_invitation"; invitationId: string; companyId: string } & VacancyRef)
  | ({ kind: "interview_invite_cancelled"; applicationId: string; inviteId: string; startsAt: string; accepted: boolean } & VacancyRef)
  // M6: to every member when the candidate accepted or declined. No candidate name (it may reach Telegram).
  | {
      kind: "employer_invite_answered";
      companyId: string;
      submissionId: string;
      inviteId: string;
      answer: "accepted" | "declined";
      reason: "time" | "not_interested" | null;
      startsAt: string;
      title: string;
    }
  // H7: two hours before an interview, to the member who arranged it. The name is looked up when it reaches Telegram,
  // so the stored notification never keeps it after the CV is gone.
  | {
      kind: "employer_interview_reminder";
      companyId: string;
      submissionId: string;
      inviteId: string;
      startsAt: string;
      format: "online" | "in_person" | "phone";
      location: string | null;
      meetingUrl: string | null;
      title: string;
    }
  // H7: "How did it go?" after the interview ended, with Next round / Offer / Not a fit / Didn't come in Telegram.
  | { kind: "employer_interview_outcome"; companyId: string; submissionId: string; inviteId: string; startsAt: string; title: string }
  // H7: the candidate answered an offer (or it expired). No name.
  | {
      kind: "employer_offer_answered";
      companyId: string;
      submissionId: string;
      offerId: string;
      answer: "accepted" | "discuss" | "declined" | "expired";
      title: string;
    }
  // H12: a colleague mentioned the member in a note about an applicant. No name and never the note itself: the
  // Telegram text reads the applicant's name when it is sent, like the interview reminder.
  | {
      kind: "employer_mention";
      companyId: string;
      submissionId: string;
      noteId: string;
      title: string;
      /** The colleague's display name, null when they have none. */
      by: string | null;
    }
  // H8: the weekly report is ready (Mondays, to owners and recruiters). Numbers only; the page has the rest.
  | {
      kind: "employer_weekly_report";
      companyId: string;
      companyName: string;
      week: string;
      applied: number;
      answered: number;
      interviews: number;
      hires: number;
      answerRate: number | null;
    };

export type ReviewQueue = "company" | "posting" | "report";

export type NotificationKind = Notification["kind"];

/**
 * Notifications about the hiring workspace or the admin's queues. They are not about the person's own job search,
 * so the candidate "pause" switch does not hold them back.
 */
export const WORKSPACE_KINDS = new Set<NotificationKind>([
  "employer_company_reviewed",
  "admin_review_needed",
  "employer_posting_reviewed",
  "employer_posting_expiring",
  "employer_new_applicant",
  "employer_applicants_waiting",
  "employer_invite_answered",
  "employer_brief",
  "employer_interview_reminder",
  "employer_interview_outcome",
  "employer_offer_answered",
  "employer_weekly_report",
  "employer_mention",
]);

/** Kinds named `employer_…` that go to the candidate: what an employer did about their application. */
export const CANDIDATE_EMPLOYER_KINDS: readonly string[] = ["employer_update", "employer_offer", "employer_invitation"];

/** Kinds shown in the hiring workspace's inbox (`audience=employer`); every other kind belongs to job search. */
export function isEmployerKind(kind: string): boolean {
  return kind.startsWith("employer_") && !CANDIDATE_EMPLOYER_KINDS.includes(kind);
}

/**
 * Sent even while the candidate has paused the assistant: they report something already under way or
 * something only the candidate can fix. Everything else waits until they resume.
 */
export const ESSENTIAL_KINDS = new Set<NotificationKind>([
  "application_failed",
  "application_needs_you",
  "application_answers_needed",
  "channel_degraded",
  "mailbox_disconnected",
  "interview_reminder",
  "employer_update",
  "interview_invite",
  "interview_invite_cancelled",
  "employer_offer",
]);
