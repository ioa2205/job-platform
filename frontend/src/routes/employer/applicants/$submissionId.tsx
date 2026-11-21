import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { QueryState, Skeleton } from "@/components/States";
import { ApplicantView } from "@/features/employer/ApplicantView";
import { submissionQueryOptions } from "@/features/employer/submissions";
import { useWorkspace } from "@/features/employer/workspace";
import { useI18n } from "@/i18n";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

/** One applicant (EMPLOYER_ADMIN_PLAN.md M5). Opening it the first time tells the candidate it was viewed. */
export const Route = createFileRoute("/employer/applicants/$submissionId")({ component: ApplicantPage });

function ApplicantPage() {
  const { t } = useI18n();
  const { submissionId } = Route.useParams();
  const { selected, me } = useWorkspace();
  const submission = useQuery({ ...submissionQueryOptions(selected?.id ?? "", submissionId), enabled: !!selected });
  useDocumentTitle(submission.data?.fullName ?? t("employer.applicants.title"));
  if (!selected || !me) return null;
  return (
    <div className="pt-2 lg:pt-6">
      <QueryState query={submission} loading={<Skeleton className="h-[40rem]" />}>
        {(data) => (
          <ApplicantView companyId={selected.id} submission={data} suspended={selected.suspended} role={selected.role} me={me.id} />
        )}
      </QueryState>
    </div>
  );
}
