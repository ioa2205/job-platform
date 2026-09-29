import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import type { ApplicationList } from "@/api/types";
import { buttonClass } from "@/components/buttonStyles";
import { EmptyState, QueryState, Skeleton } from "@/components/States";
import { applicationsListOptions, offersOptions } from "@/features/applications/queries";
import { OfferComparison } from "@/features/applications/OfferCard";
import { funnel, nextFollowUpDate, trackerCounts, trackerRow } from "@/features/applications/status";
import { TrackerRow } from "@/features/applications/TrackerRow";
import { useAssistant } from "@/features/assistant/queries";
import { useI18n } from "@/i18n";
import { formatDay } from "@/lib/dates";
import { useDocumentTitle } from "@/lib/useDocumentTitle";
import { useNow } from "@/lib/useNow";
import { WeeklyReportCard } from "@/features/profile/WeeklyReport";

export const Route = createFileRoute("/_app/applications")({ component: Page });

function Page() {
  const { t } = useI18n();
  const applications = useQuery(applicationsListOptions);
  useDocumentTitle(t("nav.applications"));
  return (
    <QueryState
      query={applications}
      loading={
        <div className="space-y-4">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
      }
      isEmpty={(data) => data.items.length === 0}
      empty={
        <EmptyState
          title={t("applications.tracker.none")}
          body={t("applications.tracker.noneBody")}
          action={
            <Link to="/jobs" search={{ tab: "new" }} className={buttonClass()}>
              {t("applications.tracker.findJobs")}
            </Link>
          }
        />
      }
    >
      {(data) => <Tracker data={data} />}
    </QueryState>
  );
}

function Tracker({ data }: { data: ApplicationList }) {
  const { t, locale } = useI18n();
  const now = useNow(60_000);
  const undoMinutes = useAssistant().data?.limits.undoMinutes;
  const [showClosed, setShowClosed] = useState(false);
  const grouped = {
    needs: data.items.filter((item) => trackerRow(item, now).group === "needs"),
    waiting: data.items.filter((item) => trackerRow(item, now).group === "waiting"),
    closed: data.items.filter((item) => trackerRow(item, now).group === "closed"),
  };
  const counts = funnel(data.counts);
  const totals = trackerCounts(data.counts);
  const offers = useQuery({ ...offersOptions, enabled: data.items.some((item) => item.status === "offer") });
  const upcoming = data.items
    .filter((item) => item.status === "submitted" && item.submittedAt)
    .map((item) => ({ item, at: nextFollowUpDate(item.submittedAt!) }))
    .filter((entry) => Date.parse(entry.at) > now)
    .sort((a, b) => a.at.localeCompare(b.at))[0];
  const heading = totals.needs
    ? `${t("applications.tracker.needs", { count: totals.needs })} ${t("applications.tracker.waiting", { count: totals.waiting })}`
    : totals.waiting
      ? t("applications.tracker.waiting", { count: totals.waiting })
      : t("applications.tracker.nothing");
  return (
    <div className="pt-4">
      <header className="flex flex-col gap-7 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <h1 className="font-display text-display-md font-medium lg:text-display-lg">{heading}</h1>
          {upcoming && (
            <p className="mt-4 text-lg text-ink-2">
              {t("applications.tracker.followLead", {
                company: upcoming.item.vacancy.company ?? upcoming.item.vacancy.title,
                day: formatDay(upcoming.at, locale),
              })}
            </p>
          )}
        </div>
        <div className="flex gap-4 sm:gap-6">
          {(["sent", "replied", "interview", "offers"] as const).map((key) => (
            <div key={key}>
              <p className={`font-display text-[2.5rem] leading-none tabular-nums ${key === "interview" ? "text-apricot-deep" : ""}`}>
                {counts[key]}
              </p>
              <p className="mt-2 text-sm text-ink-3">{t(`applications.tracker.${key === "offers" ? "offer" : key}`)}</p>
            </div>
          ))}
        </div>
      </header>
      {(
        [
          ["needs", "needsSection"],
          ["waiting", "waitingSection"],
        ] as const
      ).map(
        ([group, label]) =>
          grouped[group].length > 0 && (
            <section key={group} className="mt-10">
              <h2 className="mb-3 text-[0.9375rem] font-semibold text-ink-3">{t(`applications.tracker.${label}`)}</h2>
              <div className="space-y-3">
                {grouped[group].map((item) => (
                  <TrackerRow key={item.id} item={item} now={now} undoMinutes={undoMinutes} />
                ))}
              </div>
            </section>
          ),
      )}
      {grouped.closed.length > 0 && (
        <section className="mt-8">
          <button
            type="button"
            className="min-h-11 text-sm font-semibold text-ink-3"
            aria-expanded={showClosed}
            onClick={() => setShowClosed(!showClosed)}
          >
            {t("applications.tracker.closed", { count: grouped.closed.length })}
          </button>
          {showClosed && (
            <div className="mt-3 space-y-3">
              {grouped.closed.map((item) => (
                <TrackerRow key={item.id} item={item} now={now} undoMinutes={undoMinutes} />
              ))}
            </div>
          )}
        </section>
      )}
      {offers.data && offers.data.items.length > 0 && (
        <section className="mt-10">
          <h2 className="mb-3 text-[0.9375rem] font-semibold text-ink-3">{t("applications.tracker.offers")}</h2>
          <div className="grid gap-3 lg:grid-cols-2">
            {offers.data.items.map((item) => (
              <div key={item.applicationId}>
                <p className="mb-2 font-semibold">
                  {item.title}
                  {item.company && ` · ${item.company}`}
                </p>
                <OfferComparison item={item} minimum={offers.data!.minimumMonthlyUzs} />
              </div>
            ))}
          </div>
        </section>
      )}
      <WeeklyReportCard applications={data.items} />
    </div>
  );
}
