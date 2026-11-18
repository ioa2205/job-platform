import { Icon } from "@/components/Icon";
import { Bars, Panel, SectionNote, Stat, Trend } from "../components";
import { computeDelta } from "../format";
import { staleDays } from "../sources";
import type { Analytics, CostsReport, SourcesReport, SystemReport } from "../queries";
import type { AdminTab } from "../search";
import { useAdminFormats } from "../useAdminFormats";

export function OverviewTab({
  data,
  costs,
  sources,
  system,
  onNavigateTab,
}: {
  data: Analytics;
  costs?: CostsReport;
  sources?: SourcesReport;
  system?: SystemReport;
  onNavigateTab: (tab: AdminTab) => void;
}) {
  const { t, tCode, number, usd, scopeLabel } = useAdminFormats(data.timezone);
  const tabName = (tab: AdminTab) => (tab === "growth" ? t("admin.growthNav") : t(`admin.${tab}`));

  const aiCost = data.ai.length && !data.ai.some((row) => row.estimatedCostUsd !== null) ? null : data.estimatedCostUsd;
  const totalSpend = costs ? costs.totals.totalUsd : aiCost;

  const alerts: Array<{ key: string; text: string; target: AdminTab }> = [];
  const failedSources = sources?.items.filter((s) => s.enabled && s.consecutiveFailures > 0).length ?? 0;
  if (failedSources > 0) alerts.push({ key: "sources", text: t("admin.alertSources", { count: failedSources }), target: "operations" });
  const quietSources = sources?.items.filter((s) => staleDays(s, new Date(data.generatedAt)) !== null).length ?? 0;
  if (quietSources > 0) {
    alerts.push({ key: "stale", text: t("admin.alertStaleSources", { count: quietSources }), target: "operations" });
  }

  const degradedChannels = data.channels.filter(
    (c) => c.failures > 0 || (c.degradedUntil && new Date(c.degradedUntil) > new Date(data.generatedAt)),
  ).length;
  if (degradedChannels > 0) {
    alerts.push({ key: "channels", text: t("admin.alertChannels", { count: degradedChannels }), target: "operations" });
  }

  for (const b of data.costControls?.budgets ?? []) {
    if (b.limitUsd > 0) {
      const pct = Math.round(((b.chargedUsd + b.reservedUsd) / b.limitUsd) * 100);
      if (pct >= 80) {
        alerts.push({ key: `budget-${b.scope}`, text: t("admin.alertBudget", { scope: scopeLabel(b.scope), pct }), target: "ai" });
      }
    }
  }

  if (data.unpricedModels.length > 0) {
    alerts.push({ key: "unpriced", text: t("admin.alertUnpriced", { models: data.unpricedModels.join(", ") }), target: "costs" });
  }
  if (data.current.gmailReconnect > 0) {
    alerts.push({ key: "gmail", text: t("admin.alertGmail", { count: data.current.gmailReconnect }), target: "people" });
  }
  if (data.current.companiesPending > 0) {
    alerts.push({ key: "companies", text: t("admin.alertCompanies", { count: data.current.companiesPending }), target: "employers" });
  }
  if (data.current.postingsPending > 0) {
    alerts.push({ key: "postings", text: t("admin.alertPostings", { count: data.current.postingsPending }), target: "moderation" });
  }
  if (data.current.reportsOpen > 0) {
    alerts.push({ key: "reports", text: t("admin.alertReports", { count: data.current.reportsOpen }), target: "moderation" });
  }
  const failedJobs = system?.queue.reduce((sum, q) => sum + q.failed24h, 0) ?? 0;
  if (failedJobs > 0) {
    alerts.push({ key: "queue", text: t("admin.alertQueue", { count: failedJobs }), target: "operations" });
  }
  if (data.current.failedListings > 0) {
    alerts.push({ key: "listings", text: t("admin.alertListing", { count: data.current.failedListings }), target: "operations" });
  }

  return (
    <>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-3">
        <Stat
          label={t("admin.visits")}
          value={number(data.period.visits)}
          delta={computeDelta(data.period.visits, data.previous?.visits ?? null)}
          accent
        />
        <Stat
          label={t("admin.registrations")}
          value={number(data.period.registrations)}
          delta={computeDelta(data.period.registrations, data.previous?.registrations ?? null)}
        />
        <Stat
          label={t("admin.activeAccounts")}
          value={number(data.period.activeAccounts)}
          delta={computeDelta(data.period.activeAccounts, data.previous?.activeAccounts ?? null)}
        />
        <Stat
          label={t("admin.submitted")}
          value={number(data.period.submitted)}
          delta={computeDelta(data.period.submitted, data.previous?.submitted ?? null)}
        />
        <Stat
          label={t("admin.totalCost")}
          value={usd(totalSpend)}
          note={data.unpricedModels.length ? t("admin.unpriced", { models: data.unpricedModels.join(", ") }) : undefined}
          delta={computeDelta(data.estimatedCostUsd, data.previous?.estimatedCostUsd ?? null)}
          invertDelta
        />
        <Stat
          label={t("admin.costPerActive")}
          value={
            costs
              ? costs.unit.perActiveCandidate === null
                ? t("admin.unavailable")
                : usd(costs.unit.perActiveCandidate)
              : t("admin.unknown")
          }
        />
      </div>

      {alerts.length > 0 ? (
        <section aria-labelledby="needs-attention" className="rounded-card bg-apricot-soft p-5 sm:p-6">
          <h2 id="needs-attention" className="text-base font-semibold text-apricot-ink">
            {t("admin.needsAttention")}
          </h2>
          <ul className="mt-3 flex flex-col gap-1">
            {alerts.map((a) => (
              <li key={a.key}>
                <button
                  type="button"
                  onClick={() => onNavigateTab(a.target)}
                  className="-mx-3 flex w-[calc(100%+1.5rem)] cursor-pointer items-center justify-between gap-3 rounded-tile px-3 py-2 text-left text-sm text-apricot-ink hover:bg-white/50"
                >
                  <span>{a.text}</span>
                  <span className="flex shrink-0 items-center gap-1 text-xs font-semibold">
                    {tabName(a.target)}
                    <Icon name="arrowRight" size={14} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <p className="rounded-panel bg-lime-soft px-5 py-3.5 text-sm font-medium text-lime-ink">{t("admin.allClear")}</p>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.8fr)_minmax(0,1fr)]">
        <Panel title={t("admin.growth")} note={t("admin.growthBody")}>
          <Trend data={data} />
        </Panel>
        <section className="flex flex-col rounded-card bg-ink p-6 text-white sm:p-7">
          <Icon name="profile" size={26} className="mb-7 text-lime" />
          <h2 className="text-lg font-medium text-on-night-2">{t("admin.totalUsers")}</h2>
          <p className="my-4 font-display text-5xl font-medium tabular-nums">{number(data.current.users)}</p>
          <div className="mt-auto space-y-4 pt-8 text-sm">
            {(
              [
                ["onboarded", data.current.onboarded],
                ["gmailActive", data.current.gmailActive],
                ["paused", data.current.paused],
              ] as const
            ).map(([key, value]) => (
              <p key={key} className="flex justify-between gap-3">
                <span className="text-on-night-2">{t(`admin.${key}`)}</span>
                <span className="font-semibold text-lime tabular-nums">{number(value)}</span>
              </p>
            ))}
          </div>
          <p className="mt-6 text-xs text-on-night-3">{t("admin.accountsNote")}</p>
        </section>
      </div>

      <Panel title={t("admin.activity")} note={t("admin.activityBody")}>
        <div className="grid grid-cols-3 gap-6">
          {(["applications", "matches", "interviews"] as const).map((key) => (
            <div key={key}>
              <p className="font-display text-3xl tabular-nums">{number(data.period[key])}</p>
              <p className="mt-2 text-sm text-ink-3">{t(`admin.${key}`)}</p>
            </div>
          ))}
        </div>
      </Panel>

      <div className="grid gap-6 xl:grid-cols-2">
        <Panel
          title={t("admin.cohort")}
          note={t("admin.cohortBody", { complete: data.period.cohortComplete, total: data.period.registrations })}
        >
          <Bars
            items={[
              { name: "done", count: data.period.cohortComplete },
              { name: "incomplete", count: Math.max(0, data.period.registrations - data.period.cohortComplete) },
            ]}
            label={(key) => tCode("admin", key === "other" ? "pageOther" : key)}
          />
        </Panel>
        <Panel title={t("admin.applicationStatuses")} note={t("admin.applicationStatusBody")}>
          <Bars items={data.applicationStatuses} label={(key) => tCode("applications.status", key)} />
        </Panel>
      </div>

      <SectionNote>{t("admin.estimateNote")}</SectionNote>
    </>
  );
}
