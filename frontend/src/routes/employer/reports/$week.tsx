import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ApiError } from "@/api/errors";
import { Icon } from "@/components/Icon";
import { EmptyState, QueryState, Skeleton } from "@/components/States";
import {
  change,
  REPORT_ROWS,
  reportQueryOptions,
  reportRange,
  reportsQueryOptions,
  reportWeekParam,
  suggestionLine,
  type Report,
  type ReportNumbers,
} from "@/features/employer/day";
import { useWorkspace } from "@/features/employer/workspace";
import { useI18n } from "@/i18n";
import { formatDate } from "@/lib/dates";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

/**
 * The weekly report (HIRING_PLAN.md H8) at /employer/reports/$week (`latest` by default): per vacancy, this week
 * against the week before in two rows of four numbers, how the company answers over 90 days, and up to three
 * suggestions. Numbers only: a report never names anyone. Its numbers match the vacancy pages.
 */
export const Route = createFileRoute("/employer/reports/$week")({ component: ReportPage });

const arrows = { up: "↑", down: "↓", same: "" } as const;

function Value({ value, kind }: { value: number | null; kind: keyof ReportNumbers }) {
  const { t, formatNumber } = useI18n();
  if (value !== null) return <>{formatNumber(value)}</>;
  // Below 10 the reach is hidden (principle 7); a median needs 5 answers.
  return (
    <span className="text-base text-ink-3">
      {kind === "suggestedTo" ? t("employer.day.report.under10") : t("employer.day.report.noMedian")}
    </span>
  );
}

function Numbers({ current, previous }: { current: ReportNumbers; previous: ReportNumbers }) {
  const { t, formatNumber } = useI18n();
  return (
    <div className="space-y-5">
      {REPORT_ROWS.map((row, index) => (
        <dl key={index} className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-4">
          {row.map((key) => {
            const moved = change(current[key], previous[key]);
            return (
              <div key={key} className="min-w-0">
                <dt className="text-sm text-ink-3">{t(`employer.day.report.numbers.${key}`)}</dt>
                <dd className="font-display text-[1.75rem] leading-tight tabular-nums">
                  <Value value={current[key]} kind={key} />
                </dd>
                <dd className="text-[0.8125rem] text-ink-3">
                  {moved && arrows[moved] && <span aria-hidden="true">{arrows[moved]} </span>}
                  {t("employer.day.week.before", {
                    value: previous[key] === null ? "—" : formatNumber(previous[key]),
                  })}
                </dd>
              </div>
            );
          })}
        </dl>
      ))}
    </div>
  );
}

