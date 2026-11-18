import { Button } from "@/components/Button";
import { Icon } from "@/components/Icon";
import { localeInfo, useI18n } from "@/i18n";
import { DataTable, Panel, Stat } from "./components";
import { downloadCsv } from "./export";
import type { Analytics, CostsReport } from "./queries";
import { useAdminFormats } from "./useAdminFormats";

/** Everything about AI budgets in one place: the allowances, how often they were hit, and the daily history. */
export function CostControls({ data, costs }: { data: NonNullable<Analytics["costControls"]>; costs?: CostsReport }) {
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
        {costs && (
          <>
            <dl className="mt-6 grid grid-cols-3 gap-3 border-t border-ink/10 pt-5 text-sm">
              {(
                [
                  ["usersAtLimitDays", costs.budgetHits.usersAtLimitDays],
                  ["budgetExceededErrors", costs.budgetHits.budgetExceededErrors],
                  ["deferredByBudget", costs.budgetHits.deferredByBudget],
                ] as const
              ).map(([key, value]) => (
                <div key={key} className="min-w-0">
                  <dt className="text-xs text-ink-3">{t(`admin.${key}`)}</dt>
                  <dd className="mt-1 font-semibold tabular-nums">{number(value)}</dd>
                </div>
              ))}
            </dl>
            <details className="mt-5 text-sm">
              <summary className="w-fit cursor-pointer rounded-full py-2 font-medium">{t("admin.budgetHistoryTitle")}</summary>
              <p className="mt-2 text-xs text-ink-3">{t("admin.budgetHistoryBody")}</p>
              {costs.budgetHistory.length ? (
                <div className="mt-3 space-y-3">
                  <DataTable
                    label={t("admin.budgetHistoryTitle")}
                    headers={[
                      t("admin.date"),
                      t("admin.task"),
                      t("admin.budgetLimit"),
                      t("admin.budgetCharged"),
                      t("admin.budgetReserved"),
                    ]}
                  >
                    {costs.budgetHistory.slice(0, 30).map((b) => (
                      <tr key={`${b.day}-${b.scope}`}>
                        <td className="whitespace-nowrap">{b.day}</td>
                        <td>{scope(b.scope)}</td>
                        <td className="tabular-nums">{usd(b.limitUsd)}</td>
                        <td className="tabular-nums">{usd(b.chargedUsd)}</td>
                        <td className="tabular-nums">{usd(b.reservedUsd)}</td>
                      </tr>
                    ))}
                  </DataTable>
                  <Button
                    variant="secondary"
                    onClick={() =>
                      downloadCsv(
                        costs.budgetHistory,
                        [
                          { key: "day", label: "day" },
                          { key: "scope", label: "scope" },
                          { key: "limitUsd", label: "limitUsd" },
                          { key: "chargedUsd", label: "chargedUsd" },
                          { key: "reservedUsd", label: "reservedUsd" },
                        ],
                        `admin-ai-budgets-${costs.window.days}d.csv`,
                      )
                    }
                  >
                    <Icon name="download" size={16} />
                    {t("admin.exportCsv")}
                  </Button>
                </div>
              ) : (
                <p className="py-3 text-sm text-ink-3">{t("admin.noData")}</p>
              )}
            </details>
          </>
        )}
      </Panel>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Stat label={t("admin.cacheHits")} value={number(data.cacheHits)} accent />
        <Stat label={t("admin.escalations")} value={number(data.escalations)} />
        <Stat label={t("admin.deferred")} value={number(data.deferred)} note={t("admin.current")} />
        <Stat label={t("admin.stale")} value={number(data.stale)} note={t("admin.current")} />
      </div>
      <Panel title={t("admin.costScopes")} note={t("admin.costScopesBody")}>
        {data.scopes.length ? (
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
        ) : (
          <p className="py-4 text-sm text-ink-3">{t("admin.noData")}</p>
        )}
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
