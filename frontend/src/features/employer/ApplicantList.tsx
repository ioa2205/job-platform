import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useId, useState } from "react";
import { Icon } from "@/components/Icon";
import { EmptyState, QueryState, Skeleton } from "@/components/States";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { cn } from "@/lib/cn";
import { formatDay } from "@/lib/dates";
import { addedLine, readState, rowName } from "./added";
import { BulkBar } from "./BulkAnswer";
import { CompactAnswers } from "./ScreeningQuestions";
import { answeredNo, questionLabel, type ShownQuestion } from "@/features/screening/questions";
import {
  BAND_FILTERS,
  isFinal,
  COMPANY_SORTS,
  POSTING_SORTS,
  reviewChip,
  reviewStatus,
  STAGE_FILTERS,
  stageTone,
  submissionsQueryOptions,
  type BandFilter,
  type Chip,
  type ListState,
  type Sort,
  type SubmissionList,
  type SubmissionRow,
} from "./submissions";

const dotTone = { apricot: "bg-apricot", forest: "bg-ink", muted: "bg-ink-4" } as const;
const chipTone = {
  lime: "bg-lime text-ink",
  soft: "bg-lime-soft text-lime-ink",
  plain: "bg-canvas text-ink-2",
  apricot: "bg-apricot-soft text-apricot-ink",
} as const;

/** "Shows 4 of 5 must-haves · 1 partly": lime when all are shown, apricot when the employer should read it themselves. */
export function ReviewChip({ chip, stale = false }: { chip: Chip; stale?: boolean }) {
  const { t } = useI18n();
  const text =
    chip.key === "check"
      ? t("employer.review.chip.check")
      : chip.key === "all" || chip.key === "none"
        ? t(`employer.review.chip.${chip.key}`, { count: chip.count })
        : t(`employer.review.chip.${chip.key}`, { count: chip.count, met: chip.met });
  return (
    <span className="inline-flex max-w-full flex-wrap items-center gap-x-1.5 gap-y-1">
      <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-sm font-semibold", chipTone[chip.tone])}>
        {chip.key === "check" ? (
          <Icon name="flag" size={14} aria-hidden="true" />
        ) : (
          chip.key === "all" && <Icon name="check" size={14} aria-hidden="true" />
        )}
        {text}
        {chip.key !== "check" && chip.partly > 0 && (
          <span className="font-normal">{t("employer.review.chip.partly", { count: chip.partly })}</span>
        )}
      </span>
      {stale && <span className="text-sm text-ink-3">{t("employer.review.chip.stale")}</span>}
    </span>
  );
}

/**
 * One applicant: name and headline, what the CV shows of the must-haves with a two-line summary (H3), the stage and
 * when they applied. Without a checklist answer, what the CV mentions of the listed skills. One action: open.
 */
export function ApplicantRow({
  row,
  showTitle,
  select,
}: {
  row: SubmissionRow;
  showTitle: boolean;
  /** H4: a checkbox for answering many at once; absent when the row can't be changed. */
  select?: { checked: boolean; onChange: (checked: boolean) => void };
}) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const withdrawn = !row.fullName && row.source === "platform";
  const chip = reviewChip(row.review);
  const status = reviewStatus(row.review);
  // H6: people the employer added say who added them and how; while their CV is read the row says so instead.
  const from = addedLine(row, i18n);
  const reading = readState(row);
  const name = rowName(row, i18n);
  return (
    <li className={cn(select && "flex items-stretch gap-2")}>
      {select && (
        <label className="flex w-11 shrink-0 cursor-pointer items-center justify-center rounded-card bg-surface has-checked:bg-lime-soft">
          <input
            type="checkbox"
            checked={select.checked}
            onChange={(event) => select.onChange(event.target.checked)}
            aria-label={t("employer.answering.select.row", { name })}
            className="size-5 cursor-pointer accent-ink"
          />
        </label>
      )}
      <Link
        to="/employer/applicants/$submissionId"
        params={{ submissionId: row.id }}
        className="flex min-w-0 flex-1 flex-col gap-3 rounded-card bg-surface p-5 transition-colors hover:bg-lime-soft/40 sm:flex-row sm:items-center sm:gap-6 sm:p-6"
      >
        <div className="min-w-0 flex-1">
          <p className={cn("text-lg font-semibold wrap-break-word", !row.fullName && "text-ink-3")}>{name}</p>
          <p className="mt-1 text-[0.9375rem] wrap-break-word text-ink-2">
            {[showTitle ? row.title : null, row.headline].filter(Boolean).join(" · ")}
          </p>
          {reading ? (
            <p className={cn("mt-3 text-sm", reading === "failed" ? "text-apricot-ink" : "text-ink-3")}>
              {t(`employer.added.row.${reading}`)}
            </p>
          ) : (
            !withdrawn &&
            row.fullName && (
              <div className="mt-3 space-y-2">
                {chip ? (
                  <ReviewChip chip={chip} stale={row.review?.stale} />
                ) : (
                  status !== "pending" && (
                    <p className="flex items-center gap-2 text-sm text-ink-2">
                      <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-lime" />
                      {row.skillsListed
                        ? t("employer.applicants.mentions", { mentioned: row.skillsMentioned, listed: row.skillsListed })
                        : t("employer.applicants.noSkills")}
                    </p>
                  )
                )}
                {status && <p className="text-sm text-ink-3">{t(`employer.review.status.${status}`)}</p>}
                {row.review?.summary && (
                  <p className="line-clamp-2 text-[0.9375rem] leading-relaxed wrap-break-word text-ink-2">{row.review.summary}</p>
                )}
              </div>
            )
          )}
          {!withdrawn && row.screening.length > 0 && (
            <div className="mt-3">
              <CompactAnswers answers={row.screening} />
            </div>
          )}
          {from && <p className="mt-2 text-sm text-ink-3">{from}</p>}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 sm:flex-col sm:items-end">
          <span className="inline-flex items-center gap-2 text-[0.9375rem] font-semibold">
            <span aria-hidden="true" className={cn("size-2 rounded-full", dotTone[stageTone(row.stage)])} />
            {t(`employer.applicants.stage.${row.stage}`)}
          </span>
          {row.hasInvite && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-apricot-soft px-2.5 py-1 text-sm text-apricot-ink">
              <Icon name="interviews" size={14} aria-hidden="true" />
              {t("employer.invites.listTag")}
            </span>
          )}
          <span className="text-sm text-ink-3">
            {t(row.source === "added" ? "employer.added.page.addedOn" : "employer.applicants.applied", {
              day: formatDay(row.deliveredAt, locale),
            })}
          </span>
        </div>
        <Icon name="chevronRight" size={18} className="hidden shrink-0 text-ink-3 sm:block" aria-hidden="true" />
      </Link>
    </li>
  );
}

