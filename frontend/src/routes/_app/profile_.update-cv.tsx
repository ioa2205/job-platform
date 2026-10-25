import { createFileRoute, Link } from "@tanstack/react-router";
import { QueryState, Skeleton } from "@/components/States";
import { CvUpdate } from "@/features/profile/CvUpdate";
import { useProfile } from "@/features/onboarding/queries";
import { useI18n } from "@/i18n";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

export const Route = createFileRoute("/_app/profile_/update-cv")({
  validateSearch: (search: Record<string, unknown>): { document?: string } => ({
    document:
      typeof search.document === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(search.document)
        ? search.document
        : undefined,
  }),
  component: Page,
});
function Page() {
  const { t } = useI18n();
  const profile = useProfile();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  useDocumentTitle(t("cvUpdate.action"));
  return (
    <div className="mx-auto max-w-4xl min-w-0 pt-4">
      <Link to="/profile" className="inline-flex min-h-11 items-center font-semibold text-ink-2">
        {t("cvUpdate.back")}
      </Link>
      <header className="mt-4 mb-7">
        <h1 className="font-display text-display-md font-medium lg:text-display-lg">{t("cvUpdate.title")}</h1>
        <p className="mt-4 max-w-2xl text-lg leading-relaxed text-ink-2">{t("cvUpdate.lead")}</p>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-ink-3">{t("cvUpdate.safety")}</p>
      </header>
      <QueryState query={profile} loading={<Skeleton className="h-80" />}>
        {(data) => (
          <CvUpdate profile={data} documentId={search.document} openDocument={(document) => void navigate({ search: { document } })} />
        )}
      </QueryState>
    </div>
  );
}
