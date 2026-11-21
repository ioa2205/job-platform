import { DotField } from "@/components/DotField";
import { pageGutter } from "@/features/layout/TopBar";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/cn";
import { config } from "@/lib/config";
import { useCountUp } from "@/lib/motion";
import { useEmployerEnabled } from "@/features/employer/queries";
import { JobStack } from "./JobStack";
import { VACANCIES_READ } from "./sample";
import { ArrowLink, PublicHeader, StartInTelegram } from "./shared";

/** "Tonight, 02:15 · 1,284 new vacancies read": a field of vacancies, a counter, and the morning's stack. */
function HeroVisual() {
  const { t } = useI18n();
  const count = useCountUp(VACANCIES_READ, { duration: 1200 });
  return (
    <div aria-hidden="true" className="relative mx-auto flex w-full max-w-[29.5rem] flex-col lg:mx-0 lg:mt-18">
      <p className="mb-3 text-xs text-on-night-3">{t("candidateRules.examples")}</p>
      <div className="flex animate-fade-in items-baseline justify-between gap-4 text-sm">
        <span className="text-apricot">{t("landing.hero.tonight")}</span>
        <span className="text-on-night-3 tabular-nums">{t("landing.hero.read", { count })}</span>
      </div>
      <DotField className="mt-4 aspect-[468/432] w-full" delay={120} />
      <JobStack delay={350} className="relative z-10 -mt-24 self-center sm:-mt-36 lg:-mb-40 lg:-ml-18 lg:self-start" />
    </div>
  );
}

export function Hero() {
  const { t } = useI18n();
  const employerEnabled = useEmployerEnabled();
  const rise = (step: number) => ({ animationDelay: `${step * 110}ms` });
  const links = [
    { href: "#opportunities", label: t("publicJobs.nav") },
    { href: "#how", label: t("landing.nav.how") },
    { href: "#questions", label: t("landing.nav.questions") },
  ];
  return (
    <section className="on-night relative rounded-b-[2.5rem] bg-night text-white lg:rounded-b-[3.5rem]">
      <PublicHeader
        audience="seekers"
        showAudienceSwitch={employerEnabled}
        links={links}
        loginTo="/login"
        cta={<StartInTelegram size="md" />}
      />
      <div
        className={cn(
          "mx-auto grid max-w-[90rem] grid-cols-[minmax(0,1fr)] gap-14 pt-10 pb-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,29.5rem)] lg:gap-10 lg:pt-20 lg:pb-24",
          pageGutter,
        )}
      >
        <div className="max-w-[47.5rem]">
          <h1
            className="animate-rise font-display text-[clamp(1.625rem,6.8vw,2.375rem)] leading-[1.06] font-medium tracking-[-0.045em] sm:text-[3rem] lg:text-[3.375rem] xl:text-[3.75rem] xl:leading-[1.04] wide:text-[4.5rem]"
            style={rise(0)}
          >
            {t("landing.hero.title")}
          </h1>
          <p className="mt-6 max-w-[34rem] animate-rise text-lg leading-relaxed text-on-night-2 lg:mt-8 lg:text-xl" style={rise(1)}>
            {t("landing.hero.lead", { app: config.appName })}
          </p>
          <div className="mt-8 flex animate-rise flex-wrap items-center gap-x-7 gap-y-3 lg:mt-10" style={rise(2)}>
            <StartInTelegram size="xl" />
            <ArrowLink to="/signup" className="text-[1.0625rem] text-white">
              {t("landing.hero.web")}
            </ArrowLink>
          </div>
          <p className="mt-6 animate-rise text-sm text-on-night-3 lg:mt-7" style={rise(3)}>
            {t("landing.hero.note")}
          </p>
          <a
            href="#opportunities"
            className="mt-5 inline-flex min-h-11 items-center gap-2 text-sm font-medium text-on-night-2 underline underline-offset-4 hover:text-white"
          >
            {t("publicJobs.nav")}
            <span aria-hidden="true">↓</span>
          </a>
        </div>
        <HeroVisual />
      </div>
    </section>
  );
}
