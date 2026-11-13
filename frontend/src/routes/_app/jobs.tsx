import { createFileRoute, Link } from "@tanstack/react-router";
import { Button } from "@/components/Button";
import { EmptyState, QueryState, Skeleton } from "@/components/States";
import { feedTabs } from "@/features/jobs/format";
import { saveLastJobSearch, validateJobSearch } from "@/features/jobs/search";
import { DiscoveryControls, JobComparison, SavedSearches } from "@/features/jobs/DiscoveryControls";
import { JobCard } from "@/features/jobs/JobCard";
import { CatalogueUpdates } from "@/features/jobs/CatalogueUpdates";
import { useFeed } from "@/features/jobs/queries";
import { RulesPanel } from "@/features/jobs/RulesPanel";
import { useToday } from "@/features/onboarding/queries";
import { useI18n } from "@/i18n";
import { errorMessage } from "@/lib/errorMessage";
import { useDocumentTitle } from "@/lib/useDocumentTitle";
import { useNow } from "@/lib/useNow";
import { useEffect } from "react";
import { featureEvent } from "@/features/admin/featureEvents";

export const Route = createFileRoute("/_app/jobs")({
  validateSearch: validateJobSearch,
  component: Page,
});

function Page() {
  const i18n = useI18n();
  const { t } = i18n;
  const search = Route.useSearch();
  const { tab } = search;
  const feed = useFeed(tab, search);
  const today = useToday().data;
  const now = useNow(60_000);
  useDocumentTitle(t("nav.jobs"));
  const counts = feed.data?.pages[0]?.counts;
  const hasResults = (feed.data?.pages[0]?.items.length ?? 0) > 0;
  const hasEvidence = feed.data?.pages[0]?.items.some((i) => i.match.assessment?.confidence !== "limited" && !!i.match.assessment) ?? false;
  useEffect(() => {
    saveLastJobSearch(search);
  }, [search]);
  useEffect(() => {
    if (hasResults && tab === "new") featureEvent("shortlist_viewed", { hasEvidence });
  }, [hasResults, hasEvidence, tab]);
  const prepared = new Map(today?.prepared.map((p) => [p.vacancy.id, p.applicationId]));
  return (
    <div className="grid min-w-0 gap-12 pt-3 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-12 xl:gap-18">
      <div className="min-w-0">
        <h1 className="font-display text-display-md font-medium lg:text-display-lg">{t("nav.jobs")}</h1>
        {today && (
          <p className="mt-3 text-base leading-relaxed text-ink-2 sm:text-lg">
            {t("jobs.lead", { vacancies: today.overnight.newVacancies })}
            {today.prepared.length > 0 && ` ${t("jobs.prepared", { count: today.prepared.length })}`}
          </p>
        )}
        <DiscoveryControls search={search} />
        {feed.data?.pages[0]?.broadened && <p className="mt-3 text-sm text-ink-3">{t("candidate.broadened")}</p>}
        <JobComparison search={search} />
        <nav aria-label={t("nav.jobs")} className="mt-5 mb-5 flex max-w-full [scrollbar-width:none] gap-2 overflow-x-auto pb-2">
          {feedTabs.map((value) => (
            <Link
              key={value}
              to="/jobs"
              search={{ ...search, tab: value }}
              aria-current={value === tab ? "page" : undefined}
              className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full px-5 py-3 text-[0.9375rem] font-semibold ${value === tab ? "bg-ink text-white" : "text-ink-2 hover:bg-surface"}`}
            >
              {value === "explore" ? t("candidate.explore") : t(`jobs.tabs.${value}`)}
              {counts && (
                <span className={value === tab ? "text-lime tabular-nums" : "text-ink-3 tabular-nums"}>
                  {i18n.formatNumber(counts[value])}
                </span>
              )}
            </Link>
          ))}
        </nav>
        <CatalogueUpdates initial={feed.data?.pages[0]?.refresh} />
        <QueryState
          query={feed}
          loading={
            <div className="space-y-3">
              <Skeleton className="h-52" />
              <Skeleton className="h-52" />
            </div>
          }
          isEmpty={(data) => data.pages.every((page) => page.items.length === 0)}
          empty={
            <EmptyState
              title={tab === "explore" ? t("candidate.explore") : t(`jobs.empty.${tab}`)}
              body={
                tab === "new" || tab === "explore"
                  ? t(
                      `candidate.${feed.data?.pages[0]?.state === "no_catalogue" ? "no_catalogue" : feed.data?.pages[0]?.state === "restricted" ? "restricted" : "searching"}`,
                    )
                  : tab === "saved"
                    ? t("jobs.empty.savedBody")
                    : undefined
              }
              action={
                tab === "new" ? (
                  <Link to="/jobs" search={{ tab }} hash="add" className="inline-flex min-h-11 items-center font-semibold">
                    {t("jobs.add.title")}
                  </Link>
                ) : undefined
              }
            />
          }
        >
          {(data) => {
            const items = data.pages.flatMap((page) => page.items);
            const groups =
              tab === "new"
                ? [
                    { key: "ready" as const, items: items.filter((item) => prepared.has(item.vacancy.id)) },
                    { key: "worth" as const, items: items.filter((item) => !prepared.has(item.vacancy.id)) },
                  ]
                : [{ key: null, items }];
            return (
              <>
                {groups
                  .filter((group) => group.items.length > 0)
                  .map((group) => (
                    <section key={group.key ?? tab} className="mb-9">
                      {group.key && <h2 className="mb-3 text-[0.9375rem] font-semibold text-ink-3">{t(`jobs.${group.key}`)}</h2>}
                      <div className="space-y-3">
                        {group.items.map((item) => (
                          <div key={item.match.id}>
                            <Link
                              to="/jobs"
                              search={{
                                ...search,
                                compare: (() => {
                                  const ids = search.compare?.split(",") ?? [];
                                  return (
                                    ids.includes(item.vacancy.id)
                                      ? ids.filter((id) => id !== item.vacancy.id)
                                      : [...ids.slice(0, 2), item.vacancy.id]
                                  ).join(",");
                                })(),
                              }}
                              className="mb-2 inline-flex min-h-11 items-center gap-2 text-sm font-semibold underline"
                              aria-label={`${t("candidate.compare")}: ${item.vacancy.title}`}
                            >
                              {t(search.compare?.split(",").includes(item.vacancy.id) ? "candidate.selected" : "candidate.compare")}
                            </Link>
                            <JobCard
                              item={item}
                              tab={tab}
                              search={search}
                              now={now}
                              preparedApplicationId={prepared.get(item.vacancy.id)}
                            />
                          </div>
                        ))}
                      </div>
                    </section>
                  ))}
                {feed.isFetchNextPageError && (
                  <p role="alert" className="mb-3 text-danger">
                    {errorMessage(i18n, feed.error)}
                  </p>
                )}
                {feed.hasNextPage && (
                  <Button variant="secondary" busy={feed.isFetchingNextPage} onClick={() => void feed.fetchNextPage()}>
                    {t("jobs.more")}
                  </Button>
                )}
              </>
            );
          }}
        </QueryState>
        <SavedSearches search={search} />
      </div>
      <RulesPanel today={today} />
    </div>
  );
}