/** Before anyone applies: what a row will look like, clearly marked as an example (HIRING_PLAN.md H3 step 8). */
export function ExampleRow() {
  const { t } = useI18n();
  return (
    <div className="mt-4" data-testid="example-applicant">
      <p className="text-sm text-ink-3">{t("employer.review.example.intro")}</p>
      <div className="relative mt-3 rounded-card border border-dashed border-ink/15 bg-surface p-5 sm:p-6" aria-hidden="true">
        <span className="absolute top-4 right-4 rounded-full bg-canvas px-2.5 py-1 text-xs font-semibold tracking-wide text-ink-3 uppercase">
          {t("employer.review.example.label")}
        </span>
        <p className="pr-24 text-lg font-semibold">{t("employer.review.example.name")}</p>
        <p className="mt-1 text-[0.9375rem] text-ink-2">{t("employer.review.example.headline")}</p>
        <div className="mt-3 space-y-2">
          <ReviewChip chip={{ key: "of", count: 5, met: 4, partly: 0, tone: "soft" }} />
          <p className="line-clamp-2 text-[0.9375rem] leading-relaxed text-ink-2">{t("employer.review.example.summary")}</p>
        </div>
      </div>
      <p className="sr-only">
        {t("employer.review.example.label")}: {t("employer.review.chip.of", { count: 5, met: 4 })}. {t("employer.review.example.summary")}
      </p>
    </div>
  );
}

const selectClass = "min-h-11 max-w-full cursor-pointer rounded-full bg-surface px-4 text-[0.9375rem] font-semibold text-ink";

/**
 * Applicants for one posting or for the whole company: stage pills like the Jobs tabs, the order and band filter,
 * rows, and pages of 25. The state lives in the URL, so Back and shared links keep the filter.
 */
