import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { buttonClass } from "@/components/buttonStyles";
import { QueryState, Skeleton } from "@/components/States";
import { companyQueryOptions } from "@/features/employer/queries";
import { SetupSteps } from "@/features/employer/SetupSteps";
import { RequestForm } from "@/features/employer/VerificationPanel";
import { useWorkspace } from "@/features/employer/workspace";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/cn";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

/**
 * Step 2 of a new company's setup (LAUNCH_PLAN.md L4): ask for the verified mark right after creating the company,
 * while the details are at hand, or skip it and post a vacancy. The company page keeps the same form for later.
 */
export const Route = createFileRoute("/employer/welcome")({ component: Welcome });

function Welcome() {
  const { t } = useI18n();
  const { selected } = useWorkspace();
  useDocumentTitle(t("employer.doors.setup.verifyTitle"));
  const company = useQuery({ ...companyQueryOptions(selected?.id ?? ""), enabled: !!selected });
  if (!selected) return null;

  return (
    <div className="mx-auto max-w-xl pt-4 lg:pt-10">
      <SetupSteps step={2} />
      <h1 className="mt-5 font-display text-[1.75rem] leading-tight font-medium break-words hyphens-auto sm:text-display-md lg:text-display-lg">
        {t("employer.doors.setup.verifyTitle")}
      </h1>
      <p className="mt-4 text-lg leading-relaxed text-ink-2">{t("employer.doors.setup.verifyLead")}</p>
      <QueryState query={company} loading={<Skeleton className="mt-8 h-96" />}>
        {(data) => {
          const canAsk =
            data.role === "owner" && !data.suspended && (data.verification === "unverified" || data.verification === "rejected");
          return (
            <>
              <div className="mt-8">
                {canAsk ? (
                  <RequestForm company={data} />
                ) : (
                  <p
                    className={cn(
                      "rounded-card p-5 font-semibold sm:p-8",
                      data.verification === "verified" ? "bg-lime-soft text-lime-ink" : "bg-apricot-soft text-apricot-ink",
                    )}
                  >
                    {t(`employer.company.verificationState.${data.verification}`)}
                  </p>
                )}
              </div>
              <Link
                to="/employer/vacancies/new"
                search={{ setup: true }}
                className={cn(
                  buttonClass({ variant: canAsk ? "secondary" : "primary", size: "lg" }),
                  "mt-6 w-full whitespace-normal sm:w-auto",
                )}
              >
                {t(canAsk ? "employer.doors.setup.skip" : "employer.doors.setup.next")}
              </Link>
            </>
          );
        }}
      </QueryState>
    </div>
  );
}
