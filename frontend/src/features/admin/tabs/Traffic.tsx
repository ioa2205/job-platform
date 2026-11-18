import { Button } from "@/components/Button";
import { Icon } from "@/components/Icon";
import { Bars, DataTable, Heatmap, Panel, Stat } from "../components";
import { downloadCsv } from "../export";
import { type Analytics, useGrowth } from "../queries";
import { useAdminFormats } from "../useAdminFormats";

export function TrafficTab({ data, days }: { data: Analytics; days: number }) {
  const growthQuery = useGrowth(days);
  const growth = growthQuery.data;
  const { t, number, date, duration, pct, pageLabel, eventLabel } = useAdminFormats(data.timezone);

  const dayLabels = [t("admin.mon"), t("admin.tue"), t("admin.wed"), t("admin.thu"), t("admin.fri"), t("admin.sat"), t("admin.sun")];

  // The notice matters only when the chosen range reaches back before tracking began.
  const firstDay = data.daily[0]?.date;
  const beforeTracking = !data.collectionStartedAt || (firstDay !== undefined && firstDay < data.collectionStartedAt.slice(0, 10));

  return (
    <>
      {beforeTracking && (
        <p className="rounded-panel bg-apricot-soft px-5 py-4 text-sm leading-relaxed text-apricot-ink">
          {data.collectionStartedAt ? t("admin.tracking", { date: date(data.collectionStartedAt) }) : t("admin.trackingPending")}
        </p>
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        {(["visits", "pageViews", "activeAccounts"] as const).map((key) => (
          <Stat key={key} label={t(`admin.${key}`)} value={number(data.period[key])} accent={key === "visits"} />
        ))}
      </div>

      {growth && (
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <Stat
            label={t("admin.bounceRate")}
            value={growth.visit.bounceRate === null ? t("admin.unavailable") : pct(growth.visit.bounceRate)}
            note={`${t("admin.totalSessions")}: ${number(growth.visit.sessions)}`}
          />
          <Stat
            label={t("admin.pagesPerVisit")}
            value={growth.visit.pagesPerVisit === null ? t("admin.unavailable") : String(growth.visit.pagesPerVisit)}
          />
          <Stat label={t("admin.medianDuration")} value={duration(growth.visit.medianDurationSec)} />
          <Stat
            label={t("admin.signedInShare")}
            value={growth.visit.signedInShare === null ? t("admin.unavailable") : pct(growth.visit.signedInShare)}
          />
        </div>
      )}

      {growth && (
        <Panel title={t("admin.heatmapTitle")} note={t("admin.heatmapBody", { zone: data.timezone })}>
          <Heatmap title={t("admin.heatmapTitle")} matrix={growth.heatmap} dayLabels={dayLabels} />
        </Panel>
      )}

      <div className="grid gap-6 xl:grid-cols-2">
        <Panel title={t("admin.pages")} note={t("admin.pagesBody")}>
          <Bars items={data.pages} label={pageLabel} />
        </Panel>
        {growth && (
          <Panel title={t("admin.entryPagesTitle")} note={t("admin.entryPagesBody")}>
            <Bars items={growth.entryPages} label={pageLabel} />
          </Panel>
        )}
      </div>

      {growth && (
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
            <DataTable label={t("admin.featureEventsTitle")} headers={[t("admin.auditAction"), t("admin.count")]}>
              {growth.featureEvents.map((e) => (
                <tr key={e.name}>
                  <td title={e.name}>{eventLabel(e.name)}</td>
                  <td className="tabular-nums">{number(e.count)}</td>
                </tr>
              ))}
            </DataTable>
          ) : (
            <p className="py-4 text-sm text-ink-3">{t("admin.noData")}</p>
          )}
        </Panel>
      )}

      <p className="text-sm leading-relaxed text-ink-3">
        {t("admin.trafficNote")} {t("admin.dailyNote")}
      </p>
    </>
  );
}
