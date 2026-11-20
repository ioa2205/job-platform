import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useId, useState } from "react";
import { ErrorState, Skeleton } from "@/components/States";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { formatDay } from "@/lib/dates";
import { errorMessage } from "@/lib/errorMessage";
import { ReviewChip } from "./ApplicantList";
import { BOARD_COLUMNS, columnCount, columnState, type BoardColumn } from "./answering";
import type { PostingCounts } from "./postings";
import { RejectDialog } from "./RejectDialog";
import {
  reviewChip,
  stageActions,
  submissionsQueryOptions,
  useChangeStage,
  type ListState,
  type StageTarget,
  type SubmissionRow,
} from "./submissions";

/**
 * The board (desktop only): columns New → Hired with a card per person (name, band, applied date). Every card has a
 * "Move to…" menu, so moving never needs dragging. Not a fit and Closed are folded at the end as counts that open the
 * list. A column shows its first page; the rest are a link to the list.
 */
export function Board({
  companyId,
  postingId,
  counts,
  readOnly,
  onShowList,
}: {
  companyId: string;
  postingId: string;
  counts: PostingCounts;
  readOnly: boolean;
  onShowList: (state: ListState) => void;
}) {
  const { t } = useI18n();
  const folded = (["rejected", "closed"] as const).map((stage) => ({ stage, count: counts.byStage[stage] ?? 0 }));
  return (
    <div>
      <div className="grid grid-cols-6 gap-3">
        {BOARD_COLUMNS.map((column) => (
          <Column
            key={column}
            companyId={companyId}
            postingId={postingId}
            column={column}
            count={columnCount(column, counts)}
            readOnly={readOnly}
            onShowList={onShowList}
          />
        ))}
      </div>
      {folded.some((f) => f.count > 0) && (
        <details className="mt-4 rounded-card bg-surface px-5 py-3">
          <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-ink-2">
            {t("employer.answering.board.folded")}
          </summary>
          <ul className="mt-2 flex flex-wrap gap-2 pb-2">
            {folded.map(
              (f) =>
                f.count > 0 && (
                  <li key={f.stage}>
                    <button
                      type="button"
                      onClick={() => onShowList({ stage: "all", exact: f.stage, page: 1 })}
                      className="inline-flex min-h-11 items-center gap-2 rounded-full bg-canvas px-4 font-semibold hover:bg-lime-soft"
                    >
                      {t(`employer.applicants.stage.${f.stage}`)}
                      <span className="text-ink-3 tabular-nums">{f.count}</span>
                    </button>
                  </li>
                ),
            )}
          </ul>
        </details>
      )}
    </div>
  );
}

function Column({
  companyId,
  postingId,
  column,
  count,
  readOnly,
  onShowList,
}: {
  companyId: string;
  postingId: string;
  column: BoardColumn;
  count: number;
  readOnly: boolean;
  onShowList: (state: ListState) => void;
}) {
  const { t } = useI18n();
  const state = columnState(column);
  const query = useQuery({ ...submissionsQueryOptions(companyId, postingId, state), enabled: count > 0 });
  const titleId = useId();
  const items = count > 0 ? (query.data?.items ?? []) : [];
  const more = count > 0 && query.data ? query.data.total - query.data.items.length : 0;
  return (
    <section aria-labelledby={titleId} className="flex min-w-0 flex-col rounded-card bg-surface p-2">
      <h3 id={titleId} className="flex items-center justify-between gap-2 px-2 py-2 text-[0.9375rem] font-semibold">
        <span className="truncate">{t(`employer.applicants.stage.${column}`)}</span>
        <span className="text-ink-3 tabular-nums">{count}</span>
      </h3>
      {count === 0 ? (
        <p className="px-2 py-3 text-sm text-ink-4">{t("employer.answering.board.empty")}</p>
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : !query.data ? (
        <Skeleton className="h-24" />
      ) : (
        <ul className="space-y-2">
          {items.map((row) => (
            <Card key={row.id} companyId={companyId} row={row} readOnly={readOnly} />
          ))}
        </ul>
      )}
      {more > 0 && (
        <button
          type="button"
          onClick={() => onShowList(state)}
          className="mt-2 min-h-11 rounded-panel px-2 text-left text-sm font-semibold text-ink-2 underline underline-offset-4 hover:text-ink"
        >
          {t("employer.answering.board.more", { count: more })}
        </button>
      )}
    </section>
  );
}

function Card({ companyId, row, readOnly }: { companyId: string; row: SubmissionRow; readOnly: boolean }) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const change = useChangeStage(companyId);
  const [rejecting, setRejecting] = useState(false);
  const moveId = useId();
  const chip = reviewChip(row.review);
  const withdrawn = !row.fullName;
  const targets = readOnly || withdrawn ? [] : stageActions(row.stage);
  const move = (stage: StageTarget) => {
    if (stage === "rejected") {
      change.reset();
      setRejecting(true);
      return;
    }
    change.mutate(
      { submissionId: row.id, stage },
      { onSuccess: () => announce(t("employer.applicants.detail.saved", { stage: t(`employer.applicants.stage.${stage}`) })) },
    );
  };
  return (
    <li className="rounded-panel bg-canvas p-3">
      <Link
        to="/employer/applicants/$submissionId"
        params={{ submissionId: row.id }}
        className="block font-semibold wrap-anywhere underline-offset-4 hover:underline"
      >
        {row.fullName ?? t("employer.applicants.withdrawnName")}
      </Link>
      {chip && (
        <div className="mt-2">
          <ReviewChip chip={chip} />
        </div>
      )}
      <p className="mt-2 text-sm text-ink-3">{t("employer.applicants.applied", { day: formatDay(row.deliveredAt, locale) })}</p>
      {targets.length > 0 && (
        <div className="mt-2">
          <label htmlFor={moveId} className="sr-only">
            {t("employer.answering.board.moveTo")} {row.fullName}
          </label>
          <select
            id={moveId}
            value=""
            disabled={change.isPending}
            onChange={(event) => {
              const next = event.target.value as StageTarget;
              if (next) move(next);
            }}
            className="min-h-11 w-full cursor-pointer rounded-full bg-surface px-3 text-sm font-semibold text-ink"
          >
            <option value="">{t("employer.answering.board.moveTo")}</option>
            {targets.map((stage) => (
              <option key={stage} value={stage}>
                {t(`employer.applicants.stage.${stage}`)}
              </option>
            ))}
          </select>
        </div>
      )}
      {change.error && !rejecting && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {errorMessage(i18n, change.error)}
        </p>
      )}
      <RejectDialog
        open={rejecting}
        onOpenChange={setRejecting}
        name={row.fullName}
        busy={change.isPending}
        error={change.error}
        onConfirm={(reason) =>
          change.mutate(
            { submissionId: row.id, stage: "rejected", rejectionReason: reason },
            {
              onSuccess: () => {
                setRejecting(false);
                announce(t("employer.applicants.detail.saved", { stage: t("employer.applicants.stage.rejected") }));
              },
            },
          )
        }
      />
    </li>
  );
}
