import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Dialog } from "radix-ui";
import type { ReactNode } from "react";
import { api, unwrap } from "@/api/client";
import type { PublicJob } from "@/api/types";
import { buttonClass } from "@/components/buttonStyles";
import { CompanyTile } from "@/components/CompanyTile";
import { Icon } from "@/components/Icon";
import { formatSalary, placeLine } from "@/features/jobs/format";
import { pageGutter } from "@/features/layout/TopBar";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/cn";
import { formatDate } from "@/lib/dates";
import { sectionTitle } from "./shared";
import { retryDatabaseWake } from "./queries";

function JobCard({ job }: { job: PublicJob }) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const salary = formatSalary(job, i18n);
  const company = job.company || t("publicJobs.companyUnknown");
  const place = placeLine(job, t) || t("publicJobs.locationUnknown");
  return (
    <SignInGate job={job}>
      <article className="group relative flex h-full min-w-0 flex-col rounded-card bg-surface p-6 transition-[background-color,box-shadow] duration-300 hover:bg-white hover:shadow-soft sm:p-7">
        <div className="flex items-start justify-between gap-3">
          <CompanyTile company={job.company?.replace(/^[^\p{L}\p{N}]+/u, "") ?? null} title={job.title.replace(/^[^\p{L}\p{N}]+/u, "")} />
        </div>
        <p className="mt-6 truncate text-sm text-ink-3">{company}</p>
        <h3 className="mt-2 text-xl leading-snug font-semibold tracking-[-0.025em] text-ink">
          <Dialog.Trigger asChild>
            <button
              type="button"
              className="cursor-pointer text-left break-words after:absolute after:inset-0 after:rounded-card focus:outline-none focus-visible:after:ring-3 focus-visible:after:ring-ink focus-visible:after:ring-offset-4 focus-visible:after:ring-offset-canvas"
            >
              {job.title}
            </button>
          </Dialog.Trigger>
        </h3>
        <p className="mt-3 text-sm leading-relaxed text-ink-3">{place}</p>
        <div className="mt-auto pt-7">
          <p className={cn("text-base font-semibold", salary ? "text-ink" : "font-normal text-ink-3")}>
            {salary?.amount ?? t("publicJobs.salaryUnknown")}
          </p>
          {salary && (
            <p className="mt-1 text-xs text-ink-3">
              {[salary.period, job.salaryGross === null ? null : t(job.salaryGross ? "money.beforeTax" : "money.afterTax")]
                .filter(Boolean)
                .join(" · ")}
            </p>
          )}
          <div className="mt-5 flex items-center justify-between gap-3 text-xs text-ink-3">
            <time dateTime={job.firstSeenAt}>
              {t("publicJobs.added", { date: formatDate(job.firstSeenAt, locale, { day: "numeric", month: "short" }) })}
            </time>
            <span
              aria-hidden="true"
              className="flex size-8 shrink-0 items-center justify-center rounded-full bg-canvas text-ink transition-colors group-hover:bg-lime"
            >
              <Icon name="arrowRight" />
            </span>
          </div>
        </div>
      </article>
    </SignInGate>
  );
}

