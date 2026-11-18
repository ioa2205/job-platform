import type { Translator } from "@/i18n";
import { formatDate } from "@/lib/dates";
import type { Posting, PostingStatus } from "./postings";

/** Status colours follow D09: lime = live, apricot = waiting or needs you, canvas = quiet, danger-soft = refused. */
export const statusTone: Record<PostingStatus, string> = {
  draft: "bg-canvas text-ink-2",
  pending_review: "bg-apricot-soft text-apricot-ink",
  published: "bg-lime-soft text-lime-ink",
  paused: "bg-canvas text-ink-2",
  closed: "bg-canvas text-ink-3",
  rejected: "bg-danger-soft text-danger",
};

export const statusDot: Record<PostingStatus, string> = {
  draft: "bg-ink-4",
  pending_review: "bg-apricot",
  published: "bg-lime",
  paused: "bg-ink-4",
  closed: "bg-ink-4",
  rejected: "bg-danger",
};

/** The state to show: a published posting whose vacancy a moderator removed (M4) reads as not published. */
export function shownStatus(p: Posting): PostingStatus {
  return p.status === "published" && p.reviewReason === "taken_down" ? "rejected" : p.status;
}

/** The plain sentence next to a posting: where it stands for candidates, with the reason codes translated. */
export function statusLine(p: Posting, i18n: Translator): string {
  const { t, tCode, locale } = i18n;
  switch (p.status) {
    case "draft":
      return t("employer.vacancies.line.draft");
    case "pending_review":
      return t("employer.vacancies.line.pending");
    case "published":
      // A moderator removed its vacancy (EMPLOYER_ADMIN_PLAN.md M4); it stays published so it can be restored.
      if (p.reviewReason === "taken_down") return t("employer.vacancies.line.takenDown");
      return t("employer.vacancies.line.live", {
        date: p.expiresAt ? formatDate(p.expiresAt, locale, { day: "numeric", month: "long" }) : "",
      });
    case "paused":
      return t("employer.vacancies.line.paused");
    case "closed":
      // An admin reversed the company's claim of a collected vacancy (EMPLOYER_ADMIN_PLAN.md M8).
      if (p.reviewReason === "unclaimed") return t("employer.vacancies.line.unclaimed");
      return t("employer.vacancies.line.closed", {
        reason: tCode("employer.vacancies.closedReasons", p.closedReason ?? "") ?? t("employer.vacancies.closedOther"),
      });
    case "rejected":
      return t("employer.vacancies.line.rejected", {
        reason: tCode("employer.vacancies.refusal", p.reviewReason ?? "") ?? t("employer.vacancies.refusalOther"),
      });
  }
}
