import { useEffect, useRef, useState } from "react";
import { DotField } from "@/components/DotField";
import { Icon } from "@/components/Icon";
import { pageGutter } from "@/features/layout/TopBar";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/cn";
import { config } from "@/lib/config";
import { useCountUp, useInView } from "@/lib/motion";
import { VACANCIES_READ } from "./sample";
import { JobStack } from "./JobStack";
import { LimeCheck, Reveal, sectionTitle } from "./shared";

/**
 * "A day with ish": four moments from signing up to the first interview. On large screens the panel
 * stays put while you scroll: the clock rolls to the next time, night turns to morning, and each
 * moment's picture takes over. On phones it is a simple timeline whose pictures play as they arrive.
 */
const steps = [
  { key: "tell", time: "21:40", tone: "night" },
  { key: "read", time: "02:15", tone: "night" },
  { key: "approve", time: "07:30", tone: "day" },
  { key: "interview", time: "14:00", tone: "afternoon" },
] as const;

type Step = (typeof steps)[number];
type Tone = Step["tone"];

/** Scroll distance each moment gets, in viewport heights. */
const STEP_VH = 55;

const DIGITS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"];

/** A clock whose digits roll to the new time, like a split-flap board. Decorative. */
function RollingTime({ value, className }: { value: string; className?: string }) {
  return (
    <span aria-hidden="true" className={cn("inline-flex leading-none tabular-nums", className)}>
      {value.split("").map((char, index) =>
        /\d/.test(char) ? (
          <span key={index} className="relative inline-block h-[1.1em] overflow-hidden">
            <span
              className="flex flex-col transition-transform duration-700 ease-settle"
              style={{ transform: `translateY(-${Number(char) * 1.1}em)` }}
            >
              {DIGITS.map((digit) => (
                <span key={digit} className="flex h-[1.1em] items-center">
                  {digit}
                </span>
              ))}
            </span>
          </span>
        ) : (
          <span key={index} className="flex h-[1.1em] items-center">
            {char}
          </span>
        ),
      )}
    </span>
  );
}

// ── The four pictures ─────────────────────────────────────────────────────────

function CvPicture({ active }: { active: boolean }) {
  const { t } = useI18n();
  const facts = ["factRole", "factYears", "factSalary", "factLanguage"] as const;
  return (
    <div className="w-full max-w-[26rem] rounded-card bg-surface p-5 text-ink shadow-card sm:p-7">
      <div className="flex items-center gap-3">
        <span className="flex size-10 items-center justify-center rounded-xl bg-apricot-soft text-apricot-ink">
          <Icon name="form" size={18} />
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-[0.9375rem] font-semibold">{t("landing.day.cvFile")}</span>
          <span className="text-[0.8125rem] text-ink-3">{t("landing.day.cvReading")}</span>
        </span>
      </div>
      <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-canvas">
        <div className={cn("h-full rounded-full bg-lime transition-[width] duration-[1600ms] ease-settle", active ? "w-full" : "w-0")} />
      </div>
      <p className="mt-6 text-[0.8125rem] font-medium text-ink-3">{t("landing.day.learned")}</p>
      <ul className="mt-3 flex flex-wrap gap-2">
        {facts.map((fact, index) => (
          <li
            key={fact}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full bg-lime-soft py-1.5 pr-3 pl-1.5 text-[0.8125rem] font-medium",
              active && "animate-pop",
            )}
            style={{ animationDelay: `${900 + index * 140}ms` }}
          >
            <LimeCheck size="sm" />
            {t(`landing.day.${fact}`)}
          </li>
        ))}
        <li
          className={cn(
            "inline-flex items-center rounded-full bg-apricot-soft px-3 py-1.5 text-[0.8125rem] font-medium text-apricot-ink",
            active && "animate-pop",
          )}
          style={{ animationDelay: "1600ms" }}
        >
          {t("landing.day.factQuestion")}
        </li>
      </ul>
      <p className="mt-5 text-[0.8125rem] leading-relaxed text-ink-3">{t("landing.day.cvNote")}</p>
    </div>
  );
}

function ReadPicture({ active }: { active: boolean }) {
  const { t, formatNumber } = useI18n();
  const read = useCountUp(VACANCIES_READ, { start: active, duration: 1800 });
  const numbers = [
    { value: formatNumber(read), label: t("landing.day.funnelRead"), accent: "text-white" },
    { value: "6", label: t("landing.day.funnelFit"), accent: "text-white" },
    { value: "3", label: t("landing.day.funnelReady"), accent: "text-lime" },
  ];
  return (
    <div className="on-night w-full max-w-[28rem] rounded-card bg-night-card p-5 text-white sm:p-7">
      {active && <DotField className="aspect-[2/1] w-full" />}
      {!active && <div className="aspect-[2/1] w-full" />}
      <div className="mt-6 flex flex-wrap items-end gap-x-2.5 gap-y-3 sm:gap-x-4">
        {numbers.map((number, index) => (
          <div key={number.label} className="flex items-end gap-2.5 sm:gap-4">
            {index > 0 && <Icon name="arrowRight" className="mb-3 text-on-night-3" />}
            <span className="flex flex-col">
              <span className={cn("font-display text-[1.5rem] leading-none tracking-[-0.04em] tabular-nums sm:text-[2rem]", number.accent)}>
                {number.value}
              </span>
              <span className="mt-1.5 text-[0.8125rem] text-on-night-3">{number.label}</span>
            </span>
          </div>
        ))}
      </div>
      <p className="mt-5 flex items-center gap-2 text-[0.8125rem] text-on-night-2">
        <span className="size-2 rounded-full bg-apricot" />
        {t("landing.day.scams", { count: 55 })}
      </p>
    </div>
  );
}

