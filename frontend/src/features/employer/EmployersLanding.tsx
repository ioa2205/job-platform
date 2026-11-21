import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { api, unwrap } from "@/api/client";
import { buttonClass } from "@/components/buttonStyles";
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

const steps = ["write", "read", "answer", "meet"] as const;
const principles = ["score", "blind", "never", "approve"] as const;
const telegramPoints = ["cards", "brief", "forward"] as const;
const questions = ["who", "where", "screen", "cv", "team"] as const;

/** The example applicant in the hero: the product's own example (Accountant), with five must-haves. */
const sampleLines = [
  { key: "years", result: "meets", quote: true },
  { key: "oneC", result: "meets", quote: false },
  { key: "excel", result: "meets", quote: false },
  { key: "tax", result: "meets", quote: false },
  { key: "deadlines", result: "interview", quote: false },
] as const;

/** The same marks as the applicant page (ApplicantReview.tsx). */
const MARK = {
  meets: { symbol: "✓", className: "bg-lime text-ink" },
  interview: { symbol: "?", className: "bg-apricot-soft text-apricot-ink" },
} as const;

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

/**
 * One applicant as the employer meets them (HIRING_PLAN.md H3): the summary, "Shows 4 of 5 must-haves" and the
 * checklist with the CV's own words. Marked as an example; the labels are the product's own strings. Decorative.
 */
function ApplicantExample() {
  const { t } = useI18n();
  const rise = (step: number) => ({ animationDelay: `${250 + step * 110}ms` });
  return (
    <div aria-hidden="true" className="mx-auto w-full max-w-[27rem] self-center lg:mx-0 lg:justify-self-end">
      <p className="mb-3 text-xs text-on-night-3">{t("employer.review.example.label")}</p>
      <div
        className="animate-rise rounded-[1.625rem] bg-surface p-5 text-ink shadow-[0_30px_60px_-30px_rgb(0_0_0/0.5)] sm:p-7"
        style={rise(0)}
      >
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <span className="text-[1.25rem] leading-tight font-semibold tracking-[-0.02em]">{t("employer.review.example.headline")}</span>
          <span className="rounded-full bg-lime-soft px-2.5 py-1 text-sm font-semibold text-lime-ink">
            {t("employer.review.chip.of", { count: 5, met: 4 })}
          </span>
        </div>
        <p className="mt-2 text-[0.9375rem] leading-relaxed text-ink-2">{t("employer.review.example.summary")}</p>
        <p className="mt-5 text-[0.8125rem] font-medium text-ink-3">{t("employer.review.page.must")}</p>
        <ul className="mt-1 divide-y divide-ink/8">
          {sampleLines.map((line, index) => (
            <li key={line.key} className="flex animate-rise gap-3 py-2.5" style={rise(index + 1)}>
              <span
                className={cn(
                  "mt-px inline-flex size-6 shrink-0 items-center justify-center rounded-full text-sm font-semibold",
                  MARK[line.result].className,
                )}
              >
                {MARK[line.result].symbol}
              </span>
              <span className="min-w-0 flex-1 text-[0.9375rem] leading-snug">
                <span className="font-semibold">{t(`employer.doors.page.sample.${line.key}`)}</span>
                <span className="text-sm text-ink-3"> · {t(`employer.review.page.result.${line.result}`)}</span>
                {line.quote && (
                  <q className="mt-1.5 block rounded-lg bg-lime-soft px-2.5 py-1.5 text-sm text-ink-2">
                    {t("employer.doors.page.sample.quote")}
                  </q>
                )}
              </span>
            </li>
          ))}
        </ul>
        <div className="mt-3 flex items-center gap-1">
          <span className="inline-flex h-10 items-center rounded-full bg-ink px-4.5 text-sm font-semibold text-white">
            {t("employer.overview.shortlist")}
          </span>
          <span className="px-3 text-sm font-semibold text-ink-2">{t("employer.overview.notFit")}</span>
        </div>
      </div>
    </div>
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
          "mx-auto grid max-w-[90rem] grid-cols-[minmax(0,1fr)] gap-12 pt-10 pb-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,27rem)] lg:gap-16 lg:pt-20 lg:pb-24",
          pageGutter,
        )}
      >
        <div className="max-w-[46rem] self-center">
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
        <ApplicantExample />
      </div>
    </section>
  );
}

