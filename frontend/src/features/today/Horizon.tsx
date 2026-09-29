import { Link } from "@tanstack/react-router";
import type { TodayView } from "@/api/types";
import { Icon } from "@/components/Icon";
import { useI18n } from "@/i18n";
import { dayLabel, formatTime } from "@/lib/dates";
import { useCountUp, useInView } from "@/lib/motion";

export function Horizon({ today, now }: { today: TodayView; now: number }) {
  const { t, tCode, locale, formatNumber } = useI18n();
  const [ref, inView] = useInView<HTMLElement>();
  const applied = useCountUp(today.last7Days.applied, { start: inView });
  const responses = useCountUp(today.last7Days.responses, { start: inView });
  const interviews = useCountUp(today.last7Days.interviews, { start: inView });
  const next = today.nextInterview;
  return (
    <section
      ref={ref}
      className="on-night mt-12 grid gap-10 rounded-horizon bg-night px-8 py-10 text-on-night lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:gap-14 lg:px-14 lg:py-14"
    >
      {next ? (
        <div className="flex flex-wrap items-start gap-x-8 gap-y-5">
          <div>
            <p className="mb-2 font-medium text-apricot">{dayLabel(next.startsAt, now, locale, t)}</p>
            <p className="font-display text-[4.5rem] leading-none text-apricot tabular-nums lg:text-[5.5rem]">
              {formatTime(next.startsAt, locale)}
            </p>
          </div>
          <div className="min-w-0 flex-1 basis-60">
            <h2 className="text-xl font-semibold">{next.company ? t("today.horizon.with", { company: next.company }) : next.title}</h2>
            <p className="mt-3 text-on-night-2">
              {[
                next.title,
                tCode("interviews.format", next.format) ?? t("interviews.format.fallback"),
                t("today.horizon.minutes", { minutes: next.durationMinutes }),
              ].join(" · ")}
            </p>
            {next.questions > 0 && (
              <>
                <div aria-hidden="true" className="mt-6 flex flex-wrap gap-1.5">
                  {Array.from({ length: next.questions }, (_, index) => (
                    <span key={index} className={`size-2 rounded-full ${index < next.practiced ? "bg-lime" : "bg-white/20"}`} />
                  ))}
                </div>
                <p className="mt-3 text-sm text-on-night-2">
                  {t("today.horizon.practiced", { practiced: next.practiced, questions: next.questions })}
                </p>
              </>
            )}
            <Link to="/interviews" className="mt-3 inline-flex min-h-11 items-center gap-2 font-semibold text-lime">
              {t(next.questions ? "today.horizon.continue" : "today.horizon.prepare")}
              <Icon name="arrowRight" />
            </Link>
          </div>
        </div>
      ) : (
        <div className="self-center">
          <h2 className="text-lg font-semibold text-on-night-2">{t("today.horizon.none")}</h2>
          <p className="mt-3 max-w-md text-[0.9375rem] leading-relaxed text-on-night-2">{t("today.horizon.noneBody")}</p>
        </div>
      )}
      <div>
        <h2 className="text-[0.9375rem] text-on-night-2">{t("today.horizon.week")}</h2>
        <div className="mt-5 flex items-center justify-between gap-2 sm:justify-start sm:gap-6">
          <div>
            <p className="font-display text-[3rem] leading-tight tabular-nums">{formatNumber(applied)}</p>
            <p className="mt-1 text-sm text-on-night-2">{t("today.horizon.sent")}</p>
          </div>
          <Icon name="arrowRight" className="shrink-0 text-on-night-3" />
          <div>
            <p className="font-display text-[3rem] leading-tight tabular-nums">{formatNumber(responses)}</p>
            <p className="mt-1 text-sm text-on-night-2">{t("today.horizon.replied")}</p>
          </div>
          <Icon name="arrowRight" className="shrink-0 text-on-night-3" />
          <div>
            <p className="font-display text-[3rem] leading-tight text-apricot tabular-nums">{formatNumber(interviews)}</p>
            <p className="mt-1 text-sm text-on-night-2">{t("today.horizon.interviews", { count: today.last7Days.interviews })}</p>
          </div>
        </div>
        <p className="mt-6 text-sm text-on-night-2">{t("today.horizon.matches", { matched: today.last7Days.matched })}</p>
      </div>
    </section>
  );
}