function ApprovePicture({ active }: { active: boolean }) {
  const { t } = useI18n();
  return (
    <div className="flex w-full max-w-[25rem] flex-col items-center gap-5 pt-16">
      {active ? <JobStack /> : <div className="aspect-[4/3] w-full" />}
      <p
        className={cn(
          "inline-flex max-w-full items-center gap-2.5 rounded-[1.25rem] bg-ink py-2 pr-4 pl-2 text-[0.8125rem] font-medium text-white shadow-soft",
          active ? "animate-rise" : "opacity-0",
        )}
        style={{ animationDelay: "900ms" }}
      >
        <LimeCheck />
        {t("landing.day.delivered", { email: "hr@meridian.uz" })}
      </p>
    </div>
  );
}

function InterviewPicture({ active }: { active: boolean }) {
  const { t } = useI18n();
  return (
    <div className="flex w-full max-w-[26rem] flex-col gap-3">
      <div className="on-night rounded-card bg-night p-5 text-white sm:p-6">
        <div className="flex items-start justify-between gap-4">
          <span className="flex flex-col">
            <span className="text-[0.9375rem] font-semibold">{t("landing.day.interviewWith")}</span>
            <span className="text-[0.8125rem] text-on-night-3">{t("landing.day.interviewRole")}</span>
          </span>
          <span className="font-display text-2xl leading-none tracking-[-0.04em] text-apricot">14:00</span>
        </div>
        <div className="mt-5 flex gap-1.5">
          {Array.from({ length: 10 }, (_, index) => (
            <span
              key={index}
              className={cn("size-2 rounded-full", index < 6 ? "bg-lime" : "bg-white/20", active && index < 6 && "animate-pop")}
              style={{ animationDelay: `${300 + index * 120}ms` }}
            />
          ))}
        </div>
        <p className="mt-3 text-[0.8125rem] text-on-night-2">{t("landing.day.practised")}</p>
      </div>
      <div
        className={cn("rounded-card bg-surface p-5 text-ink shadow-soft sm:p-6", active && "animate-rise")}
        style={{ animationDelay: "500ms" }}
      >
        <p className="text-[0.8125rem] font-medium text-ink-3">{t("landing.day.questionOf")}</p>
        <p className="mt-2 text-lg leading-snug font-semibold tracking-[-0.01em]">{t("landing.day.question")}</p>
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <span className="inline-flex min-h-10 items-center gap-2 rounded-full bg-ink px-4.5 py-2 text-sm font-semibold text-white">
            <Icon name="message" size={14} className="text-lime" />
            {t("landing.day.practise")}
          </span>
          <span className="px-3 text-sm font-semibold text-ink-2">{t("landing.day.nextQuestion")}</span>
        </div>
      </div>
    </div>
  );
}

function Picture({ step, active }: { step: Step["key"]; active: boolean }) {
  if (step === "tell") return <CvPicture active={active} />;
  if (step === "read") return <ReadPicture active={active} />;
  if (step === "approve") return <ApprovePicture active={active} />;
  return <InterviewPicture active={active} />;
}

// ── Large screens: the panel that stays while you scroll ─────────────────────

/** Which moment sits under the middle of the screen. */
function useActiveStep(count: number) {
  const markers = useRef<(HTMLDivElement | null)[]>([]);
  const [active, setActive] = useState(0);

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) setActive(markers.current.indexOf(entry.target as HTMLDivElement));
        }
      },
      { rootMargin: "-50% 0px -50% 0px" },
    );
    for (const marker of markers.current.slice(0, count)) if (marker) observer.observe(marker);
    return () => observer.disconnect();
  }, [count]);

  return { markers, active };
}

const clockColour: Record<Tone, string> = { night: "text-white", day: "text-ink", afternoon: "text-apricot-deep" };

