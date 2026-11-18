import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { api, unwrap } from "@/api/client";
import { buttonClass } from "@/components/buttonStyles";
import { DotField } from "@/components/DotField";
import { Icon } from "@/components/Icon";
import { Wordmark } from "@/components/Wordmark";
import { employerHomeFor } from "@/features/auth/session";
import { LandingFooter } from "@/features/landing/Closing";
import { AudienceSwitch, LanguageSwitch, LimeCheck, Reveal, sectionTitle } from "@/features/landing/shared";
import { LanguageMenu } from "@/features/layout/LanguageMenu";
import { pageGutter } from "@/features/layout/TopBar";
import { useMe } from "@/features/session/queries";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/cn";
import { config } from "@/lib/config";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

const steps = ["post", "check", "arrive", "invite"] as const;
const questions = ["who", "where", "cv", "team", "telegram"] as const;

/** Real counts for "Who you reach"; the API leaves out a number too small to mean anything yet. */
function useReach() {
  return useQuery({
    queryKey: ["public", "reach"],
    queryFn: () => unwrap(api.GET("/api/v1/public/reach")),
    staleTime: 10 * 60_000,
    retry: false,
  });
}

/** Where "Post a vacancy" leads: the employer door, or straight into hiring for someone signed in. */
function useStart(): { to: "/employers/signup" | "/employer" | "/employer/start" | "/employer/vacancies/new" } {
  const me = useMe().data;
  if (!me) return { to: "/employers/signup" };
  const home = employerHomeFor(me);
  return { to: home === "/employer" ? "/employer/vacancies/new" : home };
}

function Header({ signedIn }: { signedIn: boolean }) {
  const { t } = useI18n();
  return (
    <>
      <header className={cn("mx-auto flex h-16 max-w-[90rem] items-center justify-between gap-4 lg:h-24", pageGutter)}>
        <Link to="/" aria-label={t("app.home", { app: config.appName })} className="text-white">
          <Wordmark className="text-[1.625rem] lg:text-[1.875rem]" />
        </Link>
        <div className="flex items-center gap-1 sm:gap-3 lg:gap-6">
          <div className="hidden sm:block">
            <LanguageSwitch tone="night" />
          </div>
          <div className="sm:hidden">
            <LanguageMenu tone="night" />
          </div>
          <AudienceSwitch current="employers" className="hidden lg:flex" />
          {!signedIn && (
            <Link to="/employers/login" className="inline-flex min-h-11 items-center px-2 text-[0.9375rem] font-semibold text-white">
              {t("landing.nav.logIn")}
            </Link>
          )}
        </div>
      </header>
      <div className={cn("mx-auto max-w-[90rem] pt-1 lg:hidden", pageGutter)}>
        <AudienceSwitch current="employers" className="w-full max-w-[24rem]" />
      </div>
    </>
  );
}

function Hero({ signedIn }: { signedIn: boolean }) {
  const { t } = useI18n();
  const start = useStart();
  return (
    <section className="on-night relative rounded-b-[2.5rem] bg-night text-white lg:rounded-b-[3.5rem]">
      <Header signedIn={signedIn} />
      <div
        className={cn(
          "mx-auto grid max-w-[90rem] grid-cols-[minmax(0,1fr)] gap-12 pt-10 pb-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] lg:pt-20 lg:pb-24",
          pageGutter,
        )}
      >
        <div className="max-w-[46rem]">
          <p className="animate-rise text-sm font-semibold text-apricot">{t("employer.landing.eyebrow")}</p>
          <h1 className="mt-4 animate-rise font-display text-[clamp(1.75rem,8.4vw,2.5rem)] leading-[1.06] font-medium tracking-[-0.04em] text-balance sm:text-[3rem] lg:text-[3.25rem] xl:text-[4rem]">
            {t("employer.landing.title")}
          </h1>
          <p className="mt-6 max-w-[36rem] animate-rise text-lg leading-relaxed text-on-night-2 lg:text-xl">{t("employer.landing.lead")}</p>
          <div className="mt-9 flex animate-rise flex-wrap items-center gap-x-7 gap-y-3">
            <Link to={start.to} className={cn(buttonClass({ variant: "lime", size: "xl" }), "whitespace-normal")}>
              {t("employer.landing.cta")}
            </Link>
            {!signedIn && (
              <Link
                to="/employers/login"
                className="inline-flex min-h-11 items-center text-[1.0625rem] font-semibold text-white underline underline-offset-4"
              >
                {t("employer.landing.login")}
              </Link>
            )}
          </div>
          <p className="mt-6 text-sm text-on-night-3">{t("employer.landing.note")}</p>
        </div>
        <DotField className="hidden aspect-square w-full self-center lg:block" delay={200} />
      </div>
    </section>
  );
}