/** Write, read, answer, meet: the whole hiring path in four steps (H2, H3 and H6, H4 and H11, H7). */
function HowItWorks() {
  const { t } = useI18n();
  return (
    <section id="how" aria-labelledby="how-title" className={cn("mx-auto max-w-[90rem] scroll-mt-6 pt-20 lg:pt-32", pageGutter)}>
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

/** "The assistant prepares. You decide.": the rules code enforces (HIRING_PLAN.md section 3, principles 2–4). */
function Principles() {
  const { t } = useI18n();
  return (
    <section aria-labelledby="principles-title" className={cn("mx-auto max-w-[90rem] pt-20 lg:pt-32", pageGutter)}>
      <Reveal>
        <h2 id="principles-title" className={cn(sectionTitle, "max-w-3xl")}>
          {t("employer.doors.page.principlesTitle")}
        </h2>
      </Reveal>
      <ul className="mt-10 grid gap-x-6 gap-y-8 sm:grid-cols-2 lg:mt-14 lg:grid-cols-4">
        {principles.map((principle, index) => (
          <li key={principle}>
            <Reveal delay={index * 90} className="border-t-2 border-lime pt-5">
              <h3 className="text-xl font-semibold">{t(`employer.doors.page.principles.${principle}Title`)}</h3>
              <p className="mt-2 leading-relaxed text-ink-2">{t(`employer.doors.page.principles.${principle}Body`)}</p>
            </Reveal>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Hiring from Telegram (H5, H6): cards with buttons, the morning brief, forwarding posts, CVs and voice notes. */
function TelegramBand() {
  const { t } = useI18n();
  return (
    <section aria-labelledby="telegram-title" className={cn("mx-auto max-w-[90rem] pt-20 lg:pt-32", pageGutter)}>
      <Reveal className="grid gap-8 rounded-card bg-lime-soft p-7 sm:p-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16 lg:p-14">
        <div>
          <span aria-hidden="true" className="flex size-12 items-center justify-center rounded-2xl bg-surface text-ink">
            <Icon name="telegram" size={22} strokeWidth={1.7} />
          </span>
          <h2
            id="telegram-title"
            className="mt-6 font-display text-[1.75rem] leading-tight font-medium tracking-[-0.03em] lg:text-[2.5rem]"
          >
            {t("employer.doors.page.telegramTitle")}
          </h2>
          <p className="mt-4 text-lg leading-relaxed text-ink-2">{t("employer.doors.page.telegramLead")}</p>
        </div>
        <div className="self-center">
          <ul className="flex flex-col gap-5">
            {telegramPoints.map((point) => (
              <li key={point} className="flex items-start gap-4 text-lg leading-relaxed">
                <LimeCheck className="mt-1.5 shrink-0" />
                {t(`employer.doors.page.telegram.${point}`)}
              </li>
            ))}
          </ul>
          <p className="mt-6 text-ink-3">{t("employer.doors.page.telegramNote")}</p>
        </div>
      </Reveal>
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
      {/* Nothing until the counts load; an error leaves the lead on its own rather than an empty column. */}
      {reach && (
        <Reveal delay={150} className="flex flex-col gap-4 self-end">
          {tiles.length === 0 && (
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
      )}
    </section>
  );
}

function Verified() {
  const { t } = useI18n();
  const points = ["badge", "live", "page", "more"] as const;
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
              <LimeCheck className="mt-1.5 shrink-0" />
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
      id="questions"
      aria-labelledby="employer-questions-title"
      className={cn(
        "mx-auto grid max-w-[90rem] scroll-mt-6 gap-10 pt-20 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-20 lg:pt-32",
        pageGutter,
      )}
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
 * "/employers" (LAUNCH_PLAN.md L4, HIRING_PLAN.md H14): the employer's front page. Night hero with an example
 * applicant, how it works, what the assistant never does, hiring from Telegram, who you reach (real counts), why
 * companies are verified, free during the pilot, questions and one closing call to action.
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
        <Principles />
        <TelegramBand />
        <Reach />
        <Verified />
        <Questions />
        <Closing />
      </main>
      <LandingFooter audience="employers" />
    </div>
  );
}
