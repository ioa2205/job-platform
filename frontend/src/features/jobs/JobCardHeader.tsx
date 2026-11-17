import type { ReactNode } from "react";
import type { VacancySummary } from "@/api/types";
import { CompanyTile } from "@/components/CompanyTile";
import { Icon } from "@/components/Icon";
import { useI18n } from "@/i18n";
import { formatSalary } from "./format";

export type JobHeadline = Pick<
  VacancySummary,
  "title" | "company" | "salaryMin" | "salaryMax" | "salaryCurrency" | "salaryPeriod" | "employer"
>;

/** "Posted by the employer", plus the verified mark only when a person checked the company (EMPLOYER_ADMIN_PLAN.md M3). */
export function EmployerLine({ employer }: { employer: NonNullable<VacancySummary["employer"]> }) {
  const { t } = useI18n();
  return (
    <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-2">
      <span>{t("jobs.source.employer")}</span>
      {employer.verified && (
        <span className="inline-flex items-center gap-1 rounded-full bg-lime-soft px-2 py-0.5 text-xs font-medium text-lime-ink">
          <Icon name="check" size={14} />
          {t("jobs.verifiedEmployer")}
        </span>
      )}
    </p>
  );
}

/**
 * The top of a job card: company tile, title, a meta line and the pay. Shared by the candidate's job card, the
 * employer's "What candidates will see" preview and the admin's review queue, so all three look the same.
 */
export function JobCardHeader({
  vacancy,
  heading,
  meta,
  noPay,
}: {
  vacancy: JobHeadline;
  heading: ReactNode;
  meta: ReactNode;
  /** Shown instead of an amount; "Not stated" unless the caller knows more (for example "negotiable"). */
  noPay?: string;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const salary = formatSalary(vacancy, i18n);
  return (
    <div className="flex flex-wrap items-start gap-3 sm:gap-4">
      <CompanyTile company={vacancy.company} title={vacancy.title} />
      <div className="min-w-0 flex-1 basis-48">
        <h3 className="text-lg leading-snug font-semibold wrap-break-word">{heading}</h3>
        {meta && <p className="mt-1 text-[0.9375rem] text-ink-3">{meta}</p>}
        {vacancy.employer && <EmployerLine employer={vacancy.employer} />}
      </div>
      <div className="w-full pl-14 sm:w-auto sm:pl-0 sm:text-right">
        <p className={salary ? "font-semibold tabular-nums" : "text-ink-3"}>{salary?.amount ?? noPay ?? t("money.notStated")}</p>
        {salary?.period && <p className="text-sm text-ink-3">{salary.period}</p>}
      </div>
    </div>
  );
}