function StickyStory() {
  const { t } = useI18n();
  const { markers, active } = useActiveStep(steps.length);
  const current = steps[active] ?? steps[0];
  const night = current.tone === "night";

  return (
    <div className="relative hidden lg:block" style={{ height: `calc(100dvh + ${(steps.length - 1) * STEP_VH}dvh)` }}>
      {steps.map((step, index) => (
        <div
          key={step.key}
          ref={(element) => {
            markers.current[index] = element;
          }}
          aria-hidden="true"
          className="absolute inset-x-0"
          style={{ top: `${index * STEP_VH}dvh`, height: `${STEP_VH}dvh` }}
        />
      ))}
      <div className={cn("sticky top-0 mx-auto flex h-dvh max-w-[90rem] items-center py-6", pageGutter)}>
        <div
          className={cn(
            "grid h-full max-h-[48rem] w-full grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center gap-12 overflow-hidden rounded-horizon px-12 py-12 transition-colors duration-1000 ease-settle xl:gap-20 xl:px-18",
            night ? "on-night bg-night text-white" : "bg-surface text-ink shadow-soft",
          )}
        >
          <div className="flex h-full flex-col justify-center">
            <p className={cn("text-sm font-medium transition-colors duration-700", night ? "text-on-night-3" : "text-ink-3")}>
              {t("landing.day.label", { app: config.appName })} ·{" "}
              <span key={current.key} className="inline-block animate-fade-in">
                {t(`landing.day.${current.key}.when`)}
              </span>
            </p>
            <RollingTime
              value={current.time}
              className={cn(
                "mt-3 font-display text-[6.5rem] font-medium tracking-[-0.05em] transition-colors duration-700 xl:text-[8rem]",
                clockColour[current.tone],
              )}
            />
            <ol className="mt-10 flex flex-col gap-5">
              {steps.map((step, index) => (
                <li
                  key={step.key}
                  className={cn(
                    "grid grid-cols-[3.25rem_minmax(0,1fr)] gap-x-4 transition-opacity duration-500",
                    index === active ? "opacity-100" : "opacity-40",
                  )}
                >
                  <span className="text-[0.9375rem] font-semibold tabular-nums">{step.time}</span>
                  <div>
                    <h3 className="text-[0.9375rem] font-semibold">{t(`landing.day.${step.key}.title`)}</h3>
                    <p className={cn("mt-1 max-w-md text-sm leading-relaxed", night ? "text-on-night-2" : "text-ink-2")}>
                      {t(`landing.day.${step.key}.body`)}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
          <div aria-hidden="true" className="relative grid h-full place-items-center">
            {steps.map((step, index) => (
              <div
                key={step.key}
                className={cn(
                  "col-start-1 row-start-1 flex w-full justify-center transition-[opacity,translate] duration-700 ease-settle",
                  index === active ? "opacity-100" : "pointer-events-none translate-y-8 opacity-0",
                )}
              >
                <Picture step={step.key} active={index === active} />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Phones and tablets: a timeline ───────────────────────────────────────────

const dotColour: Record<Tone, string> = { night: "bg-ink", day: "bg-lime-deep", afternoon: "bg-apricot" };

function TimelineStep({ step, last }: { step: Step; last: boolean }) {
  const { t } = useI18n();
  const [ref, seen] = useInView<HTMLLIElement>({ threshold: 0.35 });
  return (
    <li ref={ref} className="relative grid grid-cols-[0.75rem_minmax(0,1fr)] gap-x-3 pb-14 sm:grid-cols-[1.5rem_minmax(0,1fr)] sm:gap-x-4">
      <span aria-hidden="true" className="relative flex justify-center">
        <span
          className={cn(
            "mt-4 size-3 rounded-full transition-transform duration-500 ease-settle",
            dotColour[step.tone],
            seen ? "scale-100" : "scale-0",
          )}
        />
        {!last && (
          <span className="absolute top-9 bottom-[-0.5rem] w-px bg-[linear-gradient(var(--d09-ink-4)_50%,transparent_0)] [background-size:1px_6px]" />
        )}
      </span>
      <div>
        <p className="text-[0.8125rem] font-medium text-ink-3">{t(`landing.day.${step.key}.when`)}</p>
        <RollingTime
          value={seen ? step.time : "00:00"}
          className={cn(
            "mt-1 font-display text-[2.75rem] font-medium tracking-[-0.045em]",
            step.tone === "afternoon" ? "text-apricot-deep" : "text-ink",
          )}
        />
        <span className="sr-only">{step.time}</span>
        <h3 className="mt-3 text-lg font-semibold">{t(`landing.day.${step.key}.title`)}</h3>
        <p className="mt-1.5 max-w-md text-ink-2">{t(`landing.day.${step.key}.body`)}</p>
        <div aria-hidden="true" className="mt-6">
          <Picture step={step.key} active={seen} />
        </div>
      </div>
    </li>
  );
}

export function DayStory() {
  const { t } = useI18n();
  return (
    <section id="how" aria-labelledby="how-title" className="scroll-mt-6 pt-16 sm:pt-24 lg:pt-56">
      <Reveal className={cn("mx-auto max-w-[90rem] lg:mb-10", pageGutter)}>
        <h2 id="how-title" className={cn(sectionTitle, "max-w-4xl")}>
          {t("landing.day.title")}
        </h2>
        <p className="mt-5 max-w-xl text-lg text-ink-2">{t("landing.day.lead", { app: config.appName })}</p>
      </Reveal>
      <ol className={cn("mx-auto mt-12 max-w-[90rem] lg:hidden", pageGutter)}>
        {steps.map((step, index) => (
          <TimelineStep key={step.key} step={step} last={index === steps.length - 1} />
        ))}
      </ol>
      <StickyStory />
    </section>
  );
}