function ReportBody({ report }: { report: Report }) {
  const i18n = useI18n();
  const { t, formatNumber } = i18n;
  const rate = report.company.answerRate;
  return (
    <>
      <p className="mt-2 text-lg text-ink-2">{reportRange(i18n, report.week)}</p>
      <p className="mt-4 max-w-2xl leading-relaxed text-ink-2">{t("employer.day.report.lead")}</p>

      <section aria-labelledby="suggestions-title" className="mt-10 rounded-card bg-surface p-6 sm:p-7">
        <h2 id="suggestions-title" className="text-[0.9375rem] font-semibold text-ink-3">
          {t("employer.day.report.suggestions.title")}
        </h2>
        {report.suggestions.length ? (
          <ul className="mt-3 space-y-3">
            {report.suggestions.map((s, index) => (
              <li key={`${s.code}-${s.postingId ?? index}`} className="flex gap-3 text-[0.9375rem] leading-relaxed">
                <span aria-hidden="true" className="mt-2 size-2 shrink-0 rounded-full bg-apricot" />
                <span className="min-w-0 wrap-break-word">{suggestionLine(i18n, s)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 flex gap-3 text-[0.9375rem]">
            <span aria-hidden="true" className="mt-2 size-2 shrink-0 rounded-full bg-lime" />
            {t("employer.day.report.suggestions.none")}
          </p>
        )}
      </section>

      <section aria-labelledby="company-title" className="mt-6 rounded-card bg-surface p-6 sm:p-7">
        <h2 id="company-title" className="text-[0.9375rem] font-semibold text-ink-3">
          {t("employer.day.report.company.title")}
        </h2>
        <dl className="mt-3 grid gap-5 sm:grid-cols-2">
          <div>
            <dt className="text-sm text-ink-3">{t("employer.day.report.company.answerRate")}</dt>
            <dd className="font-display text-[1.75rem] leading-tight tabular-nums">
              {rate === null ? (
                <span className="text-base text-ink-3">{t("employer.day.report.company.answerRateNone")}</span>
              ) : (
                `${formatNumber(Math.round(rate * 100))}%`
              )}
            </dd>
          </div>
          <div>
            <dt className="text-sm text-ink-3">{t("employer.day.report.company.replyDays")}</dt>
            <dd className="font-display text-[1.75rem] leading-tight tabular-nums">
              {report.company.replyDays === null ? (
                <span className="text-base text-ink-3">{t("employer.day.report.company.replyDaysNone")}</span>
              ) : (
                t("employer.day.report.company.replyDaysValue", { count: report.company.replyDays })
              )}
            </dd>
          </div>
        </dl>
      </section>

      <section aria-labelledby="totals-title" className="on-night mt-6 rounded-horizon bg-night px-6 py-8 text-on-night sm:px-8 lg:px-12">
        <h2 id="totals-title" className="text-[0.9375rem] text-on-night-2">
          {t("employer.day.report.totals")}
        </h2>
        <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-4">
          {(["applied", "answered", "interviews", "hires"] as const).map((key) => (
            <div key={key} className="min-w-0">
              <dt className="text-sm text-on-night-2">{t(`employer.day.report.numbers.${key}`)}</dt>
              <dd className="font-display text-[2.25rem] leading-tight tabular-nums">{formatNumber(report.totals.current[key])}</dd>
              <dd className="text-[0.8125rem] text-on-night-3">
                {t("employer.day.week.before", { value: formatNumber(report.totals.previous[key]) })}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <div className="mt-10 space-y-6">
        {report.vacancies.map((v) => (
          <section
            key={v.postingId}
            aria-label={v.title ?? t("employer.day.report.removed")}
            className="rounded-card bg-surface p-6 sm:p-7"
          >
            <h2 className="text-lg font-semibold wrap-anywhere">
              {v.title ? (
                <Link to="/employer/vacancies/$postingId" params={{ postingId: v.postingId }} className="hover:underline">
                  {v.title}
                </Link>
              ) : (
                <span className="text-ink-3">{t("employer.day.report.removed")}</span>
              )}
            </h2>
            <div className="mt-4">
              <Numbers current={v.current} previous={v.previous} />
            </div>
          </section>
        ))}
      </div>
    </>
  );
}

function OtherWeeks({ companyId, current }: { companyId: string; current: string | null }) {
  const { t, locale } = useI18n();
  const list = useQuery(reportsQueryOptions(companyId));
  const others = (list.data ?? []).filter((r) => r.week !== current);
  if (!others.length) return null;
  return (
    <nav aria-labelledby="older-title" className="mt-12">
      <h2 id="older-title" className="text-[0.9375rem] font-semibold text-ink-3">
        {t("employer.day.report.older")}
      </h2>
      <ul className="mt-3 flex flex-wrap gap-2">
        {others.map((r) => (
          <li key={r.week}>
            <Link
              to="/employer/reports/$week"
              params={{ week: r.week }}
              className="inline-flex min-h-11 items-center rounded-full bg-surface px-4 font-semibold text-ink-2 hover:bg-lime-soft hover:text-ink"
            >
              {formatDate(`${r.week}T12:00:00`, locale, { day: "numeric", month: "short", year: "numeric" })}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function ReportPage() {
  const { t } = useI18n();
  const { selected } = useWorkspace();
  const week = reportWeekParam(Route.useParams().week);
  useDocumentTitle(t("employer.day.report.title"));
  const report = useQuery({ ...reportQueryOptions(selected?.id ?? "", week), enabled: !!selected });
  if (!selected) return null;
  const missing = report.error instanceof ApiError && report.error.code === "no_report";
  return (
    <div className="mx-auto max-w-5xl pt-2 lg:pt-6">
      <Link to="/employer" className="inline-flex min-h-11 items-center gap-2 font-semibold text-ink-2 hover:text-ink">
        <Icon name="arrowLeft" aria-hidden="true" />
        {t("employer.day.report.back")}
      </Link>
      <h1 className="mt-2 font-display text-display-md font-medium">{t("employer.day.report.title")}</h1>
      {missing ? (
        <div className="mt-8">
          <EmptyState title={t("employer.day.report.none")} />
        </div>
      ) : (
        <QueryState query={report} loading={<Skeleton className="mt-8 h-96" />}>
          {(data) => <ReportBody report={data} />}
        </QueryState>
      )}
      <OtherWeeks companyId={selected.id} current={report.data?.week ?? null} />
    </div>
  );
}
