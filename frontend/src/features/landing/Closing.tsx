import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Icon } from "@/components/Icon";
import { Wordmark } from "@/components/Wordmark";
import { pageGutter } from "@/features/layout/TopBar";
import { rich, useI18n } from "@/i18n";
import { cn } from "@/lib/cn";
import { config, supportLink } from "@/lib/config";
import { useInView, useReducedMotion } from "@/lib/motion";
import { useEmployerEnabled } from "@/features/employer/queries";
import { VACANCIES_READ } from "./sample";
import { ArrowLink, LanguageSwitch, Reveal, sectionTitle, StartInTelegram } from "./shared";

const questions = ["apply", "where", "employers", "data", "phone"] as const;

export function Questions() {
  const { t } = useI18n();
  return (
    <section
      id="questions"
      aria-labelledby="questions-title"
      className={cn(
        "mx-auto grid max-w-[90rem] scroll-mt-6 gap-10 pt-24 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-20 lg:pt-40",
        pageGutter,
      )}
    >
      <Reveal>
        <h2 id="questions-title" className={sectionTitle}>
          {t("landing.faq.title")}
        </h2>
        <p className="mt-5 max-w-sm text-lg text-ink-2">
          {config.supportTelegram
            ? rich(t("landing.faq.ask", { handle: config.supportTelegram }), {
                link: (chunk) => (
                  <a
                    href={supportLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-ink underline-offset-4 hover:underline"
                  >
                    {chunk}
                  </a>
                ),
              })
            : t("candidateRules.contactPending")}
        </p>
      </Reveal>
      <div className="flex flex-col gap-3">
        {questions.map((question, index) => (
          <details key={question} name="faq" open={index === 0} className="group rounded-panel bg-surface">
            <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-4 rounded-panel px-5 py-4 text-[1.0625rem] font-semibold sm:px-6 [&::-webkit-details-marker]:hidden">
              {t(`landing.faq.${question}Q`)}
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
              {t(`landing.faq.${question}A`, { app: config.appName })}
            </p>
          </details>
        ))}
      </div>
    </section>
  );
}

/** The morning message as it arrives in Telegram: the bot types for a moment, then the shortlist appears. */
function MorningMessage() {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const [ref, seen] = useInView<HTMLElement>({ threshold: 0.5 });
  const [typing, setTyping] = useState(true);

  useEffect(() => {
    if (!seen || reduced) return;
    const timer = window.setTimeout(() => setTyping(false), 1600);
    return () => window.clearTimeout(timer);
  }, [seen, reduced]);

  const arrived = reduced || !typing;
  return (
    <figure ref={ref} className="w-full max-w-[28rem]">
      <div className="rounded-card bg-lime-soft p-4 sm:p-6">
        <p className="mb-3 text-xs text-ink-3">{t("candidateRules.examples")}</p>
        <div className="rounded-panel bg-surface p-5 shadow-soft">
          <div className="flex items-center gap-3">
            <span aria-hidden="true" className="flex size-9 items-center justify-center rounded-full bg-ink text-white">
              <Wordmark className="text-[0.8125rem]" />
            </span>
            <span className="flex-1 text-sm font-semibold">
              {config.appName} <span className="font-normal text-ink-3">· {t("landing.closing.bot")}</span>
            </span>
            <span className="text-xs text-ink-3">07:30</span>
          </div>
          <div className="mt-4 min-h-[5.5rem]">
            {arrived ? (
              <p className="animate-fade-in rounded-2xl rounded-tl-md bg-canvas px-4 py-3 text-[0.9375rem] leading-relaxed">
                {t("landing.closing.message", { count: VACANCIES_READ })}
              </p>
            ) : (
              <span aria-hidden="true" className="inline-flex gap-1.5 rounded-2xl rounded-tl-md bg-canvas px-4 py-3.5">
                {[0, 1, 2].map((dot) => (
                  <span key={dot} className="size-2 animate-typing rounded-full bg-ink-3" style={{ animationDelay: `${dot * 160}ms` }} />
                ))}
              </span>
            )}
          </div>
          <div
            aria-hidden="true"
            className={cn("mt-3 grid grid-cols-2 gap-2 transition-opacity duration-500", arrived ? "opacity-100" : "opacity-0")}
          >
            <span className="flex h-10 items-center justify-center rounded-xl bg-canvas text-sm font-semibold">
              {t("landing.closing.review")}
            </span>
            <span className="flex h-10 items-center justify-center rounded-xl bg-canvas text-sm font-semibold">
              {t("landing.closing.later")}
            </span>
          </div>
        </div>
      </div>
      <figcaption className="mt-4 text-sm text-ink-3">{t("landing.closing.caption")}</figcaption>
    </figure>
  );
}

export function Closing() {
  const { t } = useI18n();
  return (
    <section
      aria-labelledby="closing-title"
      className={cn(
        "mx-auto grid max-w-[90rem] items-center gap-12 pt-24 pb-24 lg:grid-cols-[minmax(0,1fr)_28rem] lg:gap-20 lg:pt-40 lg:pb-40",
        pageGutter,
      )}
    >
      <Reveal>
        <h2 id="closing-title" className={cn(sectionTitle, "max-w-3xl")}>
          {t("landing.closing.title")}
        </h2>
        <p className="mt-5 text-lg text-ink-2">{t("landing.closing.body")}</p>
        <div className="mt-8 flex flex-wrap items-center gap-x-7 gap-y-3">
          <StartInTelegram variant="primary" size="xl" iconClassName="text-lime" />
          <ArrowLink to="/signup" className="text-[1.0625rem]">
            {t("landing.closing.web")}
          </ArrowLink>
        </div>
      </Reveal>
      <Reveal delay={150}>
        <MorningMessage />
      </Reveal>
    </section>
  );
}

/** The footer of every public page. On `/employers` the product links lead to that page's own sections. */
export function LandingFooter({ audience = "seekers" }: { audience?: "seekers" | "employers" }) {
  const { t } = useI18n();
  const employerEnabled = useEmployerEnabled();
  const heading = "text-[0.8125rem] font-medium text-on-night-3";
  const link = "inline-flex min-h-9 items-center text-[0.9375rem] text-on-night-2 transition-colors hover:text-white";
  return (
    <footer className="on-night rounded-t-[2.5rem] bg-night text-white lg:rounded-t-[3.5rem]">
      <div className={cn("mx-auto max-w-[90rem] pt-14 pb-8 lg:pt-18", pageGutter)}>
        <div className="flex flex-col gap-12 lg:flex-row lg:justify-between">
          <div className="max-w-xs">
            <Wordmark className="text-[1.75rem]" />
            <p className="mt-4 text-[0.9375rem] leading-relaxed text-on-night-2">{t("landing.footer.tagline")}</p>
          </div>
          <div className="grid grid-cols-2 gap-x-10 gap-y-10 sm:grid-cols-3 lg:gap-x-20">
            <nav aria-labelledby="footer-product">
              <h2 id="footer-product" className={heading}>
                {t("landing.footer.product")}
              </h2>
              {audience === "employers" ? (
                <ul className="mt-3">
                  <li>
                    <a href="#how" className={link}>
                      {t("landing.nav.how")}
                    </a>
                  </li>
                  <li>
                    <a href="#questions" className={link}>
                      {t("landing.nav.questions")}
                    </a>
                  </li>
                  <li>
                    <Link to="/" className={link}>
                      {t("employer.doors.seekers")}
                    </Link>
                  </li>
                </ul>
              ) : (
                <ul className="mt-3">
                  <li>
                    <a href="/#how" className={link}>
                      {t("landing.nav.how")}
                    </a>
                  </li>
                  <li>
                    <a href="/#control" className={link}>
                      {t("landing.nav.safety")}
                    </a>
                  </li>
                  <li>
                    <a href="/#questions" className={link}>
                      {t("landing.nav.questions")}
                    </a>
                  </li>
                  {employerEnabled && (
                    <li>
                      <Link to="/employers" className={link}>
                        {t("employer.landing.nav")}
                      </Link>
                    </li>
                  )}
                </ul>
              )}
            </nav>
            <nav aria-labelledby="footer-help">
              <h2 id="footer-help" className={heading}>
                {t("landing.footer.help")}
              </h2>
              <ul className="mt-3">
                <li>
                  <a href={supportLink} target="_blank" rel="noopener noreferrer" className={link}>
                    {config.supportTelegram ? t("landing.footer.support") : t("candidateRules.contactPending")}
                  </a>
                </li>
                <li>
                  <a href={supportLink} target="_blank" rel="noopener noreferrer" className={link}>
                    {config.supportTelegram ? t("landing.footer.report") : t("candidateRules.contactPending")}
                  </a>
                </li>
              </ul>
            </nav>
            <nav aria-labelledby="footer-legal">
              <h2 id="footer-legal" className={heading}>
                {t("landing.footer.legal")}
              </h2>
              <ul className="mt-3">
                <li>
                  <Link to="/privacy" className={link}>
                    {t("landing.footer.privacy")}
                  </Link>
                </li>
                <li>
                  <Link to="/terms" className={link}>
                    {t("landing.footer.terms")}
                  </Link>
                </li>
              </ul>
            </nav>
          </div>
        </div>
        <div className="mt-14 flex flex-col-reverse gap-4 text-sm text-on-night-3 sm:flex-row sm:items-center sm:justify-between">
          <span>{t("landing.footer.copyright", { year: String(new Date().getFullYear()), app: config.appName })}</span>
          <LanguageSwitch tone="night" className="-ml-1.5" />
        </div>
      </div>
    </footer>
  );
}
