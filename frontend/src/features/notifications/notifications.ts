import type { NotificationItem } from "@/api/types";
import type { Translator } from "@/i18n";
import { config } from "@/lib/config";
import { formatDate, formatDay, formatTime } from "@/lib/dates";

const string = (data: Record<string, unknown>, key: string) => (typeof data[key] === "string" ? (data[key] as string) : "");
const number = (data: Record<string, unknown>, key: string) => (typeof data[key] === "number" ? (data[key] as number) : 0);
const count = (data: Record<string, unknown>, key: string) => (Array.isArray(data[key]) ? data[key].length : 0);
const title = (data: Record<string, unknown>, i18n: Translator) => string(data, "title") || i18n.t("notifications.job");

/** Notification data is a snapshot from the API; unknown codes never become visible text. */
export function notificationText(item: NotificationItem, i18n: Translator): string {
  const { data, kind } = item;
  const job = title(data, i18n);
  const company = string(data, "company") || i18n.t("notifications.companyUnknown");
  const time = (iso: string) => (iso ? formatTime(iso, i18n.locale) : i18n.t("notifications.timeUnknown"));
  switch (kind) {
    case "match":
      return i18n.t("notifications.kind.match", { title: job, company });
    case "digest":
      return count(data, "sentApplicationIds")
        ? i18n.t("notifications.kind.digestSent", { count: count(data, "matchIds"), sent: count(data, "sentApplicationIds") })
        : i18n.t("notifications.kind.digest", { count: count(data, "matchIds") });
    case "application_scheduled":
      return string(data, "origin") === "autopilot"
        ? i18n.t("notifications.kind.scheduledAuto", { title: job, time: time(string(data, "sendAt")) })
        : i18n.t("notifications.kind.scheduled", { title: job, time: time(string(data, "sendAt")) });
    case "application_sent":
      return data.test === true ? i18n.t("notifications.kind.sentTest", { title: job }) : i18n.t("notifications.kind.sent", { title: job });
    case "application_failed":
      return `${i18n.t("notifications.kind.failed", { title: job })} ${i18n.tCode("applications.failure", string(data, "code")) ?? ""}`.trim();
    case "application_needs_you": {
      const reasons = Array.isArray(data.reasons)
        ? data.reasons.map((reason) => i18n.tCode("applications.needs", String(reason)) ?? i18n.t("notifications.reasonUnknown"))
        : [];
      return i18n.t("notifications.kind.needsYou", { title: job, reasons: reasons.join(", ") });
    }
    case "application_answers_needed":
      // HIRING_PLAN.md H9: Autopilot prepared it, and the employer's questions wait for the candidate.
      return i18n.t("notifications.kind.answersNeeded", { title: job, count: Math.max(1, number(data, "count")) });
    case "channel_degraded":
      return i18n.t("notifications.kind.degraded", {
        channel:
          i18n.tCode("settings.channelName", string(data, "channel"), { app: config.appName }) ?? i18n.t("notifications.channelUnknown"),
      });
    case "mailbox_disconnected":
      return i18n.t("notifications.kind.mailbox");
    case "follow_up_due":
      return i18n.t("notifications.kind.followUp", { title: job, days: number(data, "days") });
    case "interview_reminder":
      return string(data, "when") === "day_before"
        ? i18n.t("notifications.kind.interviewTomorrow", { time: time(string(data, "startsAt")), title: job })
        : i18n.t("notifications.kind.interviewSoon", { time: time(string(data, "startsAt")), title: job });
    case "weekly_report":
      return i18n.t("notifications.kind.weekly", {
        matched: number(data, "matched"),
        applied: number(data, "applied"),
        responses: number(data, "responses"),
        interviews: number(data, "interviews"),
      });
    case "employer_company_reviewed": {
      const name = string(data, "companyName") || company;
      const verification = string(data, "verification");
      if (verification === "verified") return i18n.t("employer.inbox.verified", { company: name });
      if (verification === "unverified") return i18n.t("employer.inbox.unverified", { company: name });
      const reason = i18n.tCode("employer.verify.reasons", string(data, "reason")) ?? i18n.t("employer.verify.reasonOther");
      return i18n.t("employer.inbox.rejected", { company: name, reason });
    }
    case "employer_posting_reviewed": {
      const posting = string(data, "title") || i18n.t("employer.vacancies.untitled");
      if (string(data, "decision") === "approved") return i18n.t("employer.vacancies.inbox.approved", { title: posting });
      if (string(data, "decision") === "removed") return i18n.t("employer.vacancies.inbox.removed", { title: posting });
      if (string(data, "decision") === "restored") return i18n.t("employer.vacancies.inbox.restored", { title: posting });
      if (string(data, "decision") === "unclaimed") return i18n.t("employer.vacancies.inbox.unclaimed", { title: posting });
      const reason = i18n.tCode("employer.vacancies.refusal", string(data, "reason")) ?? i18n.t("employer.vacancies.refusalOther");
      return i18n.t("employer.vacancies.inbox.rejected", { title: posting, reason });
    }
    case "employer_posting_expiring": {
      const at = string(data, "expiresAt");
      const line = i18n.t("employer.vacancies.inbox.expiring", {
        title: string(data, "title") || i18n.t("employer.vacancies.untitled"),
        date: at ? formatDate(at, i18n.locale, { day: "numeric", month: "long" }) : i18n.t("notifications.timeUnknown"),
      });
      // H4: how many still wait, and what happens to them if it closes.
      const waiting = number(data, "waiting");
      return waiting > 0 ? `${line} ${i18n.t("employer.vacancies.inbox.expiringWaiting", { count: waiting })}` : line;
    }
    case "employer_new_applicant":
      return i18n.t("employer.applicants.inbox.newApplicant", { title: job });
    case "employer_applicants_waiting":
      return i18n.t("employer.applicants.inbox.waiting", { count: number(data, "waiting") });
    case "employer_brief": {
      // H5: "waiting" is a part of the new applicants, so it is not counted twice.
      const count = ["newApplicants", "interviewsToday", "offersWaiting", "closingSoon"].reduce((sum, key) => sum + number(data, key), 0);
      return i18n.t("employer.telegram.inboxBrief", { company: string(data, "companyName"), count });
    }
    case "employer_update": {
      const stage = string(data, "stage");
      const reason = i18n.tCode("applications.platform.employerReason", string(data, "reason") || "not_stated") ?? "";
      if (stage === "rejected") return i18n.t("applications.platform.inbox.rejected", { title: job, reason });
      return (
        i18n.tCode("applications.platform.inbox", stage, { title: job }) ?? i18n.t("applications.platform.inbox.fallback", { title: job })
      );
    }
    case "interview_invite":
    case "interview_invite_cancelled": {
      const at = string(data, "startsAt");
      const params = { title: job, day: at ? formatDay(at, i18n.locale) : i18n.t("notifications.timeUnknown"), time: time(at) };
      return kind === "interview_invite"
        ? i18n.t("applications.invite.inbox.invite", params)
        : i18n.t("applications.invite.inbox.cancelled", params);
    }
    case "employer_invite_answered": {
      const at = string(data, "startsAt");
      const params = {
        title: job,
        day: at ? formatDay(at, i18n.locale) : i18n.t("notifications.timeUnknown"),
        time: time(at),
        reason: i18n.tCode("employer.invites.declineReason", string(data, "reason") || "time") ?? "",
      };
      return string(data, "answer") === "accepted"
        ? i18n.t("employer.invites.inbox.accepted", params)
        : i18n.t("employer.invites.inbox.declined", params);
    }
    // H7: the team's interview reminder and "How did it go?", the candidate's answer to an offer, and the offer itself.
    case "employer_interview_reminder":
      return i18n.t("employer.interviewing.inbox.reminder", { title: job, time: time(string(data, "startsAt")) });
    case "employer_interview_outcome":
      return i18n.t("employer.interviewing.inbox.outcome", { title: job });
    case "employer_offer_answered":
      return (
        i18n.tCode("employer.interviewing.inbox.offer", string(data, "answer"), { title: job }) ?? i18n.t("notifications.kind.unknown")
      );
    case "employer_offer": {
      const by = string(data, "answerBy");
      const day = by ? formatDay(`${by}T12:00:00`, i18n.locale) : i18n.t("notifications.timeUnknown");
      return string(data, "event") === "withdrawn"
        ? i18n.t("applications.employerOffer.inbox.withdrawn", { title: job })
        : i18n.t("applications.employerOffer.inbox.sent", { title: job, day });
    }
    // H12: a colleague mentioned you in a note; the note itself is read on the applicant's page.
    case "employer_mention": {
      const by = string(data, "by");
      return by ? i18n.t("teamwork.inbox.mention", { by, title: job }) : i18n.t("teamwork.inbox.mentionAnon", { title: job });
    }
    // H10: a company the person applied to invites them to a new vacancy.
    case "employer_invitation":
      return i18n.t("notifications.kind.invitation", { company, title: job });
    // H8: the weekly report is ready; numbers stay on its page.
    case "employer_weekly_report":
      return i18n.t("employer.day.inbox.weekly", { company: string(data, "companyName") });
    case "admin_review_needed":
      return i18n.tCode("employer.inbox.review", string(data, "queue")) ?? i18n.t("notifications.kind.unknown");
    default:
      return i18n.t("notifications.kind.unknown");
  }
}

