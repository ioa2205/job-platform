import { createFileRoute, Link } from "@tanstack/react-router";
import { EmptyState } from "@/components/States";
import { buttonClass } from "@/components/buttonStyles";
import { useWorkspace } from "@/features/employer/workspace";
import { useI18n } from "@/i18n";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

/** Overview (like Today, D09-v2). Until applications exist (M5) it states the day and what to do next. */
export const Route = createFileRoute("/employer/")({ component: Overview });

function Overview() {
  const { t } = useI18n();
  const { selected } = useWorkspace();
  useDocumentTitle(t("employer.nav.overview"));
  if (!selected) return null;
  return (
    <div className="grid gap-10 pt-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,28rem)] lg:gap-14 lg:pt-6">
      <div className="min-w-0">
        <h1 className="font-display text-display-md font-medium wrap-anywhere lg:text-display-lg">
          {t("employer.overview.title", { company: selected.name })}
        </h1>
        <p className="mt-6 flex max-w-xl gap-3 text-lg leading-relaxed text-ink-2">
          <span aria-hidden="true" className="mt-2.5 size-2 shrink-0 rounded-full bg-lime" />
          {t("employer.overview.note")}
        </p>
        {!selected.suspended && (
          <div className="mt-8 flex flex-wrap gap-3">
            <Link to="/employer/vacancies/new" className={buttonClass({ size: "lg" }) + " whitespace-normal"}>
              {t("employer.vacancies.post")}
            </Link>
            <Link to="/employer/company" className={buttonClass({ variant: "secondary", size: "lg" }) + " whitespace-normal"}>
              {t("employer.overview.profile")}
            </Link>
            {selected.role === "owner" && (
              <Link to="/employer/company" hash="team" className={buttonClass({ variant: "secondary", size: "lg" }) + " whitespace-normal"}>
                {t("employer.overview.team")}
              </Link>
            )}
          </div>
        )}
      </div>
      <div className="min-w-0">
        <EmptyState title={t("employer.overview.empty")} body={t("employer.overview.emptyBody")} />
      </div>
    </div>
  );
}
