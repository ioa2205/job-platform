import { pageGutter } from "@/features/layout/TopBar";
import { useEmployerEnabled } from "@/features/employer/queries";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/cn";
import { ArrowLink, Reveal } from "./shared";

/**
 * "Hiring?" (LAUNCH_PLAN.md L4): one quiet band before the questions that points employers to their own page, so
 * the job seeker's page stays about job seekers. Hidden while the employer side is off for this visitor.
 */
export function HiringBand() {
  const { t } = useI18n();
  const employerEnabled = useEmployerEnabled();
  if (!employerEnabled) return null;
  return (
    <section aria-labelledby="hiring-title" className={cn("mx-auto max-w-[90rem] pt-24 lg:pt-40", pageGutter)}>
      <Reveal className="flex flex-col gap-6 rounded-card bg-lime-soft p-7 sm:p-10 lg:flex-row lg:items-center lg:justify-between lg:gap-12 lg:p-14">
        <div className="max-w-2xl">
          <h2 id="hiring-title" className="font-display text-[1.75rem] leading-tight font-medium tracking-[-0.03em] lg:text-[2.25rem]">
            {t("employer.doors.band.title")}
          </h2>
          <p className="mt-3 text-lg leading-relaxed text-ink-2">{t("employer.doors.band.body")}</p>
        </div>
        <ArrowLink to="/employers" className="shrink-0 text-[1.0625rem]">
          {t("employer.doors.band.link")}
        </ArrowLink>
      </Reveal>
    </section>
  );
}
