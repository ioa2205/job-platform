import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { Button } from "@/components/Button";
import { buttonClass } from "@/components/buttonStyles";
import { rowName } from "@/features/employer/added";
import { Icon } from "@/components/Icon";
import { EmptyState, QueryState, Skeleton } from "@/components/States";
import { RejectDialog } from "@/features/employer/RejectDialog";
import { overviewQueryOptions, useChangeStage, type Overview as OverviewData, type SubmissionRow } from "@/features/employer/submissions";
import { useWorkspace } from "@/features/employer/workspace";
import type { CompanySummary } from "@/features/employer/types";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { formatDay, formatTime } from "@/lib/dates";
import { errorMessage } from "@/lib/errorMessage";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

/**
 * Overview (like Today, D09-v2): a headline that states the day, the assistant's note, the stack of new applicants one
 * decision at a time, and the dark horizon band with the next interview and the last 7 days.
 */
export const Route = createFileRoute("/employer/")({ component: Overview });

/** The oldest new applicant on top; Shortlist, Not a fit or Open. */
function Stack({ companyId, rows, readOnly }: { companyId: string; rows: SubmissionRow[]; readOnly: boolean }) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const change = useChangeStage(companyId);
  const [rejecting, setRejecting] = useState(false);
  const top = rows[0];
  if (!top) return <EmptyState title={t("employer.overview.stackEmpty")} />;
  return (
    <div>
      <h2 className="mb-4 text-[0.9375rem] font-semibold text-ink-3">{t("employer.overview.stackTitle")}</h2>
      <div className="relative">
        {rows.length > 1 && <div aria-hidden="true" className="absolute inset-x-4 -bottom-2 h-full rounded-card bg-surface/60" />}
        <article className="relative rounded-card bg-surface p-6 shadow-menu sm:p-7">
          <p className="text-sm wrap-break-word text-ink-3">
            {top.title} · {t("employer.applicants.applied", { day: formatDay(top.deliveredAt, locale) })}
          </p>
          <h3 className="mt-2 text-2xl font-semibold wrap-anywhere">{rowName(top, i18n)}</h3>
          {top.headline && <p className="mt-1 wrap-break-word text-ink-2">{top.headline}</p>}
          <p className="mt-4 flex items-center gap-2 text-[0.9375rem] text-ink-2">
            <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-lime" />
            {top.skillsListed
              ? t("employer.applicants.mentions", { mentioned: top.skillsMentioned, listed: top.skillsListed })
              : t("employer.applicants.noSkills")}
          </p>
          <div className="mt-6 flex flex-wrap gap-2">
            {!readOnly && (
              <>
                <Button
                  busy={change.isPending && change.variables?.stage === "shortlisted"}
                  disabled={change.isPending}
                  onClick={() =>
                    change.mutate(
                      { submissionId: top.id, stage: "shortlisted" },
                      {
                        onSuccess: () =>
                          announce(t("employer.applicants.detail.saved", { stage: t("employer.applicants.stage.shortlisted") })),
                      },
                    )
                  }
                >
                  {t("employer.overview.shortlist")}
                </Button>
                <Button
                  variant="secondary"
                  className="bg-canvas"
                  disabled={change.isPending}
                  onClick={() => {
                    change.reset();
                    setRejecting(true);
                  }}
                >
                  {t("employer.overview.notFit")}
                </Button>
              </>
            )}
            <Link to="/employer/applicants/$submissionId" params={{ submissionId: top.id }} className={buttonClass({ variant: "quiet" })}>
              {t("employer.overview.open")}
              <Icon name="arrowRight" aria-hidden="true" />
            </Link>
          </div>
          {change.error && !rejecting && (
            <p role="alert" className="mt-3 text-sm text-danger">
              {errorMessage(i18n, change.error)}
            </p>
          )}
        </article>
      </div>
      <Link
        to="/employer/applicants"
        search={{ stage: "new" }}
        className="mt-6 inline-flex min-h-11 items-center gap-2 font-semibold text-ink-2 hover:text-ink"
      >
        {t("employer.overview.stackMore")}
        <Icon name="arrowRight" aria-hidden="true" />
      </Link>
      <RejectDialog
        open={rejecting}
        onOpenChange={setRejecting}
        name={top.fullName}
        busy={change.isPending}
        error={change.error}
        onConfirm={(reason) =>
          change.mutate(
            { submissionId: top.id, stage: "rejected", rejectionReason: reason },
            {
              onSuccess: () => {
                setRejecting(false);
                announce(t("employer.applicants.detail.saved", { stage: t("employer.applicants.stage.rejected") }));
              },
            },
          )
        }
      />
    </div>
  );
}

