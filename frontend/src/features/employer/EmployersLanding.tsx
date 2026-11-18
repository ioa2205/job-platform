import { Link } from "@tanstack/react-router";
import { buttonClass } from "@/components/buttonStyles";
import { DotField } from "@/components/DotField";
import { Wordmark } from "@/components/Wordmark";
import { LandingFooter } from "@/features/landing/Closing";
import { LanguageSwitch } from "@/features/landing/shared";
import { LanguageMenu } from "@/features/layout/LanguageMenu";
import { pageGutter } from "@/features/layout/TopBar";
import { useMe } from "@/features/session/queries";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/cn";
import { config } from "@/lib/config";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

const START = "/employer/start";
/** Signing in lands in the workspace; someone without a company is sent on to START from there. */
const WORKSPACE = "/employer";

/**
 * "/employers": one screen in the landing's night-to-morning language. Headline, three plain promises and
 * "Post a vacancy", which goes through web sign-up so the destination survives (`next`). No pricing section.
 */
export function EmployersLanding() {
  const { t } = useI18n();
  const signedIn = !!useMe().data;
  useDocumentTitle(t("employer.landing.eyebrow"));
  const promises = [
    { title: t("employer.landing.promiseOne"), body: t("employer.landing.promiseOneBody") },
    { title: t("employer.landing.promiseTwo"), body: t("employer.landing.promiseTwoBody") },
    { title: t("employer.landing.promiseThree"), body: t("employer.landing.promiseThreeBody") },
  ];
  return (
    <div className="min-h-dvh">
      <section className="on-night relative rounded-b-[2.5rem] bg-night text-white lg:rounded-b-[3.5rem]">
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
            {!signedIn && (
              <Link
                to="/login"
                search={{ next: WORKSPACE }}
                className="inline-flex min-h-11 items-center px-2 text-[0.9375rem] font-semibold text-white"
              >
                {t("landing.nav.logIn")}
              </Link>
            )}
          </div>
        </header>
        <main
          id="main"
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
            <p className="mt-6 max-w-[36rem] animate-rise text-lg leading-relaxed text-on-night-2 lg:text-xl">
              {t("employer.landing.lead")}
            </p>
            <div className="mt-9 flex animate-rise flex-wrap items-center gap-x-7 gap-y-3">
              {signedIn ? (
                <Link to={START} className={cn(buttonClass({ variant: "lime", size: "xl" }), "whitespace-normal")}>
                  {t("employer.landing.cta")}
                </Link>
              ) : (
                <Link
                  to="/signup"
                  search={{ next: START }}
                  className={cn(buttonClass({ variant: "lime", size: "xl" }), "whitespace-normal")}
                >
                  {t("employer.landing.cta")}
                </Link>
              )}
              {!signedIn && (
                <Link
                  to="/login"
                  search={{ next: WORKSPACE }}
                  className="inline-flex min-h-11 items-center text-[1.0625rem] font-semibold text-white underline underline-offset-4"
                >
                  {t("employer.landing.login")}
                </Link>
              )}
            </div>
            <p className="mt-6 text-sm text-on-night-3">{t("employer.landing.note")}</p>
          </div>
          <DotField className="hidden aspect-square w-full self-center lg:block" delay={200} />
        </main>
      </section>
      <section aria-label={t("employer.landing.eyebrow")} className={cn("mx-auto max-w-[90rem] py-16 lg:py-24", pageGutter)}>
        <ol className="grid gap-4 md:grid-cols-3 lg:gap-6">
          {promises.map((promise, index) => (
            <li key={promise.title} className="rounded-card bg-surface p-6 lg:p-8">
              <span aria-hidden="true" className="font-display text-display-md font-medium text-lime-deep">
                {index + 1}
              </span>
              <h2 className="mt-4 text-xl font-semibold">{promise.title}</h2>
              <p className="mt-3 leading-relaxed text-ink-2">{promise.body}</p>
            </li>
          ))}
        </ol>
      </section>
      <LandingFooter />
    </div>
  );
}
