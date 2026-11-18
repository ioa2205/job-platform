import { useI18n } from "@/i18n";
import { cn } from "@/lib/cn";

export type SetupStepNumber = 1 | 2 | 3;

const NAMES = { 1: "company", 2: "verify", 3: "vacancy" } as const;

/**
 * A new company's first three steps (LAUNCH_PLAN.md L4): company, verification, first vacancy. Same bars as the job
 * seeker's onboarding, so both sides of the product start the same way.
 */
export function SetupSteps({ step, className }: { step: SetupStepNumber; className?: string }) {
  const { t } = useI18n();
  const label = `${t("employer.doors.setup.step", { n: step })} · ${t(`employer.doors.setup.${NAMES[step]}`)}`;
  return (
    <div className={cn("flex flex-wrap items-center gap-x-4 gap-y-2", className)}>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={1}
        aria-valuemax={3}
        aria-valuenow={step}
        aria-valuetext={label}
        className="flex gap-1.5"
      >
        {([1, 2, 3] as const).map((n) => (
          <span
            key={n}
            className={cn(
              "h-1.5 rounded-full",
              n < step ? "w-7 bg-lime-deep sm:w-9" : n === step ? "w-9 bg-ink sm:w-11" : "w-7 bg-ink/10 sm:w-9",
            )}
          />
        ))}
      </div>
      <span aria-hidden="true" className="text-sm font-semibold text-ink-3">
        {label}
      </span>
    </div>
  );
}
