import { createFileRoute, Link } from "@tanstack/react-router";
import { Button } from "@/components/Button";
import { EmptyState, QueryState, Skeleton } from "@/components/States";
import { feedTab, feedTabs } from "@/features/jobs/format";
import { JobCard } from "@/features/jobs/JobCard";
import { useFeed } from "@/features/jobs/queries";
import { RulesPanel } from "@/features/jobs/RulesPanel";
import { useToday } from "@/features/onboarding/queries";
import { useI18n } from "@/i18n";
import { errorMessage } from "@/lib/errorMessage";
import { useDocumentTitle } from "@/lib/useDocumentTitle";
import { useNow } from "@/lib/useNow";

export const Route = createFileRoute("/_app/jobs")({
  validateSearch: (search: Record<string, unknown>) => ({ tab: feedTab(search.tab) }),
  component: Page,
});

function Page() {
  const i18n = useI18n();
  const { t } = i18n;
  const { tab } = Route.useSearch();
  const feed = useFeed(tab);
  const today = useToday().data;
  const now = useNow(60_000);
  useDocumentTitle(t("nav.jobs"));
  const counts = feed.data?.pages[0]?.counts;
  const prepared = new Map(today?.prepared.map((p) => [p.vacancy.id, p.applicationId]));
  return (
    <div className="grid min-w-0 gap-12 pt-3 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-12 xl:gap-18">
      <div className="min-w-0">
        <h1 className="font-display text-display-md font-medium lg:text-display-lg">
          {counts ? (counts.new ? t("jobs.title", { count: counts.new }) : t("jobs.zeroTitle")) : t("nav.jobs")}
        </h1>
        {today && (
          <p className="mt-4 text-lg leading-relaxed text-ink-2">
            {t("jobs.lead", { vacancies: today.overnight.newVacancies })}
            {today.prepared.length > 0 && ` ${t("jobs.prepared", { count: today.prepared.length })}`}
          </p>
        )}
        <nav aria-label={t("nav.jobs")} className="mt-7 mb-8 flex gap-2 overflow-x-auto pb-2">
          {feedTabs.map((value) => (
            <Link
              key={value}
              to="/jobs"
              search={{ tab: value }}
              aria-current={value === tab ? "page" : undefined}
              className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full px-5 py-3 text-[0.9375rem] font-semibold ${value === tab ? "bg-ink text-white" : "text-ink-2 hover:bg-surface"}`}
            >
              {t(`jobs.tabs.${value}`)}
              {counts && (
                <span className={value === tab ? "text-lime tabular-nums" : "text-ink-3 tabular-nums"}>
                  {i18n.formatNumber(counts[value])}
                </span>
              )}
            </Link>
          ))}
        </nav>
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
              title={t(`jobs.empty.${tab}`)}
              body={tab === "new" ? t("jobs.empty.newBody") : tab === "saved" ? t("jobs.empty.savedBody") : undefined}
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
                          <JobCard
                            key={item.match.id}
                            item={item}
                            tab={tab}
                            now={now}
                            preparedApplicationId={prepared.get(item.vacancy.id)}
                          />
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
      </div>
      <RulesPanel today={today} />
    </div>
  );
}
