import { createFileRoute } from "@tanstack/react-router";
import { InterviewForm } from "@/features/interviews/InterviewForm";
import { useI18n } from "@/i18n";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

export const Route = createFileRoute("/_app/interviews_/new")({
  validateSearch: (search: Record<string, unknown>) => ({
    applicationId: typeof search.applicationId === "string" ? search.applicationId : undefined,
  }),
  component: Page,
});
function Page() {
  const { t } = useI18n();
  const { applicationId } = Route.useSearch();
  useDocumentTitle(t("interviews.add"));
  return (
    <div className="pt-4">
      <h1 className="mb-7 font-display text-display-md font-medium lg:text-display-lg">{t("interviews.add")}</h1>
      <InterviewForm applicationId={applicationId} />
    </div>
  );
}
