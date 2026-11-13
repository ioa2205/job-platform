import { localeInfo, useI18n } from "@/i18n";
import { DataTable, Panel, Stat } from "./components";
import type { Analytics } from "./queries";
import { useAdminFormats } from "./useAdminFormats";

export function CostControls({ data }: { data: NonNullable<Analytics["costControls"]> }) {
  const { t, locale, formatNumber: number } = useI18n();
  const { scopeLabel: scope } = useAdminFormats();
  const usd = (n: number) =>
    new Intl.NumberFormat(localeInfo[locale].tag, {
      style: "currency",
      currency: "USD",
      minimumFractionDigits: 2,
      maximumFractionDigits: 4,
    }).format(n);
  return (
    <>
      <Panel title={t("admin.costControls")} note={t("admin.costControlsBody")}>
        <p className="mb-3 text-sm font-medium">{t(data.enabled ? "admin.controlsEnabled" : "admin.controlsDisabled")}</p>
        <p className="mb-5 text-sm break-words text-ink-3">
          {t("admin.modelRouting", { fast: data.fastModel ?? "—", main: data.mainModel ?? "—" })}
        </p>
        <DataTable
          label={t("admin.costControls")}
          headers={[t("admin.task"), t("admin.allowance"), t("admin.charged"), t("admin.reserved"), t("admin.remaining")]}
        >
          {data.budgets.map((row) => (
            <tr key={row.scope}>
              <td>{scope(row.scope)}</td>
              <td>{usd(row.limitUsd)}</td>
              <td>{usd(row.chargedUsd)}</td>
              <td>{usd(row.reservedUsd)}</td>
              <td>{usd(row.remainingUsd)}</td>
            </tr>
          ))}
        </DataTable>
        <p className="mt-4 text-sm text-ink-3">{t("admin.userAllowance", { limit: usd(data.userDailyUsd) })}</p>
      </Panel>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label={t("admin.cacheHits")} value={number(data.cacheHits)} note={t("admin.period")} accent />
        <Stat label={t("admin.escalations")} value={number(data.escalations)} note={t("admin.period")} />
        <Stat label={t("admin.deferred")} value={number(data.deferred)} note={t("admin.current")} />
        <Stat label={t("admin.stale")} value={number(data.stale)} note={t("admin.current")} />
      </div>
      <Panel title={t("admin.costScopes")} note={t("admin.costScopesBody")}>
        <DataTable label={t("admin.costScopes")} headers={[t("admin.task"), t("admin.calls"), t("admin.cost"), t("admin.unknownUsage")]}>
          {data.scopes.map((row) => (
            <tr key={row.scope}>
              <td>{scope(row.scope)}</td>
              <td>{number(row.calls)}</td>
              <td>{usd(row.estimatedCostUsd)}</td>
              <td>{number(row.unknownUsage)}</td>
            </tr>
          ))}
        </DataTable>
        <p className="mt-5 text-sm text-ink-3">{t("admin.ingestionStateBody")}</p>
      </Panel>
      <Panel title={t("admin.sourceYield")} note={t("admin.sourceYieldBody")}>
        <DataTable
          label={t("admin.sourceYield")}
          headers={[t("admin.source"), t("admin.posts"), t("admin.extractedPosts"), t("admin.cacheHits"), t("admin.cost")]}
        >
          {data.sources.map((row) => (
            <tr key={row.id}>
              <td>{row.name}</td>
              <td>{number(row.posts)}</td>
              <td>{number(row.extracted)}</td>
              <td>{number(row.cacheHits)}</td>
              <td>{usd(row.estimatedCostUsd)}</td>
            </tr>
          ))}
        </DataTable>
      </Panel>
    </>
  );
}