function SignInGate({ job, children }: { job?: PublicJob; children: ReactNode }) {
  const { t } = useI18n();
  const next = job ? `/jobs/${job.id}` : "/jobs?tab=explore";
  return (
    <Dialog.Root>
      {children}
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-ink/60 backdrop-blur-sm" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-card bg-surface p-6 shadow-menu sm:p-9">
          <div className="flex items-center justify-between gap-4">
            <span aria-hidden="true" className="flex size-11 items-center justify-center rounded-full bg-lime text-ink">
              <Icon name="briefcase" size={20} />
            </span>
            <Dialog.Close
              className="flex size-11 cursor-pointer items-center justify-center rounded-full text-ink-3 hover:bg-canvas"
              aria-label={t("publicJobs.close")}
            >
              <Icon name="close" size={20} />
            </Dialog.Close>
          </div>
          <Dialog.Title className="mt-7 font-display text-2xl leading-tight font-medium tracking-[-0.04em] sm:text-3xl">
            {t(job ? "publicJobs.gateTitle" : "publicJobs.browseTitle")}
          </Dialog.Title>
          <Dialog.Description className="mt-4 leading-relaxed text-ink-2">
            {t(job ? "publicJobs.gateLead" : "publicJobs.browseLead")}
          </Dialog.Description>
          {job ? (
            <div className="my-7 rounded-panel bg-canvas p-5">
              <p className="text-sm text-ink-3">{job.company || t("publicJobs.companyUnknown")}</p>
              <p className="mt-1 font-semibold break-words">{job.title}</p>
              <p className="mt-2 text-sm text-ink-2">{placeLine(job, t) || t("publicJobs.locationUnknown")}</p>
            </div>
          ) : (
            <ul className="my-7 space-y-3 rounded-panel bg-canvas p-5">
              {(["benefitSearch", "benefitSave", "benefitTrack"] as const).map((key) => (
                <li key={key} className="flex items-center gap-3 text-sm text-ink-2">
                  <Icon name="check" className="shrink-0" />
                  {t(`publicJobs.${key}`)}
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-col gap-3">
            <Dialog.Close asChild>
              <Link
                to="/signup"
                search={{ next }}
                className={cn(buttonClass({ size: "lg" }), "h-auto! min-h-13.5 text-center whitespace-normal!")}
              >
                {t("publicJobs.signup")}
                <Icon name="arrowRight" />
              </Link>
            </Dialog.Close>
            <Dialog.Close asChild>
              <Link to="/login" search={{ next }} className={buttonClass({ variant: "quiet", size: "lg" })}>
                {t("publicJobs.login")}
              </Link>
            </Dialog.Close>
          </div>
          {job && <p className="mt-5 text-center text-xs leading-relaxed text-ink-3">{t("publicJobs.gateNote")}</p>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function PublicJobs() {
  const { t } = useI18n();
  const jobs = useQuery({
    queryKey: ["public-jobs"],
    queryFn: async ({ signal }) => {
      const controller = new AbortController();
      const abort = () => controller.abort();
      if (signal.aborted) abort();
      signal.addEventListener("abort", abort, { once: true });
      const timeout = window.setTimeout(abort, 6000);
      try {
        return await unwrap(api.GET("/api/v1/public/jobs", { signal: controller.signal }));
      } finally {
        window.clearTimeout(timeout);
        signal.removeEventListener("abort", abort);
      }
    },
    staleTime: 60_000,
    retry: retryDatabaseWake,
    retryDelay: 1000,
    refetchOnWindowFocus: false,
  });
  return (
    <section
      id="opportunities"
      aria-labelledby="opportunities-title"
      className={cn("mx-auto max-w-[90rem] scroll-mt-8 pt-20 lg:pt-28", pageGutter)}
    >
      <div className="grid items-end gap-5 lg:grid-cols-[1.1fr_0.9fr] lg:gap-20">
        <div>
          <p className="mb-4 flex items-center gap-2.5 text-sm font-medium text-ink-3">
            <span aria-hidden="true" className="size-2 rounded-full bg-ink" />
            {t("publicJobs.eyebrow")}
          </p>
          <h2 id="opportunities-title" className={cn(sectionTitle, "max-w-2xl")}>
            {t("publicJobs.title")}
          </h2>
        </div>
        <p className="max-w-lg text-lg leading-relaxed text-ink-2">{t("publicJobs.lead")}</p>
      </div>
      <div className="mt-9 lg:mt-12" aria-busy={jobs.isPending}>
        {jobs.data?.items.length ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {jobs.data.items.map((job) => (
              <JobCard key={job.id} job={job} />
            ))}
          </div>
        ) : jobs.isPending ? (
          <div role="status" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <span className="sr-only">{t("publicJobs.loading")}</span>
            {[0, 1, 2].map((n) => (
              <div key={n} aria-hidden="true" className="h-72 animate-pulse rounded-card bg-surface" />
            ))}
          </div>
        ) : (
          <div role="status" className="rounded-card bg-surface p-7 sm:p-10">
            <Icon name="briefcase" size={24} className="mb-5 text-ink-3" />
            <h3 className="text-xl font-semibold">{t(jobs.isError ? "publicJobs.unavailable" : "publicJobs.empty")}</h3>
            <p className="mt-3 max-w-xl leading-relaxed text-ink-2">
              {t(jobs.isError ? "publicJobs.unavailableLead" : "publicJobs.emptyLead")}
            </p>
            {jobs.isError && (
              <button
                type="button"
                onClick={() => void jobs.refetch()}
                className={cn(buttonClass({ variant: "secondary" }), "mt-5 bg-canvas")}
              >
                {t("publicJobs.retry")}
              </button>
            )}
          </div>
        )}
      </div>
      {!!jobs.data?.items.length && <p className="mt-5 text-xs leading-relaxed text-ink-3">{t("publicJobs.note")}</p>}
      <div className="mt-9 flex flex-col items-center gap-4 text-center lg:mt-12">
        <SignInGate>
          <Dialog.Trigger asChild>
            <button
              type="button"
              className={cn(buttonClass({ size: "lg" }), "h-auto! min-h-13.5 max-w-full px-8! text-center whitespace-normal!")}
            >
              {t("publicJobs.browse")}
              <Icon name="arrowRight" className="shrink-0" />
            </button>
          </Dialog.Trigger>
        </SignInGate>
        <p className="max-w-lg text-sm leading-relaxed text-ink-3">{t("publicJobs.browseHint")}</p>
      </div>
    </section>
  );
}
