import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Icon } from "@/components/Icon";
import { postingQueryOptions } from "@/features/employer/postings";
import { ReviewMode } from "@/features/employer/ReviewMode";
import { parseOnly } from "@/features/employer/submissions";
import { useWorkspace } from "@/features/employer/workspace";
import { useI18n } from "@/i18n";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

/**
 * Review mode for one vacancy (HIRING_PLAN.md H4): its new applicants one at a time. `only` limits the pass to the
 * people the bulk Not a fit dialog asked to review first (comma-separated ids).
 */
export const Route = createFileRoute("/employer/vacancies/$postingId/review")({
  validateSearch: (search: Record<string, unknown>): { only?: string } => {
    const only = parseOnly(search.only);
    return only ? { only: only.join(",") } : {};
  },
  component: ReviewPage,
});

function ReviewPage() {
  const { t } = useI18n();
  const { postingId } = Route.useParams();
  const { only } = Route.useSearch();
  const { selected } = useWorkspace();
  const posting = useQuery({ ...postingQueryOptions(selected?.id ?? "", postingId), enabled: !!selected });
  useDocumentTitle(t("employer.answering.review.title"));
  if (!selected) return null;
  return (
    <div className="mx-auto max-w-3xl pt-2 lg:pt-6">
      <Link
        to="/employer/vacancies/$postingId"
        params={{ postingId }}
        className="inline-flex min-h-11 items-center gap-2 text-[0.9375rem] font-semibold text-ink-2 hover:text-ink"
      >
        <Icon name="arrowLeft" />
        {posting.data?.content.title || t("employer.answering.review.back")}
      </Link>
      <h1 className="mt-2 font-display text-display-sm font-medium sm:text-display-md">{t("employer.answering.review.title")}</h1>
      <p className="mt-2 max-w-2xl leading-relaxed text-ink-2">{t("employer.answering.review.lead")}</p>
      <ReviewMode companyId={selected.id} postingId={postingId} only={parseOnly(only)} readOnly={selected.suspended} />
    </div>
  );
}
