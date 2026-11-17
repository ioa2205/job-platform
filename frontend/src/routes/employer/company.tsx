import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { QueryState, Skeleton } from "@/components/States";
import { CompanyForm } from "@/features/employer/CompanyForm";
import { companyQueryOptions } from "@/features/employer/queries";
import { Team } from "@/features/employer/Team";
import type { Company } from "@/features/employer/types";
import { useWorkspace } from "@/features/employer/workspace";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/cn";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

/** Company (like Account settings, D09-S01): profile, verification, team. */
export const Route = createFileRoute("/employer/company")({ component: CompanyPage });

const verificationTone: Record<Company["verification"], string> = {
  verified: "bg-lime-soft text-lime-ink",
  pending: "bg-apricot-soft text-apricot-ink",
  unverified: "bg-surface text-ink-2",
  rejected: "bg-surface text-ink-2",
};

function Verification({ company }: { company: Company }) {
  const { t } = useI18n();
  return (
    <section id="verification" aria-labelledby="verification-title" className="scroll-mt-24 space-y-4">
      <h2 id="verification-title" className="text-xl font-semibold">
        {t("employer.company.verification")}
      </h2>
      <p className={cn("rounded-card p-5 text-[0.9375rem] leading-relaxed sm:p-8", verificationTone[company.verification])}>
        {t(`employer.company.verificationState.${company.verification}`)}
      </p>
    </section>
  );
}

function CompanyPage() {
  const { t } = useI18n();
  const { me, selected } = useWorkspace();
  useDocumentTitle(t("employer.company.title"));
  const company = useQuery({ ...companyQueryOptions(selected?.id ?? ""), enabled: !!selected });
  if (!selected || !me) return null;
  return (
    <div className="pt-2 lg:pt-6">
      <h1 className="font-display text-display-md font-medium lg:text-display-lg">{t("employer.company.title")}</h1>
      <p className="mt-4 max-w-2xl text-lg text-ink-2">{t("employer.company.lead")}</p>
      <QueryState query={company} loading={<Skeleton className="mt-10 h-96" />}>
        {(data) => (
          <div className="mt-10 grid gap-x-8 gap-y-12 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <section aria-labelledby="profile-title" className="min-w-0 space-y-4">
              <h2 id="profile-title" className="text-xl font-semibold">
                {t("employer.company.profile")}
              </h2>
              {/* Keyed by company so switching companies starts from that company's saved profile. */}
              <CompanyForm key={data.id} company={data} editable={data.role === "owner" && !data.suspended} />
            </section>
            <div className="min-w-0 space-y-12">
              <Verification company={data} />
              <Team company={data} me={me.id} />
            </div>
          </div>
        )}
      </QueryState>
    </div>
  );
}