export function ApplicantList({
  companyId,
  postingId,
  state,
  onChange,
  writable = false,
  questions = [],
  showAssigned = false,
}: {
  companyId: string;
  postingId: string | null;
  state: ListState;
  onChange: (next: ListState) => void;
  /** H4: members who may change applicants can select rows and answer many at once. */
  writable?: boolean;
  /** H9: the posting's screening questions, for the answer filter. */
  questions?: readonly (ShownQuestion & { id: string; mustBeYes?: boolean })[];
  /** H12: offer "Assigned to me" (a team of two or more). */
  showAssigned?: boolean;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const query = useQuery(submissionsQueryOptions(companyId, postingId, state));
  // The selection belongs to one page of one filter: changing either starts it again.
  const stateKey = JSON.stringify(state);
  const [selection, setSelection] = useState<{ key: string; rows: ReadonlyMap<string, SubmissionRow> }>(() => ({
    key: stateKey,
    rows: new Map(),
  }));
  const [outcome, setOutcome] = useState<string | null>(null);
  const selected: ReadonlyMap<string, SubmissionRow> = selection.key === stateKey ? selection.rows : new Map();
  // Added people can be answered while their CV is read; withdrawn ones can't.
  const selectable = (row: SubmissionRow) => writable && (!!row.fullName || row.source === "added") && !isFinal(row.stage);
  const toggle = (rows: readonly SubmissionRow[], on: boolean) => {
    const next = new Map(selected);
    for (const row of rows) {
      if (on) next.set(row.id, row);
      else next.delete(row.id);
    }
    setSelection({ key: stateKey, rows: next });
  };
  const clear = () => setSelection({ key: stateKey, rows: new Map() });
  const pageRows = (query.data?.items ?? []).filter(selectable);
  const allOnPage = pageRows.length > 0 && pageRows.every((r) => selected.has(r.id));
  const selectAllId = useId();
  const counts = query.data?.counts;
  const sortId = useId();
  const bandId = useId();
  const answerId = useId();
  const yesNo = questions.filter((q) => q.type === "yes_no");
  // Everyone who answered no where only a yes fits: offered for a posting that has such a question, and company-wide.
  const anyNo = !postingId || yesNo.some((q) => q.mustBeYes);
  const showAnswers =
    yesNo.length > 0 || (!postingId && (!!state.answer || (query.data?.items ?? []).some((r) => r.screening.some(answeredNo))));
  const saidNo = pageRows.filter((r) => r.screening.some(answeredNo));
  const sorts = postingId ? POSTING_SORTS : COMPANY_SORTS;
  // The order the server used: fit by default for a posting with must-haves.
  const sort: Sort = (query.data?.sort as Sort | undefined) ?? state.sort ?? (postingId ? "fit" : "newest");
  const shownSort = sorts.includes(sort) ? sort : "newest";
  const mine = state.assigned ? { assigned: state.assigned } : {};
  const keep = { sort: state.sort, band: state.band, ...(state.answer ? { answer: state.answer } : {}), ...mine };
  return (
    <div>
      <nav aria-label={t("employer.applicants.filterLabel")} className="flex max-w-full [scrollbar-width:none] gap-2 overflow-x-auto pb-2">
        {STAGE_FILTERS.map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={!state.exact && value === state.stage}
            onClick={() => onChange({ stage: value, ...keep, page: 1 })}
            className={cn(
              "inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-5 py-3 text-[0.9375rem] font-semibold",
              !state.exact && value === state.stage ? "bg-ink text-white" : "text-ink-2 hover:bg-surface",
            )}
          >
            {t(`employer.applicants.filters.${value}`)}
            {counts && (
              <span className={!state.exact && value === state.stage ? "text-lime tabular-nums" : "text-ink-3 tabular-nums"}>
                {i18n.formatNumber(counts[value] ?? 0)}
              </span>
            )}
          </button>
        ))}
      </nav>
      {showAssigned && (
        <button
          type="button"
          aria-pressed={!!state.assigned}
          onClick={() => {
            const { assigned, ...rest } = state;
            onChange(assigned ? { ...rest, page: 1 } : { ...rest, assigned: "me", page: 1 });
          }}
          className={cn(
            "mt-2 inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full px-4 text-[0.9375rem] font-semibold",
            state.assigned ? "bg-lime-soft text-lime-ink" : "bg-surface text-ink-2 hover:text-ink",
          )}
        >
          <Icon name={state.assigned ? "check" : "profile"} size={16} aria-hidden="true" />
          {t("teamwork.assignedToMe")}
        </button>
      )}
      {(counts?.all ?? 0) > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-3">
          <div className="flex min-w-0 items-center gap-2 text-sm text-ink-2">
            <label htmlFor={sortId}>{t("employer.review.sort.label")}</label>
            <select
              id={sortId}
              value={shownSort}
              onChange={(event) => onChange({ ...state, sort: event.target.value as Sort, page: 1 })}
              className={selectClass}
            >
              {sorts.map((value) => (
                <option key={value} value={value}>
                  {t(`employer.review.sort.${value}`)}
                </option>
              ))}
            </select>
          </div>
          <div className="flex min-w-0 items-center gap-2 text-sm text-ink-2">
            <label htmlFor={bandId}>{t("employer.review.band.label")}</label>
            <select
              id={bandId}
              value={state.band ?? ""}
              onChange={(event) => {
                const band = event.target.value as BandFilter | "";
                onChange({
                  stage: state.stage,
                  sort: state.sort,
                  page: 1,
                  ...(state.exact ? { exact: state.exact } : {}),
                  ...(band ? { band } : {}),
                  ...(state.answer ? { answer: state.answer } : {}),
                  ...mine,
                });
              }}
              className={selectClass}
            >
              <option value="">{t("employer.review.band.any")}</option>
              {BAND_FILTERS.map((value) => (
                <option key={value} value={value}>
                  {t(`employer.review.band.${value}`)}
                </option>
              ))}
            </select>
          </div>
          {showAnswers && (
            <div className="flex max-w-full min-w-0 items-center gap-2 text-sm text-ink-2">
              <label htmlFor={answerId} className="shrink-0">
                {t("screening.inbox.filter")}
              </label>
              {/* A long question makes a long option: the select stays within the row and its text is cut. */}
              <select
                id={answerId}
                value={state.answer ?? ""}
                onChange={(event) =>
                  onChange({
                    stage: state.stage,
                    sort: state.sort,
                    page: 1,
                    ...(state.exact ? { exact: state.exact } : {}),
                    ...(state.band ? { band: state.band } : {}),
                    ...(event.target.value ? { answer: event.target.value } : {}),
                    ...mine,
                  })
                }
                className={cn(selectClass, "w-full min-w-0 truncate sm:w-auto")}
              >
                <option value="">{t("screening.inbox.any")}</option>
                {anyNo && <option value="no">{t("screening.inbox.anyNo")}</option>}
                {yesNo.flatMap((q) =>
                  (["yes", "no"] as const).map((value) => (
                    <option key={`${q.id}:${value}`} value={`${q.id}:${value}`}>
                      {t("screening.inbox.answered", { question: questionLabel(q, i18n), answer: t(`screening.${value}`) })}
                    </option>
                  )),
                )}
              </select>
            </div>
          )}
          {postingId && shownSort === "fit" && <p className="w-full text-sm text-ink-3">{t("employer.review.sort.fitNote")}</p>}
        </div>
      )}
      {outcome && (
        <p role="status" className="mt-4 flex items-start gap-2 text-[0.9375rem] font-semibold">
          <span aria-hidden="true" className="mt-2 size-2 shrink-0 rounded-full bg-lime" />
          {outcome}
        </p>
      )}
      <div className="mt-5">
        <QueryState
          query={query}
          loading={<Skeleton className="h-64" />}
          isEmpty={(data: SubmissionList) => data.items.length === 0}
          empty={
            (counts?.all ?? 0) === 0 ? (
              <>
                <EmptyState title={t("employer.applicants.empty")} body={t("employer.applicants.emptyBody")} />
                {postingId && <ExampleRow />}
              </>
            ) : (
              <EmptyState title={t("employer.applicants.emptyFilter")} />
            )
          }
        >
          {(data) => {
            const pages = Math.max(1, Math.ceil(data.total / data.pageSize));
            return (
              <>
                {pageRows.length > 0 && (
                  <div className="mb-3 flex min-h-11 flex-wrap items-center gap-3 px-3">
                    <input
                      id={selectAllId}
                      type="checkbox"
                      checked={allOnPage}
                      onChange={(event) => toggle(pageRows, event.target.checked)}
                      className="size-5 cursor-pointer accent-ink"
                    />
                    <label htmlFor={selectAllId} className="cursor-pointer text-[0.9375rem] font-semibold text-ink-2">
                      {t("employer.answering.select.page")}
                    </label>
                    {saidNo.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          toggle(saidNo, true);
                          announce(t("screening.inbox.selectedNo", { count: saidNo.length }));
                        }}
                        className="inline-flex min-h-11 cursor-pointer items-center rounded-full bg-apricot-soft px-4 text-[0.9375rem] font-semibold text-apricot-ink sm:ml-auto"
                      >
                        {t("screening.inbox.selectNo")}
                      </button>
                    )}
                  </div>
                )}
                <ul className="space-y-3">
                  {data.items.map((row) => (
                    <ApplicantRow
                      key={row.id}
                      row={row}
                      showTitle={!postingId}
                      select={selectable(row) ? { checked: selected.has(row.id), onChange: (on) => toggle([row], on) } : undefined}
                    />
                  ))}
                </ul>
                {selected.size > 0 && <BulkBar companyId={companyId} rows={[...selected.values()]} onClear={clear} onDone={setOutcome} />}
                {pages > 1 && (
                  <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
                    <button
                      type="button"
                      disabled={data.page <= 1}
                      onClick={() => onChange({ ...state, page: data.page - 1 })}
                      className="min-h-11 cursor-pointer rounded-full bg-surface px-5 font-semibold disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {t("employer.applicants.previous")}
                    </button>
                    <span className="text-sm text-ink-3">{t("employer.applicants.page", { page: data.page, pages })}</span>
                    <button
                      type="button"
                      disabled={data.page >= pages}
                      onClick={() => onChange({ ...state, page: data.page + 1 })}
                      className="min-h-11 cursor-pointer rounded-full bg-surface px-5 font-semibold disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {t("employer.applicants.next")}
                    </button>
                  </div>
                )}
              </>
            );
          }}
        </QueryState>
      </div>
    </div>
  );
}
