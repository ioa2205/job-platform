import { useQuery } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { isApiError } from "@/api/errors";
import type { PublicVacancy } from "@/api/types";
import { buttonClass } from "@/components/buttonStyles";
import { Icon } from "@/components/Icon";
import { QueryState, Skeleton } from "@/components/States";
import { Wordmark } from "@/components/Wordmark";
import { CompanyCard } from "@/features/jobs/CompanyCard";
import { QuestionList } from "@/features/screening/QuestionList";
import { translated, translationFor } from "@/features/jobs/translation";
import { TranslationNote } from "@/features/jobs/TranslationNote";
import { formatSalary, salaryBasis, workFormat, workSchedule } from "@/features/jobs/format";
import { LandingFooter } from "@/features/landing/Closing";
import { LanguageSwitch } from "@/features/landing/shared";
import { LanguageMenu } from "@/features/layout/LanguageMenu";
import { pageGutter } from "@/features/layout/TopBar";
import { useMe } from "@/features/session/queries";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/cn";
import { config } from "@/lib/config";
import { useDocumentTitle } from "@/lib/useDocumentTitle";
import { applyPath, publicVacancyQueryOptions } from "./queries";

/**
 * `/v/$vacancyId`: an employer's vacancy for anyone with the link (EMPLOYER_ADMIN_PLAN.md M7), in the landing's
 * night-to-morning language. One action, "Apply with {app}". Closed and unknown links get their own calm states.
 */
export function PublicVacancyPage({ vacancyId }: { vacancyId: string }) {
  const { t } = useI18n();
  const signedIn = !!useMe().data;
  const query = useQuery(publicVacancyQueryOptions(vacancyId));
  // HIRING_PLAN.md H10: the vacancy in the reader's language, with "Show original" under the title.
  const { locale } = useI18n();
  const [original, setOriginal] = useState(false);
  const translation = query.data ? translationFor(query.data.vacancy, locale) : null;
  const vacancy = query.data && !original ? translated(query.data.vacancy, translation) : query.data?.vacancy;
  const note = (
    <TranslationNote tone="night" translation={translation} original={original} onToggle={() => setOriginal((o) => !o)} className="mt-3" />
  );
  useDocumentTitle(query.data?.vacancy.title ?? t("trust.publicPage.eyebrow", { app: config.appName }));
  const missing = isApiError(query.error) && (query.error.status === 404 || query.error.status === 410);
  return (
    <div className="flex min-h-dvh flex-col">
      <section className="on-night rounded-b-[2.5rem] bg-night text-white lg:rounded-b-[3.5rem]">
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
                search={{ next: applyPath(vacancyId) }}
                className="inline-flex min-h-11 items-center px-2 text-[0.9375rem] font-semibold text-white"
              >
                {t("landing.nav.logIn")}
              </Link>
            )}
          </div>
        </header>
        <div className={cn("mx-auto max-w-[90rem] pt-6 pb-12 lg:pt-12 lg:pb-16", pageGutter)}>
          {query.data ? (
            <Headline vacancy={vacancy!} note={note} />
          ) : (
            <p className="text-sm font-semibold text-apricot">{t("trust.publicPage.eyebrow", { app: config.appName })}</p>
          )}
        </div>
      </section>
      <main id="main" tabIndex={-1} className={cn("mx-auto w-full max-w-[90rem] flex-1 py-10 outline-none lg:py-16", pageGutter)}>
        {missing ? (
          <Missing closed={isApiError(query.error) && query.error.status === 410} />
        ) : (
          <QueryState
            query={query}
            loading={
              <div className="grid gap-8 lg:grid-cols-2">
                <Skeleton className="h-80" />
                <Skeleton className="h-64" />
              </div>
            }
          >
            {() => <Body vacancy={vacancy!} signedIn={signedIn} />}
          </QueryState>
        )}
      </main>
      <LandingFooter />
    </div>
  );
}

