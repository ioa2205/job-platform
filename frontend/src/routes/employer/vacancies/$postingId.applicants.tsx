import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { buttonClass } from "@/components/buttonStyles";
import { Icon } from "@/components/Icon";
import { ApplicantList } from "@/features/employer/ApplicantList";
import { postingQueryOptions } from "@/features/employer/postings";
import { csvPath, listSearch, type ListState } from "@/features/employer/submissions";
import { useWorkspace } from "@/features/employer/workspace";
import { DownloadLink } from "@/features/telegram/DownloadLink";
import { useI18n } from "@/i18n";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

/** A vacancy's applicants: its header and numbers, stage pills and rows (EMPLOYER_ADMIN_PLAN.md section 6). */
export const Route = createFileRoute("/employer/vacancies/$postingId/applicants")({
  validateSearch: (search: Record<string, unknown>): Partial<ListState> => listSearch(search),
  component: VacancyApplicantsPage,
});

function VacancyApplicantsPage() {
  const { t } = useI18n();
  const { postingId } = Route.useParams();
  const search = listSearch(Route.useSearch());
  const navigate = useNavigate({ from: "/employer/vacancies/$postingId/applicants" });
  const { selected } = useWorkspace();
  const posting = useQuery({ ...postingQueryOptions(selected?.id ?? "", postingId), enabled: !!selected });
  const title = posting.data?.content.title || t("employer.vacancies.untitled");
  useDocumentTitle(`${t("employer.applicants.title")} · ${title}`);
  if (!selected) return null;
  return (
    <div className="pt-2 lg:pt-6">
      <Link
        to="/employer/vacancies/$postingId/edit"
        params={{ postingId }}
        className="inline-flex min-h-11 items-center gap-2 text-[0.9375rem] font-semibold text-ink-2 hover:text-ink"
      >
        <Icon name="arrowLeft" />
        {title}
      </Link>
      <div className="mt-2 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-display text-display-sm font-medium wrap-break-word sm:text-display-md">{t("employer.applicants.title")}</h1>
          <p className="mt-3 max-w-2xl text-lg text-ink-2">{t("employer.applicants.postingLead")}</p>
        </div>
        <DownloadLink href={csvPath(selected.id, postingId)} className={buttonClass({ variant: "secondary" })}>
          <Icon name="download" size={18} aria-hidden="true" />
          {t("employer.applicants.csv")}
        </DownloadLink>
      </div>
      <div className="mt-8">
        <ApplicantList
          companyId={selected.id}
          postingId={postingId}
          state={search}
          onChange={(next) => void navigate({ search: next, replace: true })}
        />
      </div>
    </div>
  );
}