export function notificationTarget(item: NotificationItem): string {
  const id = (key: string) => encodeURIComponent(string(item.data, key));
  if ((item.kind === "match" || item.kind === "employer_invitation") && string(item.data, "vacancyId")) return `/jobs/${id("vacancyId")}`;
  if ((item.kind.startsWith("application_") || item.kind === "follow_up_due") && string(item.data, "applicationId"))
    return `/applications/${id("applicationId")}`;
  if (item.kind === "interview_reminder" && string(item.data, "interviewId")) return `/interviews/${id("interviewId")}`;
  if (item.kind === "channel_degraded") return "/settings/assistant";
  if (item.kind === "mailbox_disconnected") return "/settings/account";
  if (item.kind === "weekly_report") return "/applications";
  if (item.kind === "employer_company_reviewed") return "/employer/company";
  if ((item.kind === "employer_posting_reviewed" || item.kind === "employer_posting_expiring") && string(item.data, "postingId"))
    return `/employer/vacancies/${id("postingId")}/edit`;
  if (item.kind === "employer_new_applicant" && string(item.data, "submissionId")) return `/employer/applicants/${id("submissionId")}`;
  if (item.kind === "employer_applicants_waiting") return "/employer/applicants";
  if (item.kind === "employer_brief") return "/employer";
  if (item.kind === "employer_weekly_report") return `/employer/reports/${string(item.data, "week") ? id("week") : "latest"}`;
  if (item.kind === "employer_update" && string(item.data, "applicationId")) return `/applications/${id("applicationId")}`;
  if ((item.kind === "interview_invite" || item.kind === "interview_invite_cancelled") && string(item.data, "applicationId"))
    return `/applications/${id("applicationId")}`;
  if (
    (item.kind === "employer_invite_answered" ||
      item.kind === "employer_interview_reminder" ||
      item.kind === "employer_interview_outcome" ||
      item.kind === "employer_mention" ||
      item.kind === "employer_offer_answered") &&
    string(item.data, "submissionId")
  )
    return `/employer/applicants/${id("submissionId")}`;
  if (item.kind === "employer_offer" && string(item.data, "applicationId")) return `/applications/${id("applicationId")}`;
  if (item.kind === "admin_review_needed") return "/admin";
  return "/jobs";
}

export function dayGroups(items: NotificationItem[], now: number, i18n: Translator): { label: string; items: NotificationItem[] }[] {
  const groups = new Map<string, NotificationItem[]>();
  for (const item of items) {
    const day = new Date(item.createdAt).toDateString();
    groups.set(day, [...(groups.get(day) ?? []), item]);
  }
  const today = new Date(now).toDateString();
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  return [...groups].map(([day, group]) => ({
    label:
      day === today
        ? i18n.t("notifications.today")
        : day === yesterday.toDateString()
          ? i18n.t("notifications.yesterday")
          : formatDay(group[0]!.createdAt, i18n.locale, now),
    items: group,
  }));
}
