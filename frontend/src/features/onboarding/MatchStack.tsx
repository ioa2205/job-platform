import { Icon } from "@/components/Icon";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/cn";
import type { StackItem } from "./stack";

/**
 * The candidate's first real shortlist as the D09 card stack: the best one on top, the next two
 * peeking out behind it. It is a preview; the list itself is on Today.
 */
export function MatchStack({ items, total }: { items: StackItem[]; total: number }) {
  const { t } = useI18n();
  const [front, ...rest] = items;
  if (!front) return null;
  const behind = [
    { className: "bg-night-card text-lime [transform:translateY(-4rem)_scale(.88)_rotate(2deg)]", delay: 0 },
    { className: "bg-lime text-ink [transform:translateY(-2rem)_scale(.94)_rotate(-1.4deg)]", delay: 140 },
  ];
  const back = rest.slice(0, 2).reverse();

  return (
    <div className="relative mx-auto aspect-[4/3] min-h-[16rem] w-full max-w-[28rem] min-w-0">
      {back.map((item, index) => {
        const style = behind[behind.length - back.length + index]!;
        return (
          <div key={item.id} className="absolute inset-0 animate-rise" style={{ animationDelay: `${style.delay}ms` }}>
            <div
              aria-hidden="true"
              className={cn("absolute inset-0 origin-top truncate rounded-[1.625rem] px-6 py-2.5 text-xs font-medium", style.className)}
            >
              {[item.company, item.title].filter(Boolean).join(" · ")}
            </div>
          </div>
        );
      })}
      <article className="absolute inset-0 flex animate-rise flex-col rounded-[1.625rem] bg-surface p-6 text-ink shadow-card [animation-delay:280ms] sm:p-8">
        <div className="flex items-start justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3">
            <span
              aria-hidden="true"
              className="flex size-11 shrink-0 items-center justify-center rounded-tile bg-canvas font-display font-semibold"
            >
              {(front.company ?? front.title).slice(0, 1).toUpperCase()}
            </span>
            <p className="truncate font-semibold">{front.company ?? t("onboarding.done.noCompany")}</p>
          </div>
          <p className="shrink-0 text-sm font-medium text-ink-3 tabular-nums">{t("onboarding.done.of", { n: 1, total })}</p>
        </div>
        <h2 className="mt-6 line-clamp-2 font-display text-[1.5rem] leading-tight font-medium tracking-[-0.02em] sm:text-[1.75rem]">
          {front.title}
        </h2>
        {front.place && <p className="mt-2 text-ink-2">{front.place}</p>}
        {front.ready && (
          <p className="mt-auto flex items-center gap-2.5 pt-4 text-[0.9375rem] text-ink-2">
            <span aria-hidden="true" className="flex size-6 items-center justify-center rounded-full bg-lime">
              <Icon name="check" size={12} strokeWidth={2.4} />
            </span>
            {t("onboarding.done.readyToReview")}
          </p>
        )}
      </article>
    </div>
  );
}