function HorizonBand({ data }: { data: OverviewData }) {
  const { t, formatNumber, locale } = useI18n();
  const next = data.nextInterview;
  const steps = [
    ["suggestedTo", data.funnel7d.suggestedTo],
    ["applied", data.funnel7d.applied],
    ["shortlisted", data.funnel7d.shortlisted],
    ["interviews", data.funnel7d.interviews],
  ] as const;
  return (
    <section className="on-night mt-12 grid gap-10 rounded-horizon bg-night px-6 py-9 text-on-night sm:px-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:gap-14 lg:px-14 lg:py-12">
      <div className="self-center">
        <h2 className="text-[0.9375rem] text-on-night-2">{t("employer.overview.nextInterview")}</h2>
        {next ? (
          <Link
            to="/employer/applicants/$submissionId"
            params={{ submissionId: next.submissionId }}
            className="mt-3 block rounded-panel focus-visible:shadow-[0_0_0_3px_var(--d09-lime)]"
          >
            <span className="block font-display text-[2rem] leading-tight text-apricot">
              {t("employer.invites.next", { day: formatDay(next.startsAt, locale), time: formatTime(next.startsAt, locale) })}
            </span>
            <span className="mt-1 block wrap-break-word text-on-night-2">
              {next.fullName ? t("employer.invites.nextWith", { name: next.fullName }) : t("employer.invites.nextSomeone")}
            </span>
          </Link>
        ) : (
          <p className="mt-3 text-lg font-semibold text-on-night-2">{t("employer.overview.noInterview")}</p>
        )}
        <p className="mt-4 text-sm text-on-night-2">
          {t("employer.overview.postingsLine", {
            live: formatNumber(data.postings.live),
            pending: formatNumber(data.postings.pending),
            expiring: formatNumber(data.postings.expiringSoon),
          })}
        </p>
      </div>
      <div>
        <h2 className="text-[0.9375rem] text-on-night-2">{t("employer.overview.week")}</h2>
        <ol className="mt-5 grid grid-cols-2 gap-x-4 gap-y-6 sm:flex sm:items-center sm:justify-start sm:gap-5">
          {steps.map(([key, value], index) => (
            <li key={key} className="flex items-center gap-4 sm:gap-5">
              {index > 0 && <Icon name="arrowRight" aria-hidden="true" className="hidden shrink-0 text-on-night-3 sm:block" />}
              <div>
                <p className={`font-display text-[2.5rem] leading-tight tabular-nums ${key === "interviews" ? "text-apricot" : ""}`}>
                  {/* Below 10 the number is hidden (principle 7). */}
                  {value === null ? <span className="text-[1.5rem]">{t("employer.vacancy.under10")}</span> : formatNumber(value)}
                </p>
                <p className="mt-1 text-sm text-on-night-2">{t(`employer.overview.funnel.${key}`)}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function Day({ company, data }: { company: CompanySummary; data: OverviewData }) {
  const { t } = useI18n();
  return (
    <>
      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,28rem)] lg:gap-14">
        <div className="min-w-0">
          <h1 className="font-display text-display-md font-medium wrap-anywhere lg:text-display-lg">
            {data.newApplicants ? t("employer.overview.headline", { count: data.newApplicants }) : t("employer.overview.headlineNone")}{" "}
            {data.waiting > 0 && <span className="text-apricot-deep">{t("employer.overview.waitingLine", { count: data.waiting })}</span>}
          </h1>
          <p className="mt-6 flex max-w-xl gap-3 text-lg leading-relaxed text-ink-2">
            <span aria-hidden="true" className="mt-2.5 size-2 shrink-0 rounded-full bg-lime" />
            {data.newApplicants ? t("employer.overview.noteNew") : t("employer.overview.noteQuiet")}
          </p>
          {!company.suspended && (
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to="/employer/vacancies/new" className={buttonClass({ size: "lg" }) + " whitespace-normal"}>
                {t("employer.vacancies.post")}
              </Link>
              <Link to="/employer/company" className={buttonClass({ variant: "secondary", size: "lg" }) + " whitespace-normal"}>
                {t("employer.overview.profile")}
              </Link>
            </div>
          )}
        </div>
        <div className="min-w-0">
          {data.newApplicants || data.funnel7d.applied ? (
            <Stack companyId={company.id} rows={data.stack} readOnly={company.suspended} />
          ) : (
            <EmptyState title={t("employer.overview.empty")} body={t("employer.overview.emptyBody")} />
          )}
        </div>
      </div>
      <HorizonBand data={data} />
    </>
  );
}

function Overview() {
  const { t } = useI18n();
  const { selected } = useWorkspace();
  useDocumentTitle(t("employer.nav.overview"));
  const overview = useQuery({ ...overviewQueryOptions(selected?.id ?? ""), enabled: !!selected });
  if (!selected) return null;
  return (
    <div className="pt-2 lg:pt-6">
      <QueryState query={overview} loading={<Skeleton className="h-96" />}>
        {(data) => <Day company={selected} data={data} />}
      </QueryState>
    </div>
  );
}
