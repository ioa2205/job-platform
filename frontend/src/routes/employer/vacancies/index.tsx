import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { buttonClass } from "@/components/buttonStyles";
import { Icon } from "@/components/Icon";
import { EmptyState, QueryState, Skeleton } from "@/components/States";
import { canClaim } from "@/features/employer/claims";
import { ClaimNote } from "@/features/employer/ClaimNote";
import { shownStatus, statusLine, statusTone } from "@/features/employer/posting-status";
import { postingsQueryOptions, type PostingRow } from "@/features/employer/postings";
import { countsLine, filterOf, orderVacancies, startFilter, VACANCY_FILTERS, type VacancyFilter } from "@/features/employer/vacancy-page";
import { useWorkspace } from "@/features/employer/workspace";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/cn";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

/**
 * Vacancies (HIRING_PLAN.md H1): every posting of the selected company under four pills, the ones with people waiting
 * for an answer first. A row opens the vacancy page. A verified company also sees the vacancies it can claim from the
 * ones we collected (EMPLOYER_ADMIN_PLAN.md M8).
 */
export const Route = createFileRoute("/employer/vacancies/")({
  validateSearch: (search: Record<string, unknown>): { show?: VacancyFilter } =>
    VACANCY_FILTERS.includes(search.show as VacancyFilter) ? { show: search.show as VacancyFilter } : {},
  component: VacanciesPage,
});

function Row({ posting }: { posting: PostingRow }) {
  const i18n = useI18n();
  const { t } = i18n;
  const line = countsLine(posting, posting.counts, i18n);
  return (
    <li>
      <Link
        to="/employer/vacancies/$postingId"
        params={{ postingId: posting.id }}
        className="flex min-w-0 flex-col gap-3 rounded-card bg-surface p-5 transition-colors hover:bg-lime-soft/40 sm:flex-row sm:items-center sm:gap-6 sm:p-6"
      >
        <div className="min-w-0 flex-1">
          <p className="text-lg font-semibold wrap-break-word">{posting.content.title || t("employer.vacancies.untitled")}</p>
          {line && (
            <p className="mt-1 flex items-center gap-2 text-[0.9375rem] font-semibold text-ink">
              {posting.counts.waiting > 0 && (
                <>
                  <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-apricot" />
                  <span className="sr-only">{t("employer.vacancy.waitingDot")}. </span>
                </>
              )}
              <span className="min-w-0 wrap-break-word">{line}</span>
            </p>
          )}
          <p className="mt-1 text-[0.9375rem] text-ink-2">{statusLine(posting, i18n)}</p>
          {posting.origin === "claimed" && <p className="mt-1 text-sm text-ink-3">{t("employer.claims.origin")}</p>}
        </div>
        <span className={cn("self-start rounded-full px-3 py-1 text-sm font-semibold sm:self-center", statusTone[shownStatus(posting)])}>
          {t(`employer.vacancies.status.${shownStatus(posting)}`)}
        </span>
        <Icon name="chevronRight" size={18} className="hidden shrink-0 text-ink-3 sm:block" aria-hidden="true" />
      </Link>
    </li>
  );
}

function List({ items }: { items: PostingRow[] }) {
  const i18n = useI18n();
  const { t } = i18n;
  const { show } = Route.useSearch();
  const navigate = useNavigate({ from: "/employer/vacancies/" });
  const current = startFilter(items, show);
  const count = (f: VacancyFilter) => items.filter((p) => filterOf(p) === f).length;
  const shown = orderVacancies(items.filter((p) => filterOf(p) === current));
  return (
    <div className="mt-10">
      <nav aria-label={t("employer.vacancy.filters.label")} className="flex max-w-full [scrollbar-width:none] gap-2 overflow-x-auto pb-2">
        {VACANCY_FILTERS.map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={f === current}
            onClick={() => void navigate({ search: { show: f }, replace: true })}
            className={cn(
              "inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-5 py-3 text-[0.9375rem] font-semibold",
              f === current ? "bg-ink text-white" : "text-ink-2 hover:bg-surface",
            )}
          >
            {t(`employer.vacancy.filters.${f}`)}
            <span className={f === current ? "text-lime tabular-nums" : "text-ink-3 tabular-nums"}>{i18n.formatNumber(count(f))}</span>
          </button>
        ))}
      </nav>
      {shown.length ? (
        <ul className="mt-5 space-y-3">
          {shown.map((p) => (
            <Row key={p.id} posting={p} />
          ))}
        </ul>
      ) : (
        <div className="mt-5">
          <EmptyState title={t(`employer.vacancy.emptyFilter.${current}`)} />
        </div>
      )}
    </div>
  );
}

function VacanciesPage() {
  const { t } = useI18n();
  const { selected } = useWorkspace();
  useDocumentTitle(t("employer.vacancies.title"));
  const postings = useQuery({ ...postingsQueryOptions(selected?.id ?? ""), enabled: !!selected });
  if (!selected) return null;
  const canPost = !selected.suspended;
  return (
    <div className="pt-2 lg:pt-6">
      <div className="flex flex-wrap items-end justify-between gap-6">
        <div className="min-w-0">
          <h1 className="font-display text-display-md font-medium lg:text-display-lg">{t("employer.vacancies.title")}</h1>
          <p className="mt-4 max-w-2xl text-lg text-ink-2">{t("employer.vacancies.lead")}</p>
        </div>
        {canPost && (
          <Link to="/employer/vacancies/new" className={buttonClass({ size: "lg" })}>
            <Icon name="plus" />
            {t("employer.vacancies.post")}
          </Link>
        )}
      </div>
      {canClaim(selected) && <ClaimNote companyId={selected.id} />}
      <QueryState
        query={postings}
        loading={<Skeleton className="mt-10 h-64" />}
        isEmpty={(items) => items.length === 0}
        empty={
          <div className="mt-10">
            <EmptyState title={t("employer.vacancies.empty")} body={t("employer.vacancies.emptyBody")} />
          </div>
        }
      >
        {(items) => <List items={items} />}
      </QueryState>
    </div>
  );
}