function HowItWorks() {
  const { t } = useI18n();
  return (
    <section aria-labelledby="how-title" className={cn("mx-auto max-w-[90rem] pt-20 lg:pt-32", pageGutter)}>
      <Reveal>
        <h2 id="how-title" className={sectionTitle}>
          {t("employer.doors.page.howTitle")}
        </h2>
      </Reveal>
      <ol className="mt-10 grid gap-4 sm:grid-cols-2 lg:mt-14 lg:grid-cols-4 lg:gap-6">
        {steps.map((step, index) => (
          <li key={step} className="rounded-card bg-surface p-6 lg:p-8">
            <span aria-hidden="true" className="font-display text-display-md font-medium text-lime-deep">
              {index + 1}
            </span>
            <h3 className="mt-4 text-xl font-semibold">{t(`employer.doors.page.how.${step}Title`)}</h3>
            <p className="mt-3 leading-relaxed text-ink-2">{t(`employer.doors.page.how.${step}Body`)}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Reach() {
  const { t } = useI18n();
  const reach = useReach().data;
  const tiles = [
    reach?.profiles != null && t("employer.doors.page.reachProfiles", { count: reach.profiles }),
    reach?.vacanciesThisWeek != null && t("employer.doors.page.reachVacancies", { count: reach.vacanciesThisWeek }),
  ].filter((tile): tile is string => Boolean(tile));
  return (
    <section
      aria-labelledby="reach-title"
      className={cn("mx-auto grid max-w-[90rem] gap-10 pt-20 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-20 lg:pt-32", pageGutter)}
    >
      <Reveal>
        <h2 id="reach-title" className={sectionTitle}>
          {t("employer.doors.page.reachTitle")}
        </h2>
        <p className="mt-5 max-w-md text-lg leading-relaxed text-ink-2">{t("employer.doors.page.reachLead")}</p>
      </Reveal>
      <Reveal delay={150} className="flex flex-col gap-4 self-end">
        {reach && tiles.length === 0 && (
          <p className="rounded-card bg-apricot-soft p-6 text-lg leading-relaxed text-apricot-ink lg:p-8">
            {t("employer.doors.page.reachEarly")}
          </p>
        )}
        {tiles.map((tile) => (
          <p
            key={tile}
            className="rounded-card bg-surface p-6 font-display text-[1.5rem] leading-snug font-medium tracking-[-0.02em] lg:p-8 lg:text-[1.875rem]"
          >
            {tile}
          </p>
        ))}
      </Reveal>
    </section>
  );
}

function Verified() {
  const { t } = useI18n();
  const points = ["badge", "live", "more"] as const;
  return (
    <section aria-labelledby="verified-title" className={cn("mx-auto max-w-[90rem] pt-20 lg:pt-32", pageGutter)}>
      <Reveal className="grid gap-10 rounded-card bg-night p-7 text-white sm:p-10 lg:grid-cols-2 lg:gap-16 lg:p-16">
        <div className="on-night">
          <h2 id="verified-title" className="font-display text-[1.75rem] leading-tight font-medium tracking-[-0.03em] lg:text-[2.5rem]">
            {t("employer.doors.page.verifyTitle")}
          </h2>
          <p className="mt-5 text-lg leading-relaxed text-on-night-2">{t("employer.doors.page.verifyBody")}</p>
        </div>
        <ul className="flex flex-col justify-center gap-5">
          {points.map((point) => (
            <li key={point} className="flex items-start gap-4 text-lg leading-relaxed">
              <LimeCheck className="mt-0.5 shrink-0" />
              {t(`employer.doors.page.verifyPoints.${point}`)}
            </li>
          ))}
        </ul>
      </Reveal>
    </section>
  );
}

function Questions() {
  const { t } = useI18n();
  return (
    <section
      aria-labelledby="employer-questions-title"
      className={cn("mx-auto grid max-w-[90rem] gap-10 pt-20 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-20 lg:pt-32", pageGutter)}
    >
      <Reveal>
        <h2 id="employer-questions-title" className={sectionTitle}>
          {t("employer.doors.page.questionsTitle")}
        </h2>
        <div className="mt-8 max-w-md rounded-card bg-lime-soft p-6">
          <h3 className="text-xl font-semibold">{t("employer.doors.page.freeTitle")}</h3>
          <p className="mt-2 leading-relaxed text-ink-2">{t("employer.doors.page.freeBody")}</p>
        </div>
      </Reveal>
      <div className="flex flex-col gap-3">
        {questions.map((question, index) => (
          <details key={question} name="employer-faq" open={index === 0} className="group rounded-panel bg-surface">
            <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-4 rounded-panel px-5 py-4 text-[1.0625rem] font-semibold sm:px-6 [&::-webkit-details-marker]:hidden">
              {t(`employer.doors.page.questions.${question}Q`)}
              <span aria-hidden="true" className="relative flex size-5 shrink-0 items-center justify-center">
                <Icon name="minus" size={18} className="absolute" />
                <Icon
                  name="minus"
                  size={18}
                  className="absolute rotate-90 transition-transform duration-300 ease-settle group-open:rotate-0"
                />
              </span>
            </summary>
            <p className="animate-fade-in px-5 pb-5 leading-relaxed text-ink-2 sm:px-6 sm:pb-6">
              {t(`employer.doors.page.questions.${question}A`)}
            </p>
          </details>
        ))}
      </div>
    </section>
  );
}

function Closing() {
  const { t } = useI18n();
  const start = useStart();
  return (
    <section aria-labelledby="employer-closing-title" className={cn("mx-auto max-w-[90rem] pt-24 pb-24 lg:pt-40 lg:pb-40", pageGutter)}>
      <Reveal>
        <h2 id="employer-closing-title" className={cn(sectionTitle, "max-w-3xl")}>
          {t("employer.doors.page.closingTitle")}
        </h2>
        <div className="mt-8 flex flex-wrap items-center gap-x-7 gap-y-3">
          <Link to={start.to} className={cn(buttonClass({ size: "xl" }), "whitespace-normal")}>
            {t("employer.landing.cta")}
          </Link>
          <p className="text-ink-3">{t("employer.landing.note")}</p>
        </div>
      </Reveal>
    </section>
  );
}

/**
 * "/employers" (LAUNCH_PLAN.md L4): the employer's front page. Night hero, how it works, who you reach (real counts),
 * why companies are verified, free during the pilot, questions and one closing call to action.
 */
export function EmployersLanding() {
  const { t } = useI18n();
  const signedIn = !!useMe().data;
  useDocumentTitle(t("employer.landing.eyebrow"));
  return (
    <div className="overflow-x-clip">
      <a
        href="#main"
        className="fixed top-3 left-3 z-50 -translate-y-24 rounded-full bg-lime px-5 py-3 font-semibold text-ink transition-transform focus-visible:translate-y-0"
      >
        {t("a11y.skipToContent")}
      </a>
      <Hero signedIn={signedIn} />
      <main id="main" tabIndex={-1} className="outline-none">
        <HowItWorks />
        <Reach />
        <Verified />
        <Questions />
        <Closing />
      </main>
      <LandingFooter />
    </div>
  );
}