function Headline({ vacancy: v, note }: { vacancy: PublicVacancy; note: ReactNode }) {
  const i18n = useI18n();
  const { t } = i18n;
  const salary = formatSalary(v, i18n);
  const chips = [v.locationText || v.city, workFormat(v.workFormat, t), workSchedule(v.schedule, t)].filter(Boolean);
  return (
    <div className="max-w-[52rem] animate-rise">
      <p className="text-sm font-semibold text-apricot">{t("trust.publicPage.eyebrow", { app: config.appName })}</p>
      <p className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-lg font-semibold">
        <span className="min-w-0 wrap-break-word">{v.company.name}</span>
        {v.company.verified && (
          <span className="inline-flex items-center gap-1 rounded-full bg-lime px-2.5 py-0.5 text-sm font-medium text-ink">
            <Icon name="check" size={14} />
            {t("trust.card.verified")}
          </span>
        )}
      </p>
      <h1 className="mt-3 font-display text-[clamp(1.75rem,8vw,2.5rem)] leading-[1.08] font-medium tracking-[-0.03em] wrap-break-word sm:text-[3rem] lg:text-[3.5rem]">
        {v.title}
      </h1>
      {note}
      <div className="mt-5 flex flex-wrap items-baseline gap-x-3 gap-y-2">
        {salary && <p className="font-display text-display-sm font-medium tabular-nums">{salary.amount}</p>}
        <p className={salary ? "text-on-night-2" : "text-apricot"}>{salaryBasis({ ...v, salaryText: null }, t)}</p>
      </div>
      {chips.length > 0 && (
        <ul className="mt-6 flex flex-wrap gap-2">
          {chips.map((chip, index) => (
            <li key={index} className="rounded-full bg-night-raised px-4 py-2.5 text-sm font-medium text-on-night-2">
              {chip}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Body({ vacancy: v, signedIn }: { vacancy: PublicVacancy; signedIn: boolean }) {
  const { t } = useI18n();
  const app = config.appName;
  const next = applyPath(v.id);
  return (
    <div className="grid min-w-0 items-start gap-8 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:gap-12">
      <section className="min-w-0 rounded-card bg-surface p-6 sm:p-8">
        <h2 className="text-lg font-semibold">{t("trust.publicPage.about")}</h2>
        <p className="mt-4 text-[0.9375rem] leading-relaxed wrap-break-word whitespace-pre-line">{v.description}</p>
        {(["responsibilities", "requirements", "benefits"] as const).map(
          (key) =>
            v[key].length > 0 && (
              <div key={key} className="mt-6">
                <h3 className="font-semibold">{t(`jobs.${key}`)}</h3>
                <ul className="mt-2 list-disc space-y-2 pl-5 text-ink-2">
                  {v[key].map((value, index) => (
                    <li key={index} className="wrap-break-word">
                      {value}
                    </li>
                  ))}
                </ul>
              </div>
            ),
        )}
        {/* HIRING_PLAN.md H9: the employer's screening questions (the standard ones in the reader's language). */}
        <QuestionList
          questions={v.questions}
          heading="h3"
          title={t("screening.list.title")}
          lead={t("screening.list.publicLead")}
          className="mt-6"
        />
      </section>
      <aside className="min-w-0 space-y-5 lg:sticky lg:top-8">
        <section className="rounded-card bg-lime-soft p-6 sm:p-8">
          <p className="leading-relaxed text-lime-ink">
            {t(signedIn ? "trust.publicPage.signedInNote" : "trust.publicPage.applyNote", { app })}
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-3">
            {signedIn ? (
              <Link to="/jobs/$vacancyId" params={{ vacancyId: v.id }} className={cn(buttonClass({ size: "lg" }), "whitespace-normal")}>
                {t("trust.publicPage.apply", { app })}
              </Link>
            ) : (
              <>
                <Link to="/signup" search={{ next }} className={cn(buttonClass({ size: "lg" }), "whitespace-normal")}>
                  {t("trust.publicPage.apply", { app })}
                </Link>
                <Link
                  to="/login"
                  search={{ next }}
                  className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4"
                >
                  {t("trust.publicPage.logIn")}
                </Link>
              </>
            )}
          </div>
        </section>
        <CompanyCard card={v.company} />
      </aside>
    </div>
  );
}

function Missing({ closed }: { closed: boolean }) {
  const { t } = useI18n();
  return (
    <section className="mx-auto max-w-2xl rounded-card bg-surface p-8 text-center sm:p-12">
      <h2 className="font-display text-display-sm font-medium">
        {t(closed ? "trust.publicPage.closedTitle" : "trust.publicPage.notFoundTitle")}
      </h2>
      <p className="mt-4 leading-relaxed text-ink-2">{t(closed ? "trust.publicPage.closedBody" : "trust.publicPage.notFoundBody")}</p>
      <Link to="/" hash="opportunities" className={cn(buttonClass({ size: "lg" }), "mt-8 whitespace-normal")}>
        {t("trust.publicPage.seeJobs")}
      </Link>
    </section>
  );
}
