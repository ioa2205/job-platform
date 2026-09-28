import { Icon } from "@/components/Icon";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/cn";
import { LimeCheck } from "./shared";

/**
 * Three prepared applications, as the candidate meets them in the morning: one on top, two waiting
 * behind. They rise in one after another; on hover the ones behind fan out. Decorative.
 */
export function JobStack({ className, delay = 0 }: { className?: string; delay?: number }) {
  const { t } = useI18n();
  const rise = (step: number) => ({ animationDelay: `${delay + step}ms` });
  const behind = "absolute inset-0 origin-top rounded-[1.625rem] px-6 transition-transform duration-500 ease-settle";

  return (
    <div
      aria-hidden="true"
      className={cn("group/stack @container relative aspect-[4/3] min-h-[16.5rem] w-full max-w-[25rem] min-w-0", className)}
    >
      <div className="absolute inset-0 animate-rise" style={rise(0)}>
        <div
          className={cn(
            behind,
            "[transform:translateY(-4rem)_scale(.88)_rotate(2deg)] bg-night-card py-2.5 group-hover/stack:[transform:translateY(-5.125rem)_scale(.88)_rotate(3deg)]",
          )}
        >
          <span className="text-xs font-medium text-lime">Sayyor · {t("landing.hero.role")}</span>
        </div>
      </div>
      <div className="absolute inset-0 animate-rise" style={rise(140)}>
        <div
          className={cn(
            behind,
            "[transform:translateY(-2rem)_scale(.94)_rotate(-1.4deg)] bg-lime py-2 group-hover/stack:[transform:translateY(-2.625rem)_scale(.94)_rotate(-2.2deg)]",
          )}
        >
          <span className="text-xs font-medium text-ink">Oqim · {t("landing.hero.otherRole")}</span>
        </div>
      </div>
      <div
        className="absolute inset-0 flex animate-rise flex-col rounded-[1.625rem] bg-surface px-5 pt-5 pb-5 text-ink shadow-[0_30px_60px_-30px_rgb(0_0_0/0.5)] @xs:px-7 @xs:pt-6"
        style={rise(280)}
      >
        <div className="flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-xl bg-lime-soft text-lime-ink">
            <Icon name="jobs" size={18} />
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="text-[0.9375rem] font-semibold">Meridian</span>
            <span className="truncate text-[0.8125rem] text-ink-3">{t("landing.hero.source")}</span>
          </span>
          <span className="text-xs font-semibold text-ink-3">{t("landing.hero.position")}</span>
        </div>
        <span className="mt-4 text-[1.25rem] leading-tight font-semibold tracking-[-0.02em] @xs:text-[1.375rem] @sm:mt-5 @sm:text-[1.625rem]">
          {t("landing.hero.role")}
        </span>
        <span className="mt-1.5 text-sm text-ink-2 @sm:text-[0.9375rem]">
          <span className="font-semibold text-ink">{t("landing.hero.salary")}</span> {t("landing.hero.terms")}
        </span>
        <span className="mt-3 flex items-start gap-2.5 text-sm leading-snug @sm:mt-4">
          <LimeCheck className="mt-px" />
          {t("landing.hero.reason")}
        </span>
        <span className="mt-auto flex items-center gap-1 pt-3 @xs:gap-2">
          <span className="inline-flex h-10 items-center gap-2 rounded-full bg-ink px-4 text-[0.8125rem] font-semibold whitespace-nowrap text-white @xs:px-4.5 @xs:text-sm @sm:h-11 @sm:px-5">
            {t("landing.hero.review")}
            <Icon name="arrowRight" size={14} className="text-lime" />
          </span>
          <span className="truncate px-2 text-[0.8125rem] font-semibold text-ink-2 @xs:px-3 @xs:text-sm">{t("landing.hero.skip")}</span>
        </span>
      </div>
    </div>
  );
}
