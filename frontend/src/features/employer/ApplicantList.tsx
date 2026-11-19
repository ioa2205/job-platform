import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Icon } from "@/components/Icon";
import { EmptyState, QueryState, Skeleton } from "@/components/States";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/cn";
import { formatDay } from "@/lib/dates";
import { STAGE_FILTERS, stageTone, submissionsQueryOptions, type ListState, type SubmissionList, type SubmissionRow } from "./submissions";

const dotTone = { apricot: "bg-apricot", forest: "bg-ink", muted: "bg-ink-4" } as const;

/** One applicant: name and headline, what the CV mentions, the stage and when they applied. One action: open. */
export function ApplicantRow({ row, showTitle }: { row: SubmissionRow; showTitle: boolean }) {
  const { t, locale } = useI18n();
  const withdrawn = !row.fullName;
  return (
    <li>
      <Link
        to="/employer/applicants/$submissionId"
        params={{ submissionId: row.id }}
        className="flex min-w-0 flex-col gap-3 rounded-card bg-surface p-5 transition-colors hover:bg-lime-soft/40 sm:flex-row sm:items-center sm:gap-6 sm:p-6"
      >
        <div className="min-w-0 flex-1">
          <p className={cn("text-lg font-semibold wrap-break-word", withdrawn && "text-ink-3")}>
            {row.fullName ?? t("employer.applicants.withdrawnName")}
          </p>
          <p className="mt-1 text-[0.9375rem] wrap-break-word text-ink-2">
            {[showTitle ? row.title : null, row.headline].filter(Boolean).join(" · ")}
          </p>
          {!withdrawn && (
            <p className="mt-2 flex items-center gap-2 text-sm text-ink-2">
              <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-lime" />
              {row.skillsListed
                ? t("employer.applicants.mentions", { mentioned: row.skillsMentioned, listed: row.skillsListed })
                : t("employer.applicants.noSkills")}
            </p>
          )}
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
          <span className="text-sm text-ink-3">{t("employer.applicants.applied", { day: formatDay(row.deliveredAt, locale) })}</span>
        </div>
        <Icon name="chevronRight" size={18} className="hidden shrink-0 text-ink-3 sm:block" aria-hidden="true" />
      </Link>
    </li>
  );
}

/**
 * Applicants for one posting or for the whole company: stage pills like the Jobs tabs, rows, and pages of 25. The
 * state lives in the URL, so Back and shared links keep the filter.
 */
export function ApplicantList({
  companyId,
  postingId,
  state,
  onChange,
}: {
  companyId: string;
  postingId: string | null;
  state: ListState;
  onChange: (next: ListState) => void;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const query = useQuery(submissionsQueryOptions(companyId, postingId, state.stage, state.sort, state.page, state.exact));
  const counts = query.data?.counts;
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav
          aria-label={t("employer.applicants.filterLabel")}
          className="flex max-w-full [scrollbar-width:none] gap-2 overflow-x-auto pb-2"
        >
          {STAGE_FILTERS.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={!state.exact && value === state.stage}
              onClick={() => onChange({ stage: value, sort: state.sort, page: 1 })}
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
        {postingId && (
          <label className="flex items-center gap-2 text-sm text-ink-2">
            <span>{t("employer.applicants.sortLabel")}</span>
            <select
              value={state.sort}
              onChange={(event) => onChange({ ...state, sort: event.target.value as ListState["sort"], page: 1 })}
              className="min-h-11 cursor-pointer rounded-full bg-surface px-4 text-[0.9375rem] font-semibold text-ink"
            >
              <option value="newest">{t("employer.applicants.sort.newest")}</option>
              <option value="coverage">{t("employer.applicants.sort.coverage")}</option>
            </select>
          </label>
        )}
      </div>
      <div className="mt-5">
        <QueryState
          query={query}
          loading={<Skeleton className="h-64" />}
          isEmpty={(data: SubmissionList) => data.items.length === 0}
          empty={
            (counts?.all ?? 0) === 0 ? (
              <EmptyState title={t("employer.applicants.empty")} body={t("employer.applicants.emptyBody")} />
            ) : (
              <EmptyState title={t("employer.applicants.emptyFilter")} />
            )
          }
        >
          {(data) => {
            const pages = Math.max(1, Math.ceil(data.total / data.pageSize));
            return (
              <>
                <ul className="space-y-3">
                  {data.items.map((row) => (
                    <ApplicantRow key={row.id} row={row} showTitle={!postingId} />
                  ))}
                </ul>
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
