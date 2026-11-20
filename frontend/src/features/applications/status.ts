import type { Application, ApplicationListItem, ApplicationStatus, AssistantView } from "@/api/types";
import type { Translator } from "@/i18n";

export type ApplicationView = "review" | "scheduled" | "detail";
export function applicationView(status: ApplicationStatus): ApplicationView {
  if (status === "preparing" || status === "prepared") return "review";
  if (status === "approved" || status === "sending") return "scheduled";
  return "detail";
}

export type TrackerGroup = "needs" | "waiting" | "closed";
export type TrackerAction = "review" | "open" | "fix" | "check" | "followUp" | "update" | "prepare" | null;
export function trackerRow(
  item: ApplicationListItem,
  now: number,
): {
  group: TrackerGroup;
  action: TrackerAction;
  dot: "lime" | "apricot" | "hollow" | "neutral" | "good" | "none";
  detail: "writing" | "prepared" | "undo" | "failed" | "unconfirmed" | "recorded" | "day" | "reply" | "interview" | "offer" | null;
  followUpDate: string | null;
} {
  const { status } = item;
  const followUpDate = status === "submitted" && item.submittedAt ? nextFollowUpDate(item.submittedAt) : null;
  void now;
  switch (status) {
    case "preparing":
      return { group: "needs", action: null, dot: "lime", detail: "writing", followUpDate };
    case "prepared":
      return { group: "needs", action: "review", dot: "apricot", detail: "prepared", followUpDate };
    case "approved":
      return { group: "needs", action: "open", dot: "lime", detail: "undo", followUpDate };
    case "failed":
      return { group: "needs", action: "fix", dot: "apricot", detail: "failed", followUpDate };
    case "submission_unconfirmed":
      return { group: "needs", action: "check", dot: "hollow", detail: "unconfirmed", followUpDate };
    case "responded":
      return { group: "needs", action: "update", dot: "apricot", detail: "reply", followUpDate };
    case "interview":
      return { group: "needs", action: "prepare", dot: "apricot", detail: "interview", followUpDate };
    case "offer":
      return { group: "needs", action: "open", dot: "apricot", detail: "offer", followUpDate };
    case "rejected":
    case "withdrawn":
      return { group: "closed", action: null, dot: "none", detail: "day", followUpDate };
    case "test_recorded":
      return { group: "waiting", action: null, dot: "neutral", detail: "recorded", followUpDate };
    case "submitted":
    case "viewed":
      return { group: "waiting", action: null, dot: status === "viewed" ? "good" : "neutral", detail: "day", followUpDate };
    case "no_response":
      return { group: "waiting", action: "followUp", dot: "neutral", detail: "day", followUpDate };
    case "sending":
      return { group: "waiting", action: null, dot: "lime", detail: null, followUpDate };
  }
}

export function sendMode(
  application: Pick<Application, "automatic">,
  _assistant?: Pick<AssistantView, "paused" | "testMode">,
): "assistant" | "candidate" {
  return application.automatic?.available ? "assistant" : "candidate";
}

export function changesSummary(
  changes: Application["changes"],
): { key: "summary" | "bullets" | "jobs" | "skills" | "nothing"; count?: number }[] {
  if (!changes) return [];
  const parts: ReturnType<typeof changesSummary> = [];
  if (changes.summaryTailored) parts.push({ key: "summary" });
  if (changes.bulletsRewritten) parts.push({ key: "bullets", count: changes.bulletsRewritten });
  if (changes.experienceLeftOut.length) parts.push({ key: "jobs", count: changes.experienceLeftOut.length });
  if (changes.skillsLeftOut.length) parts.push({ key: "skills", count: changes.skillsLeftOut.length });
  parts.push({ key: "nothing" });
  return parts;
}

export function funnel(counts: Record<string, number>): { sent: number; replied: number; interview: number; offers: number } {
  const n = (status: string) => counts[status] ?? 0;
  return {
    sent: ["submitted", "viewed", "no_response", "responded", "interview", "offer", "rejected"].reduce((a, s) => a + n(s), 0),
    replied: n("responded") + n("interview") + n("offer"),
    interview: n("interview") + n("offer"),
    offers: n("offer"),
  };
}

export function trackerCounts(counts: Record<string, number>): { needs: number; waiting: number; closed: number } {
  const sum = (statuses: ApplicationStatus[]) => statuses.reduce((total, status) => total + (counts[status] ?? 0), 0);
  return {
    needs: sum(["preparing", "prepared", "approved", "failed", "submission_unconfirmed", "responded", "interview", "offer"]),
    waiting: sum(["sending", "test_recorded", "submitted", "viewed", "no_response"]),
    closed: sum(["rejected", "withdrawn"]),
  };
}

export function nextFollowUpDate(submittedAt: string): string {
  return new Date(new Date(submittedAt).getTime() + 7 * 86_400_000).toISOString();
}

/**
 * What the employer did, for applications delivered on the platform (EMPLOYER_ADMIN_PLAN.md M5): "Viewed by the
 * employer", "Says they contacted you", "Not selected — position filled". Null for every other application, and for
 * stages the candidate does not need to hear about (new, withdrawn).
 */
export function employerStatusLine(
  employer: Application["employer"] | null | undefined,
  i18n: Translator,
  company?: string | null,
): string | null {
  if (!employer || employer.stage === "new" || employer.stage === "withdrawn") return null;
  const reason =
    i18n.tCode("applications.platform.employerReason", employer.reason ?? "not_stated") ??
    i18n.t("applications.platform.employerReason.not_stated");
  // H4: "{company} closed this vacancy", with "The employer" when the vacancy names no company.
  return i18n.tCode("applications.platform.employerStage", employer.stage, {
    reason,
    company: company || i18n.t("applications.platform.theEmployer"),
  });
}
