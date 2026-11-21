import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { isApiError } from "@/api/errors";
import type { PublicCompany } from "@/api/types";
import { buttonClass } from "@/components/buttonStyles";
import { Icon } from "@/components/Icon";
import { QueryState, Skeleton } from "@/components/States";
import { Wordmark } from "@/components/Wordmark";
import { apiImageUrl } from "@/features/employer/brand";
import { telegramUrl, websiteUrl } from "@/features/jobs/company-links";
import { formatSalary, workFormat } from "@/features/jobs/format";
import { LandingFooter } from "@/features/landing/Closing";
import { LanguageSwitch } from "@/features/landing/shared";
import { LanguageMenu } from "@/features/layout/LanguageMenu";
import { pageGutter } from "@/features/layout/TopBar";
import { useMe } from "@/features/session/queries";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/cn";
import { config } from "@/lib/config";
import { formatDate } from "@/lib/dates";
import { useDocumentTitle } from "@/lib/useDocumentTitle";
import { publicCompanyQueryOptions } from "./queries";

/**
 * `/c/$slug`: a verified company's public page (HIRING_PLAN.md H11), in the public vacancy page's night-to-morning
 * language: the logo and name with the verified mark, how it answers applicants, its live vacancies, what it says
 * about itself and its photos. Employer text is rendered as text; links are https only.
 */
export function PublicCompanyPage({ slug }: { slug: string }) {
  const { t } = useI18n();
  const signedIn = !!useMe().data;
  const query = useQuery(publicCompanyQueryOptions(slug));
  const company = query.data?.company;
  useDocumentTitle(company?.name ?? t("brand.page.eyebrow", { app: config.appName }));
  const missing = isApiError(query.error) && query.error.status === 404;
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
              <Link to="/login" className="inline-flex min-h-11 items-center px-2 text-[0.9375rem] font-semibold text-white">
                {t("landing.nav.logIn")}
              </Link>
            )}
          </div>
        </header>
        <div className={cn("mx-auto max-w-[90rem] pt-6 pb-12 lg:pt-12 lg:pb-16", pageGutter)}>
          {company ? (
            <Headline company={company} />
          ) : (
            <p className="text-sm font-semibold text-apricot">{t("brand.page.eyebrow", { app: config.appName })}</p>
          )}
        </div>
      </section>
      <main id="main" tabIndex={-1} className={cn("mx-auto w-full max-w-[90rem] flex-1 py-10 outline-none lg:py-16", pageGutter)}>
        {missing ? (
          <Missing />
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
            {(data) => <Body company={data.company} />}
          </QueryState>
        )}
      </main>
      <LandingFooter />
    </div>
  );
}

