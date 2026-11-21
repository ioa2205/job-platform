import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { AddApplicants } from "@/features/employer/AddApplicants";
import { ApplicantList } from "@/features/employer/ApplicantList";
import { listSearch, type ListState } from "@/features/employer/submissions";
import { isTeam, useMembers } from "@/features/employer/teamwork";
import { useWorkspace } from "@/features/employer/workspace";
import { useI18n } from "@/i18n";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

/** Applicants: everyone who applied to any of the company's vacancies (EMPLOYER_ADMIN_PLAN.md M5). */
export const Route = createFileRoute("/employer/applicants/")({
  validateSearch: (search: Record<string, unknown>): Partial<ListState> => listSearch(search),
  component: ApplicantsPage,
});

function ApplicantsPage() {
  const { t } = useI18n();
  const { selected } = useWorkspace();
  const search = listSearch(Route.useSearch());
  const navigate = useNavigate({ from: "/employer/applicants/" });
  const members = useMembers(selected?.id ?? "");
  useDocumentTitle(t("employer.applicants.title"));
  if (!selected) return null;
  const interviewer = selected.role === "interviewer";
  return (
    <div className="pt-2 lg:pt-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="font-display text-display-md font-medium lg:text-display-lg">{t("employer.applicants.title")}</h1>
        {/* H6: CVs that reached the employer elsewhere, added to one of their live or paused vacancies. */}
        {!selected.suspended && !interviewer && <AddApplicants key={selected.id} companyId={selected.id} />}
      </div>
      <p className="mt-4 max-w-2xl text-lg text-ink-2">{t(interviewer ? "teamwork.interviewerLead" : "employer.applicants.lead")}</p>
      <div className="mt-8">
        <ApplicantList
          key={selected.id}
          companyId={selected.id}
          postingId={null}
          state={search}
          writable={!selected.suspended && !interviewer}
          showAssigned={!interviewer && isTeam(members.data)}
          onChange={(next) => void navigate({ search: next, replace: true })}
        />
      </div>
    </div>
  );
}
