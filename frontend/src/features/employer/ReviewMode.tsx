import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Button } from "@/components/Button";
import { buttonClass } from "@/components/buttonStyles";
import { Icon } from "@/components/Icon";
import { EmptyState, ErrorState, Skeleton } from "@/components/States";
import { CvDocument } from "@/features/applications/CvDocument";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { formatDay } from "@/lib/dates";
import { errorMessage } from "@/lib/errorMessage";
import { reviewKey, type ReviewKey } from "./answering";
import { ApplicantReview } from "./ApplicantReview";
import { RejectDialog } from "./RejectDialog";
import {
  asTailoredCv,
  reviewOrder,
  reviewQueueQueryOptions,
  stageActions,
  submissionQueryOptions,
  useChangeStage,
  type RejectionReason,
} from "./submissions";

/**
 * Review mode (HIRING_PLAN.md H4 frontend 2): new applicants to one vacancy, one at a time, in the queue's order
 * (waiting more than 3 days first, then the fit order). The card shows the summary, checklist and message with the
 * CV folded. Shortlist · Not a fit · Later · Open, with S, N, L and Enter only while the card itself has focus
 * (WCAG 2.1.4). The order is read once, so answering someone doesn't reshuffle the people still to come.
 */
export function ReviewMode({
  companyId,
  postingId,
  only,
  readOnly,
}: {
  companyId: string;
  postingId: string;
  only: readonly string[] | undefined;
  readOnly: boolean;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const queue = useQuery(reviewQueueQueryOptions(companyId, postingId));
  const [order, setOrder] = useState<string[] | null>(null);
  const [index, setIndex] = useState(0);
  const [later, setLater] = useState(0);
  if (order === null && queue.data) setOrder(reviewOrder(queue.data.ids, only));

  if (order === null) {
    if (queue.isError) return <ErrorState error={queue.error} onRetry={() => void queue.refetch()} />;
    return <Skeleton className="mt-6 h-[32rem]" />;
  }
  if (order.length === 0)
    return (
      <div className="mt-6">
        <EmptyState
          title={t("employer.answering.review.empty")}
          body={t("employer.answering.review.emptyBody")}
          action={<BackLink postingId={postingId} />}
        />
      </div>
    );
  if (index >= order.length)
    return (
      <section className="mt-6 rounded-card bg-surface p-6 sm:p-8" aria-live="polite">
        <p className="flex items-start gap-2 text-lg font-semibold">
          <span aria-hidden="true" className="mt-2.5 size-2 shrink-0 rounded-full bg-lime" />
          {t("employer.answering.review.done")}
        </p>
        {later > 0 && (
          <p className="mt-2 text-ink-2">
            {t("employer.answering.review.savedLater")}: <span className="tabular-nums">{later}</span>
          </p>
        )}
        <div className="mt-5">
          <BackLink postingId={postingId} />
        </div>
      </section>
    );
  return (
    <ReviewCard
      key={order[index]}
      companyId={companyId}
      submissionId={order[index]!}
      current={index + 1}
      total={order.length}
      readOnly={readOnly}
      onNext={(saved) => {
        if (saved) setLater((n) => n + 1);
        setIndex((i) => i + 1);
      }}
    />
  );
}

function BackLink({ postingId }: { postingId: string }) {
  const { t } = useI18n();
  return (
    <Link to="/employer/vacancies/$postingId" params={{ postingId }} className={buttonClass({ variant: "secondary" })}>
      <Icon name="arrowLeft" size={18} aria-hidden="true" />
      {t("employer.answering.review.back")}
    </Link>
  );
}

function ReviewCard({
  companyId,
  submissionId,
  current,
  total,
  readOnly,
  onNext,
}: {
  companyId: string;
  submissionId: string;
  current: number;
  total: number;
  readOnly: boolean;
  onNext: (savedForLater: boolean) => void;
}) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const navigate = useNavigate();
  const submission = useQuery(submissionQueryOptions(companyId, submissionId));
  const change = useChangeStage(companyId);
  const [rejecting, setRejecting] = useState(false);
  const card = useRef<HTMLElement>(null);
  const cvRef = useRef<HTMLDivElement>(null);
  const data = submission.data;
  // Each new card takes focus so the keys keep working from one person to the next.
  useEffect(() => {
    if (data) card.current?.focus();
  }, [data]);

  if (submission.isError) return <ErrorState error={submission.error} onRetry={() => void submission.refetch()} />;
  if (!data) return <Skeleton className="mt-6 h-[32rem]" />;

  const actions = readOnly ? [] : stageActions(data.stage);
  const canShortlist = actions.includes("shortlisted");
  const canReject = actions.includes("rejected");
  const progress = t("employer.answering.review.progress", { current, total });

  const shortlist = () =>
    change.mutate(
      { submissionId, stage: "shortlisted" },
      {
        onSuccess: () => {
          announce(t("employer.applicants.detail.saved", { stage: t("employer.applicants.stage.shortlisted") }));
          onNext(false);
        },
      },
    );
  const reject = (reason: RejectionReason) =>
    change.mutate(
      { submissionId, stage: "rejected", rejectionReason: reason },
      {
        onSuccess: () => {
          setRejecting(false);
          announce(t("employer.applicants.detail.saved", { stage: t("employer.applicants.stage.rejected") }));
          onNext(false);
        },
      },
    );
  const open = () => void navigate({ to: "/employer/applicants/$submissionId", params: { submissionId } });
  const run = (action: ReviewKey) => {
    if (change.isPending) return;
    if (action === "shortlist" && canShortlist) shortlist();
    else if (action === "notFit" && canReject) {
      change.reset();
      setRejecting(true);
    } else if (action === "later") onNext(true);
    else if (action === "open") open();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    // Only on the card itself: a focused button, link or the folded CV keeps its own keys.
    if (event.target !== event.currentTarget) return;
    const action = reviewKey(event);
    if (!action) return;
    event.preventDefault();
    run(action);
  };

  return (
    <>
      <p className="mt-6 font-semibold text-ink-2 tabular-nums" aria-live="polite">
        {progress}
      </p>
      {/* The card takes focus so S, N, L and Enter work only here (WCAG 2.1.4); every action is also a button. */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
      <section
        ref={card}
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        tabIndex={0}
        onKeyDown={onKeyDown}
        aria-label={t("employer.answering.review.card", { current, total })}
        className="mt-3 rounded-card bg-surface p-5 outline-offset-4 focus-visible:outline-2 focus-visible:outline-ink sm:p-7"
      >
        <p className="wrap-break-word text-ink-3">{t("employer.applicants.applied", { day: formatDay(data.deliveredAt, locale) })}</p>
        <h2 className="mt-1 font-display text-display-sm font-medium wrap-anywhere">
          {data.fullName ?? t("employer.applicants.withdrawnName")}
        </h2>
        {data.headline && <p className="mt-1 text-lg wrap-break-word text-ink-2">{data.headline}</p>}
        {actions.length === 0 && <p className="mt-3 font-semibold">{t(`employer.applicants.stage.${data.stage}`)}</p>}
        <div className="mt-5 flex flex-wrap gap-2">
          <Button
            disabled={!canShortlist || change.isPending}
            busy={change.isPending && change.variables?.stage === "shortlisted"}
            onClick={() => run("shortlist")}
          >
            {t("employer.answering.review.shortlist")}
          </Button>
          <Button variant="secondary" className="bg-canvas" disabled={!canReject || change.isPending} onClick={() => run("notFit")}>
            {t("employer.answering.review.notFit")}
          </Button>
          <Button variant="secondary" className="bg-canvas" disabled={change.isPending} onClick={() => run("later")}>
            {t("employer.answering.review.later")}
          </Button>
          <Button variant="quiet" onClick={() => run("open")}>
            {t("employer.answering.review.open")}
            <Icon name="arrowRight" size={18} aria-hidden="true" />
          </Button>
        </div>
        <p className="mt-3 text-sm text-ink-3">{t("employer.answering.review.keys", { s: "S", n: "N", l: "L", enter: "Enter" })}</p>
        {change.error && !rejecting && (
          <p role="alert" className="mt-3 text-sm text-danger">
            {errorMessage(i18n, change.error)}
          </p>
        )}
      </section>
      {data.cv && <ApplicantReview companyId={companyId} submission={data} readOnly={readOnly} cvRoot={() => cvRef.current} />}
      {data.message && (
        <section className="mt-5 rounded-card bg-surface p-6">
          <h3 className="text-xl font-semibold">{t("employer.answering.review.message")}</h3>
          {data.message.subject && <p className="mt-3 font-semibold wrap-break-word">{data.message.subject}</p>}
          <p className="mt-3 leading-relaxed wrap-break-word whitespace-pre-line">{data.message.body}</p>
        </section>
      )}
      {data.cv && (
        <details className="group mt-5 rounded-card bg-surface p-6">
          <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-3 text-xl font-semibold">
            {t("employer.answering.review.cv")}
            <Icon name="chevronRight" size={18} aria-hidden="true" className="transition-transform group-open:rotate-90" />
          </summary>
          <div ref={cvRef} className="mt-4 overflow-x-auto">
            <CvDocument cv={asTailoredCv(data.cv)} language={data.language ?? undefined} />
          </div>
        </details>
      )}
      <RejectDialog
        open={rejecting}
        onOpenChange={(next) => {
          setRejecting(next);
          if (!next) card.current?.focus();
        }}
        name={data.fullName}
        busy={change.isPending}
        error={change.error}
        onConfirm={reject}
      />
    </>
  );
}
