import { Link } from "@tanstack/react-router";
import { DotField } from "@/components/DotField";
import { Wordmark } from "@/components/Wordmark";
import { pageGutter } from "@/features/layout/TopBar";
import { LanguageMenu } from "@/features/layout/LanguageMenu";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/cn";
import { config } from "@/lib/config";
import { useCountUp } from "@/lib/motion";
import { useEmployerEnabled } from "@/features/employer/queries";
import { JobStack } from "./JobStack";
import { VACANCIES_READ } from "./sample";
import { ArrowLink, AudienceSwitch, LanguageSwitch, StartInTelegram } from "./shared";

function LandingHeader() {
  const { t } = useI18n();
  const employerEnabled = useEmployerEnabled();
  const links = [
    { href: "#opportunities", label: t("publicJobs.nav") },
    { href: "#how", label: t("landing.nav.how") },
    { href: "#control", label: t("landing.nav.safety") },
    { href: "#questions", label: t("landing.nav.questions") },
  ];
  return (
    <>
      <header className={cn("mx-auto flex h-16 max-w-[90rem] items-center justify-between gap-4 lg:h-24", pageGutter)}>
        <div className="flex items-center gap-16">
          <Link to="/" aria-label={t("app.home", { app: config.appName })} className="text-white">
            <Wordmark className="text-[1.625rem] lg:text-[1.875rem]" />
          </Link>
          <nav aria-label={t("nav.main")} className="hidden xl:block">
            <ul className="flex gap-6 text-base font-medium">
              {links.map((link) => (
                <li key={link.href}>
                  <a href={link.href} className="text-on-night-2 transition-colors hover:text-white">
                    {link.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        </div>
        <div className="flex items-center gap-1 sm:gap-3 lg:gap-6">
          <div className="hidden sm:block">
            <LanguageSwitch tone="night" />
          </div>
          <div className="sm:hidden">
            <LanguageMenu tone="night" />
          </div>
          {employerEnabled && <AudienceSwitch current="seekers" className="hidden lg:flex" />}
          <Link to="/login" className="inline-flex min-h-11 items-center px-2 text-[0.9375rem] font-semibold text-white">
            {t("landing.nav.logIn")}
          </Link>
          <div className="hidden md:block">
            <StartInTelegram size="md" />
          </div>
        </div>
      </header>
      {employerEnabled && (
        <div className={cn("mx-auto max-w-[90rem] pt-1 lg:hidden", pageGutter)}>
          <AudienceSwitch current="seekers" className="w-full max-w-[24rem]" />
        </div>
      )}
    </>
  );
}

/** "Tonight, 02:15 · 1,284 new vacancies read": a field of vacancies, a counter, and the morning's stack. */
function HeroVisual() {
  const { t } = useI18n();
  const count = useCountUp(VACANCIES_READ, { duration: 2400 });
  return (
    <div aria-hidden="true" className="relative mx-auto flex w-full max-w-[29.5rem] flex-col lg:mx-0 lg:mt-18">
      <p className="mb-3 text-xs text-on-night-3">{t("candidateRules.examples")}</p>
      <div className="flex animate-fade-in items-baseline justify-between gap-4 text-sm">
        <span className="text-apricot">{t("landing.hero.tonight")}</span>
        <span className="text-on-night-3 tabular-nums">{t("landing.hero.read", { count })}</span>
      </div>
      <DotField className="mt-4 aspect-[468/432] w-full" delay={200} />
      <JobStack delay={1500} className="relative z-10 -mt-24 self-center sm:-mt-36 lg:-mb-40 lg:-ml-18 lg:self-start" />
    </div>
  );
}

export function Hero() {
  const { t } = useI18n();
  const rise = (step: number) => ({ animationDelay: `${step * 110}ms` });
  return (
    <section className="on-night relative rounded-b-[2.5rem] bg-night text-white lg:rounded-b-[3.5rem]">
      <LandingHeader />
      <div
        className={cn(
          "mx-auto grid max-w-[90rem] grid-cols-[minmax(0,1fr)] gap-14 pt-10 pb-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,29.5rem)] lg:gap-10 lg:pt-20 lg:pb-24",
          pageGutter,
        )}
      >
        <div className="max-w-[47.5rem]">
          <h1
            className="animate-rise font-display text-[clamp(1.875rem,9.4vw,2.625rem)] leading-[1.04] font-medium tracking-[-0.045em] sm:text-[3.5rem] lg:text-[4.5rem] xl:text-[5.25rem] xl:leading-[1.02]"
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
