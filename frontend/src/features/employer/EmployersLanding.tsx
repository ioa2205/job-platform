import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { api, unwrap } from "@/api/client";
import { buttonClass } from "@/components/buttonStyles";
import { Icon } from "@/components/Icon";
import { employerHomeFor } from "@/features/auth/session";
import { LandingFooter } from "@/features/landing/Closing";
import { LimeCheck, PublicHeader, Reveal, sectionTitle } from "@/features/landing/shared";
import { pageGutter } from "@/features/layout/TopBar";
import { useMe } from "@/features/session/queries";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/cn";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

const steps = ["write", "read", "answer", "meet"] as const;
const principles = ["score", "blind", "never", "approve"] as const;
const telegramPoints = ["cards", "brief", "forward"] as const;
const verifyPoints = ["badge", "live", "page", "more"] as const;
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

/**
 * One applicant as the employer meets them (HIRING_PLAN.md H3): the summary, "Shows 4 of 5 must-haves" and the
 * checklist with the CV's own words. Marked as an example; the labels are the product's own strings. Decorative.
 */
function ApplicantExample() {
  const { t } = useI18n();
  const rise = (step: number) => ({ animationDelay: `${200 + step * 90}ms` });
  return (
    <div aria-hidden="true" className="mx-auto w-full max-w-[27rem] self-center lg:mx-0 lg:justify-self-end">
      <p className="mb-3 text-xs text-on-night-3">{t("employer.review.example.label")}</p>
      <div
        className="animate-rise rounded-[1.625rem] bg-surface p-5 text-ink shadow-[0_30px_60px_-30px_rgb(0_0_0/0.5)] sm:p-6"
        style={rise(0)}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[1.25rem] leading-tight font-semibold tracking-[-0.02em]">{t("employer.review.example.headline")}</span>
          <span className="inline-flex w-fit rounded-full bg-lime-soft px-2.5 py-1 text-[0.8125rem] leading-snug font-semibold text-lime-ink">
            {t("employer.review.chip.of", { count: 5, met: 4 })}
          </span>
        </div>
        <p className="mt-2 text-[0.9375rem] leading-relaxed text-ink-2">{t("employer.review.example.summary")}</p>
        <p className="mt-4 text-[0.8125rem] font-medium text-ink-3">{t("employer.review.page.must")}</p>
        <ul className="mt-1 divide-y divide-ink/8">
          {sampleLines.map((line, index) => (
            <li key={line.key} className="flex animate-rise gap-3 py-2" style={rise(index + 1)}>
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
  const navLinks = [
    { href: "#how", label: t("landing.nav.how") },
    { href: "#questions", label: t("landing.nav.questions") },
  ];
  return (
    <section className="on-night relative rounded-b-[2.5rem] bg-night text-white lg:rounded-b-[3.5rem]">
      <PublicHeader
        audience="employers"
        showAudienceSwitch
        links={navLinks}
        loginTo="/employers/login"
        signedIn={signedIn}
        cta={
          <Link to={start.to} className={buttonClass({ variant: "lime", size: "md" })}>
            {t("employer.landing.cta")}
          </Link>
        }
      />
      <div
        className={cn(
          "mx-auto grid max-w-[90rem] grid-cols-[minmax(0,1fr)] gap-12 pt-10 pb-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,27rem)] lg:gap-16 lg:pt-18 lg:pb-22",
          pageGutter,
        )}
      >
        <div className="max-w-[42rem] self-center">
          <p className="animate-rise text-sm font-semibold text-apricot">{t("employer.landing.eyebrow")}</p>
          <h1 className="mt-4 animate-rise font-display text-[clamp(1.75rem,7.8vw,2.375rem)] leading-[1.08] font-medium tracking-[-0.04em] text-balance sm:text-[2.75rem] lg:text-[3.25rem] xl:text-[3.75rem] xl:leading-[1.05]">
            {t("employer.landing.title")}
          </h1>
          <p className="mt-5 max-w-[36rem] animate-rise text-lg leading-relaxed text-on-night-2 lg:text-xl">{t("employer.landing.lead")}</p>
          <div className="mt-8 flex animate-rise flex-wrap items-center gap-x-6 gap-y-3">
            <Link to={start.to} className={cn(buttonClass({ variant: "lime", size: "xl" }), "whitespace-normal")}>
              {t("employer.landing.cta")}
            </Link>
          </div>
          <p className="mt-5 text-sm text-on-night-3">{t("employer.landing.note")}</p>
        </div>
        <ApplicantExample />
      </div>
    </section>
  );
}

/** Write, read, answer, meet: the hiring path as an editorial numbered list. */
function HowItWorks() {
  const { t } = useI18n();
  return (
    <section
      id="how"
      aria-labelledby="how-title"
      className={cn(
        "mx-auto grid max-w-[90rem] scroll-mt-6 gap-10 pt-20 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:gap-16 lg:pt-32",
        pageGutter,
      )}
    >
      <Reveal>
        <h2 id="how-title" className={sectionTitle}>
          {t("employer.doors.page.howTitle")}
        </h2>
      </Reveal>
      <ol className="divide-y divide-ink/8">
        {steps.map((step, index) => (
          <li
            key={step}
            className="grid grid-cols-[2.25rem_minmax(0,1fr)] gap-4 py-6 first:pt-1 sm:grid-cols-[3rem_minmax(0,1fr)] sm:gap-6 sm:py-7 lg:first:pt-0"
          >
            <span aria-hidden="true" className="font-display text-lg leading-tight font-medium text-lime-deep tabular-nums sm:text-xl">
              {String(index + 1).padStart(2, "0")}
            </span>
            <div>
              <h3 className="text-lg font-semibold sm:text-xl">{t(`employer.doors.page.how.${step}Title`)}</h3>
              <p className="mt-2 max-w-2xl leading-relaxed text-ink-2">{t(`employer.doors.page.how.${step}Body`)}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** Guardrails side by side with Telegram workflow: no duplicate 4-column SaaS grid. */
function GuardrailsAndTelegram() {
  const { t } = useI18n();
  return (
    <section aria-labelledby="principles-title" className={cn("mx-auto max-w-[90rem] pt-20 lg:pt-28", pageGutter)}>
      <div className="grid gap-6 lg:grid-cols-2">
        <Reveal className="rounded-card bg-surface p-7 sm:p-10">
          <h2 id="principles-title" className="font-display text-[1.75rem] leading-tight font-medium tracking-[-0.03em] lg:text-[2.25rem]">
            {t("employer.doors.page.principlesTitle")}
          </h2>
          <ul className="mt-6 divide-y divide-ink/8">
            {principles.map((principle) => (
              <li key={principle} className="py-4 first:pt-0 last:pb-0">
                <h3 className="text-lg font-semibold">{t(`employer.doors.page.principles.${principle}Title`)}</h3>
                <p className="mt-1 leading-relaxed text-ink-2">{t(`employer.doors.page.principles.${principle}Body`)}</p>
              </li>
            ))}
          </ul>
        </Reveal>
        <Reveal delay={100} className="flex flex-col justify-between rounded-card bg-lime-soft p-7 sm:p-10">
          <div>
            <span aria-hidden="true" className="flex size-11 items-center justify-center rounded-2xl bg-surface text-ink">
              <Icon name="telegram" size={20} strokeWidth={1.7} />
            </span>
            <h2
              id="telegram-title"
              className="mt-5 font-display text-[1.75rem] leading-tight font-medium tracking-[-0.03em] lg:text-[2.25rem]"
            >
              {t("employer.doors.page.telegramTitle")}
            </h2>
            <p className="mt-3 text-lg leading-relaxed text-ink-2">{t("employer.doors.page.telegramLead")}</p>
          </div>
          <div className="mt-7">
            <ul className="flex flex-col gap-4">
              {telegramPoints.map((point) => (
                <li key={point} className="flex items-start gap-3.5 text-base leading-relaxed sm:text-[1.0625rem]">
                  <LimeCheck className="mt-1 shrink-0" />
                  {t(`employer.doors.page.telegram.${point}`)}
                </li>
              ))}
            </ul>
            <p className="mt-6 text-sm text-ink-3">{t("employer.doors.page.telegramNote")}</p>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

/** Verification trust + live candidate reach inside one cohesive dark band. */
function TrustAndReach() {
  const { t } = useI18n();
  const reach = useReach().data;
  const tiles = [
    reach?.profiles != null && t("employer.doors.page.reachProfiles", { count: reach.profiles }),
    reach?.vacanciesThisWeek != null && t("employer.doors.page.reachVacancies", { count: reach.vacanciesThisWeek }),
  ].filter((tile): tile is string => Boolean(tile));

  return (
    <div className={cn("mx-auto max-w-[90rem] pt-20 lg:pt-28", pageGutter)}>
      <Reveal className="rounded-horizon bg-night p-7 text-white sm:p-10 lg:p-16">
        <div className="grid gap-10 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:gap-14">
          <div className="on-night">
            <h2 id="verified-title" className="font-display text-[1.75rem] leading-tight font-medium tracking-[-0.03em] lg:text-[2.5rem]">
              {t("employer.doors.page.verifyTitle")}
            </h2>
            <p className="mt-4 text-lg leading-relaxed text-on-night-2">{t("employer.doors.page.verifyBody")}</p>
            <ul className="mt-7 flex flex-col gap-4">
              {verifyPoints.map((point) => (
                <li key={point} className="flex items-start gap-3.5 text-base leading-relaxed sm:text-[1.0625rem]">
                  <LimeCheck className="mt-1 shrink-0" />
                  {t(`employer.doors.page.verifyPoints.${point}`)}
                </li>
              ))}
            </ul>
          </div>
          <section
            aria-labelledby="reach-title"
            className="on-night flex flex-col justify-between rounded-panel bg-white/[0.06] p-6 sm:p-8"
          >
            <div>
              <h2 id="reach-title" className="font-display text-[1.5rem] leading-tight font-medium tracking-[-0.03em] lg:text-[1.875rem]">
                {t("employer.doors.page.reachTitle")}
              </h2>
              <p className="mt-3 text-base leading-relaxed text-on-night-2">{t("employer.doors.page.reachLead")}</p>
            </div>
            {reach && (
              <div className="mt-6 flex flex-col gap-3">
                {tiles.length === 0 ? (
                  <p className="rounded-2xl bg-apricot/15 px-5 py-4 text-base leading-relaxed text-apricot">
                    {t("employer.doors.page.reachEarly")}
                  </p>
                ) : (
                  tiles.map((tile) => (
                    <p
                      key={tile}
                      className="rounded-2xl bg-white/[0.08] px-5 py-4 font-display text-lg leading-snug font-medium tracking-[-0.02em] sm:text-xl"
                    >
                      {tile}
                    </p>
                  ))
                )}
              </div>
            )}
          </section>
        </div>
      </Reveal>
    </div>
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
        <p className="mt-5 max-w-sm text-base leading-relaxed text-ink-2">
          <span className="font-semibold text-ink">{t("employer.doors.page.freeTitle")}.</span> {t("employer.doors.page.freeBody")}
        </p>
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
    <section aria-labelledby="employer-closing-title" className={cn("mx-auto max-w-[90rem] pt-20 pb-20 lg:pt-32 lg:pb-32", pageGutter)}>
      <Reveal>
        <h2 id="employer-closing-title" className={cn(sectionTitle, "max-w-3xl")}>
          {t("employer.doors.page.closingTitle")}
        </h2>
        <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
          <Link to={start.to} className={cn(buttonClass({ size: "xl" }), "whitespace-normal")}>
            {t("employer.landing.cta")}
          </Link>
          <p className="text-sm text-ink-3">{t("employer.landing.note")}</p>
        </div>
      </Reveal>
    </section>
  );
}

/**
 * "/employers" (LAUNCH_PLAN.md L4, HIRING_PLAN.md H14): the employer's front page. Night hero with an example
 * applicant, four numbered steps, guardrails paired with Telegram, verified trust + live reach, questions and closing CTA.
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
        <GuardrailsAndTelegram />
        <TrustAndReach />
        <Questions />
        <Closing />
      </main>
      <LandingFooter audience="employers" />
    </div>
  );
}
