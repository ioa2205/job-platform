import { Button } from "@/components/Button";
import { Icon } from "@/components/Icon";
import { Bars, DataTable, Heatmap, Panel, Stat, Trend } from "../components";
import { downloadCsv } from "../export";
import { type Analytics, useGrowth } from "../queries";
import { useAdminFormats } from "../useAdminFormats";

export function TrafficTab({ data, days }: { data: Analytics; days: number }) {
  const growthQuery = useGrowth(days);
  const growth = growthQuery.data;
  const { t, tCode, number, date, duration, pct } = useAdminFormats(data.timezone);

  const dayLabels = [t("admin.mon"), t("admin.tue"), t("admin.wed"), t("admin.thu"), t("admin.fri"), t("admin.sat"), t("admin.sun")];

  const pageLabel = (key: string) => tCode("admin", key === "other" ? "pageOther" : key);

  return (
    <>
      <p className="rounded-panel bg-apricot-soft px-5 py-4 text-sm leading-relaxed text-apricot-ink">
        {data.collectionStartedAt ? t("admin.tracking", { date: date(data.collectionStartedAt) }) : t("admin.trackingPending")}
      </p>

      <div className="grid gap-3 sm:grid-cols-3">
        {(["visits", "pageViews", "activeAccounts"] as const).map((key) => (
          <Stat key={key} label={t(`admin.${key}`)} value={number(data.period[key])} note={t("admin.period")} accent={key === "visits"} />
        ))}
      </div>

      {growth && (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Stat
            label={t("admin.bounceRate")}
            value={growth.visit.bounceRate === null ? t("admin.unavailable") : pct(growth.visit.bounceRate)}
            note={`${t("admin.totalSessions")}: ${number(growth.visit.sessions)}`}
          />
          <Stat
            label={t("admin.pagesPerVisit")}
            value={growth.visit.pagesPerVisit === null ? t("admin.unavailable") : String(growth.visit.pagesPerVisit)}
            note={t("admin.period")}
          />
          <Stat label={t("admin.medianDuration")} value={duration(growth.visit.medianDurationSec)} note={t("admin.period")} />
          <Stat
            label={t("admin.signedInShare")}
            value={growth.visit.signedInShare === null ? t("admin.unavailable") : pct(growth.visit.signedInShare)}
            note={t("admin.period")}
          />
        </div>
      )}

      <Panel title={t("admin.growth")} note={t("admin.growthBody")}>
        <Trend data={data} />
        <p className="mt-4 text-xs leading-relaxed text-ink-3">{t("admin.dailyNote")}</p>
      </Panel>

      {growth && (
        <Panel title={t("admin.heatmapTitle")} note={t("admin.heatmapBody", { zone: data.timezone })}>
          <Heatmap title={t("admin.heatmapTitle")} matrix={growth.heatmap} dayLabels={dayLabels} />
        </Panel>
      )}

      <div className="grid gap-6 xl:grid-cols-2">
        <Panel title={t("admin.pages")} note={t("admin.pagesBody")}>
          <Bars items={data.pages} label={pageLabel} />
        </Panel>
        <Panel title={t("admin.onboarding")} note={t("admin.current")}>
          <Bars items={data.onboarding} label={pageLabel} />
        </Panel>
      </div>

      {growth && (
        <div className="grid gap-6 xl:grid-cols-2">
          <Panel title={t("admin.entryPagesTitle")} note={t("admin.entryPagesBody")}>
            <Bars items={growth.entryPages} label={pageLabel} />
          </Panel>
          <Panel
            title={t("admin.featureEventsTitle")}
            note={t("admin.featureEventsBody")}
            action={
              growth.featureEvents.length ? (
                <Button
                  variant="secondary"
                  onClick={() =>
                    downloadCsv(
                      growth.featureEvents,
                      [
                        { key: "name", label: "event" },
                        { key: "count", label: "count" },
                      ],
                      `admin-feature-events-${days}d.csv`,
                    )
                  }
                >
                  <Icon name="download" size={16} />
                  {t("admin.exportCsv")}
                </Button>
              ) : undefined
            }
          >
            {growth.featureEvents.length ? (
              <DataTable label={t("admin.featureEventsTitle")} headers={[t("admin.auditAction"), t("admin.calls")]}>
                {growth.featureEvents.map((e) => (
                  <tr key={e.name}>
                    <td className="font-mono text-xs">{e.name}</td>
                    <td className="tabular-nums">{number(e.count)}</td>
                  </tr>
                ))}
              </DataTable>
            ) : (
              <p className="py-4 text-sm text-ink-3">{t("admin.noData")}</p>
            )}
          </Panel>
        </div>
      )}

      <p className="text-sm leading-relaxed text-ink-3">{t("admin.trafficNote")}</p>
      <p className="text-sm leading-relaxed text-ink-3">{t("admin.accountsNote")}</p>
    </>
  );
}
