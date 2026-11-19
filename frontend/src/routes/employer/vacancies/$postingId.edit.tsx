import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { buttonClass } from "@/components/buttonStyles";
import { Icon } from "@/components/Icon";
import { QueryState, Skeleton } from "@/components/States";
import { PostingEditor } from "@/features/employer/PostingEditor";
import { postingQueryOptions } from "@/features/employer/postings";
import { useWorkspace } from "@/features/employer/workspace";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/cn";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

/** Step 2, and the page of any existing posting: the form, what candidates will see, and the assistant's checks. */
export const Route = createFileRoute("/employer/vacancies/$postingId/edit")({
  // `written`: arrived from "Tell me in a few words"; "fallback" when the assistant could not write it.
  validateSearch: (search: Record<string, unknown>): { written?: "ok" | "fallback" } =>
    search.written === "ok" || search.written === "fallback" ? { written: search.written } : {},
  component: EditPostingPage,
});

function EditPostingPage() {
  const { t } = useI18n();
  const { postingId } = Route.useParams();
  const { written } = Route.useSearch();
  const { selected } = useWorkspace();
  const posting = useQuery({ ...postingQueryOptions(selected?.id ?? "", postingId), enabled: !!selected });
  useDocumentTitle(posting.data?.content.title || t("employer.vacancies.untitled"));
  if (!selected) return null;
  return (
    <div className="pt-2 lg:pt-6">
      <Link to="/employer/vacancies" className="inline-flex items-center gap-2 text-[0.9375rem] font-semibold text-ink-2 hover:text-ink">
        <Icon name="arrowLeft" />
        {t("employer.vacancies.title")}
      </Link>
      <QueryState query={posting} loading={<Skeleton className="mt-8 h-[40rem]" />}>
        {(data) => (
          <>
            {data.status === "draft" && <p className="mt-6 text-sm text-ink-3">{t("employer.vacancies.step", { step: 2 })}</p>}
            <div className="mt-2 mb-8 flex flex-wrap items-end justify-between gap-4">
              <h1 className="min-w-0 font-display text-display-sm font-medium wrap-break-word sm:text-display-md">
                {data.content.title || t("employer.vacancies.untitled")}
              </h1>
              {data.vacancyId && (
                <Link
                  to="/employer/vacancies/$postingId/applicants"
                  params={{ postingId: data.id }}
                  className={buttonClass({ variant: "secondary" })}
                >
                  <Icon name="applications" size={18} aria-hidden="true" />
                  {t("employer.applicants.vacancyLink")}
                </Link>
              )}
            </div>
            {written && data.status === "draft" && (
              <p
                className={cn(
                  "mb-6 rounded-panel px-4 py-3 text-[0.9375rem] leading-relaxed",
                  written === "ok" ? "bg-lime-soft text-lime-ink" : "bg-apricot-soft text-apricot-ink",
                )}
              >
                {t(written === "ok" ? "employer.writing.start.written" : "employer.writing.start.notDrafted")}
              </p>
            )}
            {/* Keyed by posting so moving between postings starts from that posting's saved content. */}
            <PostingEditor key={data.id} posting={data} company={selected} />
          </>
        )}
      </QueryState>
    </div>
  );
}
