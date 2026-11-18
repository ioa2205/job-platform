import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { User } from "@/api/types";
import { QueryState } from "@/components/States";
import { useLocaleSync } from "@/features/session/locale";
import { useI18n } from "@/i18n";
import { useDocumentTitle } from "@/lib/useDocumentTitle";
import { AdminShell } from "./AdminShell";
import { exportDaily } from "./export";
import { type Analytics, useAnalytics, useCosts, useSources, useSystem } from "./queries";
import type { AdminDays, AdminSearch, AdminTab } from "./search";
import { AiTab } from "./tabs/Ai";
import { CostsTab } from "./tabs/Costs";
import { EmployersTab } from "./tabs/Employers";
import { ModerationTab } from "./tabs/Moderation";
import { GrowthTab } from "./tabs/Growth";
import { MarketplaceTab } from "./tabs/Marketplace";
import { OperationsTab } from "./tabs/Operations";
import { OverviewTab } from "./tabs/Overview";
import { PeopleTab } from "./tabs/People";
import { SystemTab } from "./tabs/System";
import { TrafficTab } from "./tabs/Traffic";
import { useAdminFormats } from "./useAdminFormats";

export function AdminDashboard({
  user,
  search,
  onSearchChange,
}: {
  user: User;
  search?: AdminSearch;
  onSearchChange?: (patch: Partial<AdminSearch>) => void;
}) {
  const { t } = useI18n();
  const [localSearch, setLocalSearch] = useState<AdminSearch>({ tab: "overview", days: 30 });
  const current = search ?? localSearch;
  const setSearch = (patch: Partial<AdminSearch>) => {
    if (onSearchChange) {
      onSearchChange(patch);
    } else {
      setLocalSearch((prev) => ({ ...prev, ...patch }));
    }
  };

  const { tab, days } = current;
  const analyticsQuery = useAnalytics(days);
  const costsQuery = useCosts(days);
  const sourcesQuery = useSources();
  const systemQuery = useSystem();
  const client = useQueryClient();

  useLocaleSync(user);
  useDocumentTitle(t("admin.admin"));

  const timezone = analyticsQuery.data?.timezone ?? systemQuery.data?.config.timezone ?? "Asia/Tashkent";
  const isFetching = analyticsQuery.isFetching || costsQuery.isFetching || sourcesQuery.isFetching || systemQuery.isFetching;

  const setTab = (next: AdminTab) => setSearch({ tab: next });
  const setDays = (next: AdminDays) => setSearch({ days: next });

  return (
    <AdminShell
      user={user}
      tab={tab}
      days={days}
      isFetching={isFetching}
      onTabChange={setTab}
      onDaysChange={setDays}
      onRefresh={() => void client.invalidateQueries({ queryKey: ["admin"] })}
    >
      <div className="space-y-6">
        {analyticsQuery.data && <AnalyticsMetaBar data={analyticsQuery.data} tab={tab} />}

        {tab === "people" && <PeopleTab timezone={timezone} />}
        {tab === "employers" && <EmployersTab timezone={timezone} days={days} />}
        {tab === "moderation" && <ModerationTab timezone={timezone} />}
        {tab === "costs" && <CostsTab days={days} timezone={timezone} />}
        {tab === "growth" && <GrowthTab days={days} timezone={timezone} onboarding={analyticsQuery.data?.onboarding} />}
        {tab === "marketplace" && <MarketplaceTab days={days} timezone={timezone} />}
        {tab === "system" && <SystemTab timezone={timezone} storage={costsQuery.data?.storage} />}

        {(tab === "overview" || tab === "traffic" || tab === "ai" || tab === "operations") && (
          <QueryState query={analyticsQuery}>
            {(data) => (
              <>
                {tab === "overview" && (
                  <OverviewTab
                    data={data}
                    costs={costsQuery.data}
                    sources={sourcesQuery.data}
                    system={systemQuery.data}
                    onNavigateTab={setTab}
                  />
                )}
                {tab === "traffic" && <TrafficTab data={data} days={days} />}
                {tab === "ai" && <AiTab data={data} days={days} />}
                {tab === "operations" && <OperationsTab data={data} system={systemQuery.data} />}
              </>
            )}
          </QueryState>
        )}
      </div>
    </AdminShell>
  );
}

function AnalyticsMetaBar({ data, tab }: { data: Analytics; tab: AdminTab }) {
  const { t, date } = useAdminFormats(data.timezone);
  // Only the tabs drawn from this report show its time and export; the others load their own data.
  if (tab !== "overview" && tab !== "traffic" && tab !== "ai") return null;

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-ink-3">
      <p>
        {t("admin.updated", { time: date(data.generatedAt, true) })} · {t("admin.timezone", { zone: data.timezone })}
      </p>
      <button
        type="button"
        onClick={() => exportDaily(data)}
        className="cursor-pointer rounded-full px-2 py-2 font-medium text-ink-2 underline decoration-ink/20 underline-offset-4"
      >
        {t("admin.export")}
      </button>
    </div>
  );
}
