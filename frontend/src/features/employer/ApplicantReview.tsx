import { useEffect, useId, useState } from "react";
import { Icon } from "@/components/Icon";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/errorMessage";
import { ReviewChip } from "./ApplicantList";
import { clearQuote, showQuote } from "./quote";
import {
  reviewChip,
  reviewGroups,
  useCheckLine,
  useReportLine,
  type Review,
  type ReviewItem,
  type ReviewResult,
  type Submission,
} from "./submissions";

/** ✓ Shows · ◐ Partly · ○ Not in the CV · ? Ask in the interview. */
const MARK: Record<ReviewResult, { symbol: string; className: string }> = {
  meets: { symbol: "✓", className: "bg-lime text-ink" },
  partly: { symbol: "◐", className: "bg-lime-soft text-lime-ink" },
  not_shown: { symbol: "○", className: "bg-canvas text-ink-3" },
  interview: { symbol: "?", className: "bg-apricot-soft text-apricot-ink" },
};

const lineButton =
  "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full px-3 text-sm font-semibold text-ink-2 hover:bg-canvas hover:text-ink disabled:cursor-not-allowed disabled:opacity-50";

function Line({
  companyId,
  submissionId,
  item,
  readOnly,
  cvRoot,
}: {
  companyId: string;
  submissionId: string;
  item: ReviewItem;
  readOnly: boolean;
  cvRoot: () => HTMLElement | null;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const check = useCheckLine(companyId, submissionId);
  const report = useReportLine(companyId, submissionId);
  const [open, setOpen] = useState(false);
  const [quoteShown, setQuoteShown] = useState(false);
  const [inMessage, setInMessage] = useState(false);
  const menuId = useId();
  const mark = MARK[item.effective];
  const text =
    item.source === "experience" && item.years !== undefined
      ? t("employer.review.page.years", { count: item.years })
      : item.source === "language" && item.language
        ? t("employer.review.page.language", { language: item.language })
        : item.text;
  const toggleQuote = () => {
    if (quoteShown) {
      clearQuote();
      setQuoteShown(false);
      return;
    }
    setQuoteShown(true);
    setInMessage(!showQuote(cvRoot(), item.quote ?? ""));
  };
  const decide = (verdict: "meets" | "not_met" | "clear") =>
    check.mutate(
      { itemId: item.id, verdict },
      {
        onSuccess: () => {
          setOpen(false);
          announce(t("employer.review.page.saved"));
        },
      },
    );
  return (
    <li className="flex gap-3 py-3">
      <span
        aria-hidden="true"
        className={cn("mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full text-sm font-semibold", mark.className)}
      >
        {mark.symbol}
      </span>
      <div className="min-w-0 flex-1">
        <p className="wrap-break-word">
          <span className="sr-only">{t(`employer.review.page.result.${item.effective}`)}: </span>
          <span className="font-semibold">{text}</span>
          <span className="text-sm text-ink-3"> · {t(`employer.review.page.result.${item.effective}`)}</span>
        </p>
        {item.checkedBy ? (
          <p className="mt-1 text-sm text-ink-2">
            {item.checkedBy.name
              ? t("employer.review.page.checkedBy", { name: item.checkedBy.name })
              : t("employer.review.page.checkedByTeam")}
            {item.result !== item.effective && (
              <span className="text-ink-3">
                {" "}
                · {t("employer.review.page.assistantSaid", { result: t(`employer.review.page.result.${item.result}`) })}
              </span>
            )}
          </p>
        ) : (
          <>
            {item.note && <p className="mt-1 text-sm leading-relaxed wrap-break-word text-ink-2">{item.note}</p>}
            {item.adjusted === "no_quote" && <p className="mt-1 text-sm text-ink-3">{t("employer.review.page.noQuote")}</p>}
            {/* H9: a question where only a yes fits is decided by the candidate's answer, not by the CV. */}
            {item.source === "question" && (
              <p className="mt-1 text-sm text-ink-2">
                {t(
                  item.adjusted === "answered_no"
                    ? "screening.review.answeredNo"
                    : item.adjusted === "not_asked"
                      ? "screening.review.notAsked"
                      : "screening.review.answeredYes",
                )}
              </p>
            )}
            {item.adjusted === "years_short" && <p className="mt-1 text-sm text-ink-3">{t("employer.review.page.yearsShort")}</p>}
          </>
        )}
        {quoteShown && item.quote && item.source !== "question" && (
          <blockquote className="mt-2 rounded-xl bg-canvas px-3 py-2 text-sm leading-relaxed wrap-break-word text-ink-2">
            “{item.quote}”{inMessage && <span className="mt-1 block text-ink-3">{t("employer.review.page.inMessage")}</span>}
          </blockquote>
        )}
        <div className="mt-1 -ml-3 flex flex-wrap items-center">
          {item.quote && item.source !== "question" && (
            <button type="button" className={lineButton} aria-pressed={quoteShown} onClick={toggleQuote}>
              <Icon name="search" size={14} aria-hidden="true" />
              {quoteShown ? t("employer.review.page.hideQuote") : t("employer.review.page.showQuote")}
            </button>
          )}
          <button type="button" className={lineButton} aria-expanded={open} aria-controls={menuId} onClick={() => setOpen(!open)}>
            {t("employer.review.page.wrong")}
          </button>
        </div>
        {open && (
          <div id={menuId} className="mt-1 flex flex-wrap gap-2">
            {!readOnly && item.effective !== "meets" && (
              <button type="button" className={cn(lineButton, "bg-canvas")} disabled={check.isPending} onClick={() => decide("meets")}>
                {t("employer.review.page.hasIt")}
              </button>
            )}
            {!readOnly && item.effective !== "not_shown" && (
              <button type="button" className={cn(lineButton, "bg-canvas")} disabled={check.isPending} onClick={() => decide("not_met")}>
                {t("employer.review.page.notHave")}
              </button>
            )}
            {!readOnly && item.checkedBy && (
              <button type="button" className={cn(lineButton, "bg-canvas")} disabled={check.isPending} onClick={() => decide("clear")}>
                {t("employer.review.page.undo")}
              </button>
            )}
            {report.isSuccess ? (
              <p role="status" className="flex min-h-11 items-center text-sm text-ink-2">
                {t("employer.review.page.reported")}
              </p>
            ) : (
              <button
                type="button"
                className={cn(lineButton, "bg-canvas")}
                disabled={report.isPending}
                onClick={() => report.mutate(item.id)}
              >
                <Icon name="flag" size={14} aria-hidden="true" />
                {t("employer.review.page.report")}
              </button>
            )}
          </div>
        )}
        {(check.error || report.error) && (
          <p role="alert" className="mt-1 text-sm text-danger">
            {errorMessage(i18n, check.error ?? report.error)}
          </p>
        )}
      </div>
    </li>
  );
}

function Status({ review }: { review: Review }) {
  const { t } = useI18n();
  const answered = review.items.length > 0 || review.band === "check";
  if (review.stale)
    return (
      <p className="mt-2 text-sm text-ink-3">
        {t(review.status === "pending" ? "employer.review.page.stale" : "employer.review.page.staleKept")}
      </p>
    );
  if (answered) return null;
  if (review.status === "pending") return <p className="mt-2 text-ink-2">{t("employer.review.status.pending")}</p>;
  if (review.status === "waiting_allowance") return <p className="mt-2 text-ink-2">{t("employer.review.status.waiting")}</p>;
  if (review.status === "failed") return <p className="mt-2 text-ink-2">{t("employer.review.status.failed")}</p>;
  return null;
}

/**
 * The top of an applicant's page (HIRING_PLAN.md H3 step 9): the assistant's short summary, then every checklist line
 * with its quote (shown in the CV), the employer's own checks and "Report a mistake", and the blind line. A flagged
 * CV gets only the warning to read it yourself.
 */
export function ApplicantReview({
  companyId,
  submission,
  readOnly,
  cvRoot,
}: {
  companyId: string;
  submission: Submission;
  readOnly: boolean;
  cvRoot: () => HTMLElement | null;
}) {
  const { t } = useI18n();
  const review = submission.review;
  useEffect(() => clearQuote, []);
  if (!review || (review.status === "unavailable" && !review.items.length)) return null;
  const chip = reviewChip(review);
  const groups = reviewGroups(review);
  const flagged = review.band === "check";
  return (
    <section aria-labelledby="applicant-review" className="mt-8 rounded-card bg-surface p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="applicant-review" className="text-xl font-semibold">
          {t("employer.review.page.title")}
        </h2>
        {chip && <ReviewChip chip={chip} />}
      </div>
      <Status review={review} />
      {flagged && (
        <p className="mt-4 flex gap-2 rounded-xl bg-apricot-soft p-4 leading-relaxed text-apricot-ink">
          <Icon name="flag" size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
          {t("employer.review.page.flagged")}
        </p>
      )}
      {review.summary && (
        <div className="mt-4">
          <h3 className="text-[0.9375rem] font-semibold text-ink-3">{t("employer.review.page.summary")}</h3>
          <p className="mt-1 leading-relaxed wrap-break-word">{review.summary}</p>
        </div>
      )}
      {!flagged && review.items.length === 0 && review.band === "no_checklist" && (
        <p className="mt-4 text-ink-2">{t("employer.review.page.noChecklist")}</p>
      )}
      {(["must", "nice"] as const).map(
        (kind) =>
          groups[kind].length > 0 && (
            <div key={kind} className="mt-5">
              <h3 className="text-[0.9375rem] font-semibold text-ink-3">{t(`employer.review.page.${kind}`)}</h3>
              <ul className="mt-1 divide-y divide-ink/8">
                {groups[kind].map((item) => (
                  <Line key={item.id} companyId={companyId} submissionId={submission.id} item={item} readOnly={readOnly} cvRoot={cvRoot} />
                ))}
              </ul>
            </div>
          ),
      )}
      {(review.items.length > 0 || review.summary || flagged) && (
        <p className="mt-5 border-t border-ink/10 pt-4 text-sm leading-relaxed text-ink-3">{t("employer.review.page.blind")}</p>
      )}
    </section>
  );
}
