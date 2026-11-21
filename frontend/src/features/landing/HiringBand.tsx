import { Link } from "@tanstack/react-router";
import { buttonClass } from "@/components/buttonStyles";
import { pageGutter } from "@/features/layout/TopBar";
import { useEmployerEnabled } from "@/features/employer/queries";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/cn";
import { ArrowLink, Reveal } from "./shared";

const miniChecks = [
  { key: "years", symbol: "✓", className: "bg-lime text-ink" },
  { key: "oneC", symbol: "✓", className: "bg-lime text-ink" },
  { key: "deadlines", symbol: "?", className: "bg-apricot-soft text-apricot-ink" },
] as const;

/**
 * "Hiring?" (LAUNCH_PLAN.md L4): a calm showcase before Questions pointing employers to `/employers`,
 * showing what the applicant checklist looks like without turning the candidate page into an employer pitch.
 * Hidden while the employer side is off for this visitor.
 */
export function HiringBand() {
  const { t } = useI18n();
  const employerEnabled = useEmployerEnabled();
  if (!employerEnabled) return null;
  return (
    <section aria-labelledby="hiring-title" className={cn("mx-auto max-w-[90rem] pt-24 lg:pt-36", pageGutter)}>
      <Reveal className="grid gap-8 rounded-horizon bg-lime-soft p-7 sm:p-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] lg:items-center lg:gap-12 lg:p-14">
        <div className="max-w-2xl">
          <p className="text-sm font-semibold text-lime-ink">{t("employer.landing.eyebrow")}</p>
          <h2 id="hiring-title" className="mt-3 font-display text-[1.75rem] leading-tight font-medium tracking-[-0.03em] lg:text-[2.5rem]">
            {t("employer.doors.band.title")}
          </h2>
          <p className="mt-4 text-lg leading-relaxed text-ink-2">{t("employer.doors.band.body")}</p>
          <div className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-3">
            <Link to="/employers" className={cn(buttonClass({ variant: "primary", size: "lg" }), "whitespace-normal")}>
              {t("employer.doors.band.link")}
            </Link>
            <ArrowLink to="/employers/signup" className="text-[0.9375rem] text-ink">
              {t("employer.landing.cta")}
            </ArrowLink>
          </div>
          <p className="mt-4 text-sm text-ink-3">{t("employer.doors.page.freeTitle")}</p>
        </div>
        <div aria-hidden="true" className="rounded-panel bg-surface p-5 text-ink shadow-soft">
          <p className="text-xs text-ink-3">{t("employer.review.example.label")}</p>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-base font-semibold tracking-[-0.01em]">{t("employer.review.example.headline")}</span>
            <span className="inline-flex w-fit rounded-full bg-lime-soft px-2.5 py-0.5 text-xs font-semibold text-lime-ink">
              {t("employer.review.chip.of", { count: 5, met: 4 })}
            </span>
          </div>
          <ul className="mt-4 divide-y divide-ink/8">
            {miniChecks.map((item) => (
              <li key={item.key} className="flex items-center gap-2.5 py-2 text-sm">
                <span
                  className={cn(
                    "inline-flex size-5 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
                    item.className,
                  )}
                >
                  {item.symbol}
                </span>
                <span className="font-medium text-ink">{t(`employer.doors.page.sample.${item.key}`)}</span>
              </li>
            ))}
          </ul>
        </div>
      </Reveal>
    </section>
  );
}
