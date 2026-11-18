import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { buttonClass } from "@/components/buttonStyles";
import { Icon } from "@/components/Icon";
import { EmptyState, QueryState, Skeleton } from "@/components/States";
import { canClaim } from "@/features/employer/claims";
import { ClaimNote } from "@/features/employer/ClaimNote";
import { shownStatus, statusLine, statusTone } from "@/features/employer/posting-status";
import { postingsQueryOptions, type Posting } from "@/features/employer/postings";
import { useWorkspace } from "@/features/employer/workspace";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/cn";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

/**
 * Vacancies: every posting of the selected company, newest first, with where it stands for candidates. A verified
 * company also sees the vacancies it can claim from the ones we collected (EMPLOYER_ADMIN_PLAN.md M8).
 */
export const Route = createFileRoute("/employer/vacancies/")({ component: VacanciesPage });

function Row({ posting }: { posting: Posting }) {
  const i18n = useI18n();
  const { t } = i18n;
  return (
    <li>
      <Link
        to="/employer/vacancies/$postingId/edit"
        params={{ postingId: posting.id }}
        className="flex min-w-0 flex-col gap-3 rounded-card bg-surface p-5 transition-colors hover:bg-lime-soft/40 sm:flex-row sm:items-center sm:gap-6 sm:p-6"
      >
        <div className="min-w-0 flex-1">
          <p className="text-lg font-semibold wrap-break-word">{posting.content.title || t("employer.vacancies.untitled")}</p>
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
      <QueryState query={postings} loading={<Skeleton className="mt-10 h-64" />}>
        {(items) =>
          items.length ? (
            <ul className="mt-10 space-y-3">
              {items.map((p) => (
                <Row key={p.id} posting={p} />
              ))}
            </ul>
          ) : (
            <div className="mt-10">
              <EmptyState title={t("employer.vacancies.empty")} body={t("employer.vacancies.emptyBody")} />
            </div>
          )
        }
      </QueryState>
    </div>
  );
}
