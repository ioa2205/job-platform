import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Button } from "@/components/Button";
import { useAcceptInvite } from "@/features/employer/queries";
import { chooseCompany } from "@/features/employer/selection";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { config } from "@/lib/config";
import { errorMessage } from "@/lib/errorMessage";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

/** Joining a company from an invite link. Joining is an explicit tap, never automatic on opening the link. */
export const Route = createFileRoute("/employer/join")({
  validateSearch: (search: Record<string, unknown>): { code?: string } =>
    typeof search.code === "string" && /^[\w-]{16,100}$/.test(search.code) ? { code: search.code } : {},
  component: Join,
});

function Join() {
  const i18n = useI18n();
  const { t } = i18n;
  const { code } = Route.useSearch();
  const navigate = useNavigate();
  const accept = useAcceptInvite();
  useDocumentTitle(t("employer.join.title"));

  function join() {
    if (!code) return;
    accept.mutate(code, {
      onSuccess: (company) => {
        chooseCompany(company.id);
        announce(t("employer.join.joined", { company: company.name }));
        void navigate({ to: "/employer", replace: true });
      },
    });
  }

  return (
    <div className="mx-auto max-w-xl pt-4 lg:pt-10">
      <h1 className="font-display text-[1.75rem] leading-tight font-medium sm:text-display-md lg:text-display-lg">
        {t("employer.join.title")}
      </h1>
      {code ? (
        <div className="mt-8 rounded-card bg-surface p-5 sm:p-8">
          <p className="text-lg leading-relaxed text-ink-2">{t("employer.join.lead", { app: config.appName })}</p>
          {accept.isError && (
            <p role="alert" className="mt-4 text-[0.9375rem] text-danger">
              {errorMessage(i18n, accept.error)}
            </p>
          )}
          <Button size="lg" className="mt-6 w-full whitespace-normal sm:w-auto" busy={accept.isPending} onClick={join}>
            {t("employer.join.submit")}
          </Button>
        </div>
      ) : (
        <p role="alert" className="mt-8 rounded-panel bg-apricot-soft p-5 text-apricot-ink">
          {t("employer.join.missing")}
        </p>
      )}
    </div>
  );
}
