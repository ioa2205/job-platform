import { Button } from "@/components/Button";
import { Icon } from "@/components/Icon";
import { QueryState } from "@/components/States";
import { Bars, CohortGrid, Funnel, LineChart, Panel, ShareBar, Stat } from "../components";
import { downloadCsv } from "../export";
import { type Analytics, type GrowthReport, useGrowth } from "../queries";
import { useAdminFormats } from "../useAdminFormats";

const METHOD_COLORS = ["bg-ink", "bg-lime-deep", "bg-apricot-deep", "bg-lime", "bg-apricot"] as const;

type Onboarding = Analytics["onboarding"];

export function GrowthTab({ days, timezone, onboarding }: { days: number; timezone: string; onboarding?: Onboarding }) {
  const growthQuery = useGrowth(days);
  return <QueryState query={growthQuery}>{(data) => <GrowthBody data={data} timezone={timezone} onboarding={onboarding} />}</QueryState>;
}

function GrowthBody({ data, timezone, onboarding }: { data: GrowthReport; timezone: string; onboarding?: Onboarding }) {
  const { t, number, date, pct, funnelLabel, authMethodLabel, localeLabel, osLabel, browserLabel, taskLabel } = useAdminFormats(timezone);

  return (
    <>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Stat label={t("admin.totalUsers")} value={number(data.readiness.total)} note={t("admin.readinessTitle")} accent />
        <Stat label={t("admin.onboarded")} value={number(data.readiness.onboarded)} />
        <Stat label={t("admin.discoveryReady")} value={number(data.readiness.discoveryReady)} />
        <Stat
          label={t("admin.stickiness")}
          value={data.stickiness === null ? t("admin.unavailable") : pct(data.stickiness)}
          note={t("admin.stickinessBody")}
        />
      </div>

      <Panel
        title={t("admin.funnelTitle")}
        note={t("admin.funnelBody")}
        action={
          <Button
            variant="secondary"
            onClick={() =>
              downloadCsv(
                data.funnel,
                [
                  { key: "step", label: "step" },
                  { key: "count", label: "candidates" },
                ],
                `admin-funnel-${data.window.days}d.csv`,
              )
            }
          >
            <Icon name="download" size={16} />
            {t("admin.exportCsv")}
          </Button>
        }
      >
        <Funnel
          title={t("admin.funnelTitle")}
          stages={data.funnel.map((s) => ({ step: s.step, label: funnelLabel(s.step), count: s.count }))}
        />
      </Panel>

      <div className="grid gap-6 xl:grid-cols-2">
        <Panel title={t("admin.signupMethods")}>
          <ShareBar
            segments={data.signupMethods.map((m, idx) => ({
              key: m.name,
              label: authMethodLabel(m.name),
              count: m.count,
              bgClass: METHOD_COLORS[idx % METHOD_COLORS.length]!,
            }))}
          />
        </Panel>
        <Panel title={t("admin.loginMethods")}>
          <ShareBar
            segments={data.loginMethods.map((m, idx) => ({
              key: m.name,
              label: authMethodLabel(m.name),
              count: m.count,
              bgClass: METHOD_COLORS[idx % METHOD_COLORS.length]!,
            }))}
          />
        </Panel>
      </div>

      <Panel
        title={t("admin.activeUsersTitle")}
        note={t("admin.activeUsersBody")}
        action={
          <Button
            variant="secondary"
            onClick={() =>
              downloadCsv(
                data.activeSeries,
                [
                  { key: "date", label: "date" },
                  { key: "dau", label: "dau" },
                  { key: "wau", label: "wau" },
                  { key: "mau", label: "mau" },
                ],
                `admin-dau-mau-${data.window.days}d.csv`,
              )
            }
          >
            <Icon name="download" size={16} />
            {t("admin.exportCsv")}
          </Button>
        }
      >
        <LineChart
          title={t("admin.activeUsersTitle")}
          points={data.activeSeries.map((d) => ({
            label: date(d.date),
            rawDate: d.date,
            values: { dau: d.dau, wau: d.wau, mau: d.mau },
          }))}
          series={[
            { key: "dau", label: t("admin.dau"), strokeClass: "stroke-ink", dotClass: "bg-ink", fillClass: "fill-ink" },
            { key: "wau", label: t("admin.wau"), strokeClass: "stroke-lime-deep", dotClass: "bg-lime-deep", fillClass: "fill-lime-deep" },
            {
              key: "mau",
              label: t("admin.mau"),
              strokeClass: "stroke-apricot-deep",
              dotClass: "bg-apricot-deep",
              fillClass: "fill-apricot-deep",
            },
          ]}
        />
      </Panel>

      <Panel title={t("admin.retentionTitle")} note={t("admin.retentionBody")}>
        <CohortGrid rows={data.retention} />
      </Panel>

      <div className="grid gap-6 xl:grid-cols-2">
        {onboarding && (
          <Panel title={t("admin.onboarding")} note={t("admin.current")}>
            <Bars items={onboarding} label={taskLabel} />
          </Panel>
        )}
        <Panel title={t("admin.localesTitle")} note={t("admin.current")}>
          <Bars items={data.locales} label={localeLabel} />
        </Panel>
      </div>

      <Panel
        title={t("admin.devicesTitle")}
        note={t("admin.devicesBody")}
        action={
          <span className="rounded-full bg-lime-soft px-3 py-1 text-xs font-medium text-lime-ink">
            {t("admin.miniAppShare")}: {data.devices.miniAppShare === null ? t("admin.unavailable") : pct(data.devices.miniAppShare)}
          </span>
        }
      >
        <div className="grid gap-6 sm:grid-cols-2">
          <div>
            <h3 className="mb-3 text-sm font-semibold text-ink-2">{t("admin.os")}</h3>
            <Bars items={data.devices.os} label={osLabel} />
          </div>
          <div>
            <h3 className="mb-3 text-sm font-semibold text-ink-2">{t("admin.browser")}</h3>
            <Bars items={data.devices.browser} label={browserLabel} />
          </div>
        </div>
        {data.devices.methods.length > 0 && (
          <div className="mt-6">
            <h3 className="mb-3 text-sm font-semibold text-ink-2">{t("admin.sessionMethods")}</h3>
            <Bars items={data.devices.methods} label={authMethodLabel} />
          </div>
        )}
      </Panel>
    </>
  );
}