function Headline({ company: c }: { company: PublicCompany }) {
  const { t, locale } = useI18n();
  const app = config.appName;
  const kind = c.kind === "agency" || c.kind === "individual" ? t(`trust.card.kind.${c.kind}`) : null;
  const chips = [
    kind,
    c.industry,
    c.city,
    c.size && t("trust.card.size", { size: c.size }),
    t("brand.page.since", { app, date: formatDate(c.since, locale, { month: "long", year: "numeric" }) }),
  ].filter(Boolean);
  return (
    <div className="max-w-[52rem] animate-rise" data-testid="company-headline">
      <p className="text-sm font-semibold text-apricot">{t("brand.page.eyebrow", { app })}</p>
      <div className="mt-5 flex items-center gap-4 sm:gap-6">
        {c.logoUrl && (
          <img
            src={apiImageUrl(c.logoUrl)}
            alt={t("brand.images.logoAlt", { company: c.name })}
            width={96}
            height={96}
            className="size-16 shrink-0 rounded-tile bg-white object-contain p-1 sm:size-24"
          />
        )}
        <h1 className="min-w-0 font-display text-[clamp(1.75rem,8vw,2.5rem)] leading-[1.08] font-medium tracking-[-0.03em] wrap-break-word sm:text-[3rem] lg:text-[3.5rem]">
          {c.name}
        </h1>
      </div>
      {c.verifiedSince && (
        <p className="mt-5 inline-flex items-center gap-1.5 rounded-full bg-lime px-3 py-1 text-sm font-medium text-ink">
          <Icon name="check" size={14} />
          {t("brand.page.verifiedSince", { date: formatDate(c.verifiedSince, locale, { month: "long", year: "numeric" }) })}
        </p>
      )}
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

function Body({ company: c }: { company: PublicCompany }) {
  const i18n = useI18n();
  const { t } = i18n;
  const app = config.appName;
  const website = websiteUrl(c.website);
  const telegram = telegramUrl(c.telegram);
  return (
    <div className="space-y-10 lg:space-y-12">
      <div className="grid min-w-0 items-start gap-8 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:gap-12">
        <section aria-labelledby="company-vacancies" className="min-w-0 rounded-card bg-surface p-6 sm:p-8" data-testid="company-vacancies">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 id="company-vacancies" className="text-lg font-semibold">
              {t("brand.page.vacancies")}
            </h2>
            {c.vacancies.length > 0 && <p className="text-sm text-ink-3">{t("brand.page.vacancyCount", { count: c.vacancies.length })}</p>}
          </div>
          {c.vacancies.length ? (
            <ul className="mt-4 divide-y divide-canvas">
              {c.vacancies.map((v) => {
                const salary = formatSalary(v, i18n);
                const place = [v.city, workFormat(v.workFormat, t)].filter(Boolean).join(" · ");
                return (
                  <li key={v.id}>
                    <Link
                      to="/v/$vacancyId"
                      params={{ vacancyId: v.id }}
                      className="group flex min-h-11 items-center justify-between gap-4 py-4"
                    >
                      <span className="min-w-0">
                        <span className="block font-semibold wrap-break-word group-hover:underline">{v.title}</span>
                        <span className="mt-1 block text-sm text-ink-2">
                          {[
                            salary
                              ? [salary.amount, salary.period].filter(Boolean).join(" ")
                              : v.salaryNegotiable
                                ? t("brand.page.salaryNegotiable")
                                : null,
                            place,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </span>
                      <span className="sr-only">{t("brand.page.open")}</span>
                      <Icon name="external" size={18} className="shrink-0 text-ink-3" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="mt-4 rounded-panel bg-canvas p-4 text-[0.9375rem] text-ink-2">{t("brand.page.noVacancies")}</p>
          )}
        </section>
        <aside className="min-w-0 space-y-5 lg:sticky lg:top-8">
          {(c.answerRate !== null || c.replyDays !== null) && (
            <section className="space-y-2 rounded-card bg-lime-soft p-6 text-lime-ink sm:p-8" data-testid="company-trust">
              {c.answerRate !== null && (
                <p className="inline-flex items-center gap-2 font-semibold">
                  <Icon name="message" size={18} />
                  {t("brand.card.answerRate", { count: c.answerRate })}
                </p>
              )}
              {c.replyDays !== null && (
                <p className="text-[0.9375rem]">
                  {c.replyDays === 0 ? t("trust.card.replyFast") : t("trust.card.reply", { count: c.replyDays })}
                </p>
              )}
              {c.answerRate !== null && <p className="text-sm">{t("brand.card.answerRateNote", { app })}</p>}
            </section>
          )}
          <section aria-labelledby="company-about" className="rounded-card bg-surface p-6 sm:p-8">
            <h2 id="company-about" className="text-lg font-semibold">
              {t("brand.page.about")}
            </h2>
            {c.about && <p className="mt-4 leading-relaxed wrap-break-word whitespace-pre-line text-ink-2">{c.about}</p>}
            <div className="mt-4 rounded-panel bg-lime-soft p-4 text-lime-ink">
              <p className="inline-flex items-center gap-2 font-semibold">
                <Icon name="check" size={18} />
                {t("trust.card.verified")}
              </p>
              <p className="mt-1 text-[0.9375rem] leading-relaxed">{t("trust.card.verifiedBody", { app })}</p>
            </div>
            {(website || telegram) && (
              <div className="mt-4 flex flex-wrap gap-x-6 gap-y-1">
                {website && (
                  <a
                    href={website}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="inline-flex min-h-11 max-w-full items-center gap-2 font-semibold"
                  >
                    <span className="sr-only">{t("trust.card.website")}: </span>
                    <span className="truncate">{hostOf(website)}</span>
                    <Icon name="external" />
                  </a>
                )}
                {telegram && (
                  <a
                    href={telegram}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="inline-flex min-h-11 items-center gap-2 font-semibold"
                  >
                    <Icon name="telegram" />
                    <span className="sr-only">{t("trust.card.telegram")}: </span>
                    {c.telegram}
                  </a>
                )}
              </div>
            )}
          </section>
        </aside>
      </div>
      {c.photos.length > 0 && (
        <section aria-labelledby="company-photos">
          <h2 id="company-photos" className="text-lg font-semibold">
            {t("brand.page.photos")}
          </h2>
          <ul className="mt-4 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
            {c.photos.map((photo, index) => (
              <li key={photo.id} className="min-w-0">
                <img
                  src={apiImageUrl(photo.url)}
                  alt={t("brand.images.photoAlt", { n: index + 1, company: c.name })}
                  loading="lazy"
                  className="aspect-[4/3] w-full rounded-card bg-surface object-cover"
                />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/** A readable host for the link text: "oilamarket.uz", not the whole address. */
function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function Missing() {
  const { t } = useI18n();
  return (
    <section className="mx-auto max-w-2xl rounded-card bg-surface p-8 text-center sm:p-12">
      <h2 className="font-display text-display-sm font-medium">{t("brand.page.notFoundTitle")}</h2>
      <p className="mt-4 leading-relaxed text-ink-2">{t("brand.page.notFoundBody")}</p>
      <Link to="/" hash="opportunities" className={cn(buttonClass({ size: "lg" }), "mt-8 whitespace-normal")}>
        {t("brand.page.seeJobs")}
      </Link>
    </section>
  );
}
