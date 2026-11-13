import { Button } from "@/components/Button";
import { Icon } from "@/components/Icon";
import { QueryState } from "@/components/States";
import { Bars, DataTable, Panel, StackedBars, Stat } from "../components";
import { downloadCsv } from "../export";
import { type MarketplaceReport, useMarketplace } from "../queries";
import { useAdminFormats } from "../useAdminFormats";

export function MarketplaceTab({ days, timezone }: { days: number; timezone: string }) {
  const query = useMarketplace(days);
  return <QueryState query={query}>{(data) => <MarketplaceBody data={data} timezone={timezone} />}</QueryState>;
}

function MarketplaceBody({ data, timezone }: { data: MarketplaceReport; timezone: string }) {
  const {
    t,
    tCode,
    number,
    date,
    pct,
    hours,
    marketLabel,
    vacancyStatusLabel,
    cityLabel,
    workFormatLabel,
    scheduleLabel,
    currencyLabel,
    postLanguageLabel,
    extractedByLabel,
    listingStatusLabel,
    processingReasonLabel,
    matchLevelLabel,
    matchDecisionLabel,
    skipReasonLabel,
    applicationOriginLabel,
    interviewStatusLabel,
    interviewOutcomeLabel,
    interviewFormatLabel,
  } = useAdminFormats(timezone);

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          label={t("admin.matches")}
          value={number(data.matches.total)}
          note={`${t("admin.alertsSent")}: ${number(data.matches.alertsSent)}`}
          accent
        />
        <Stat
          label={t("admin.salaryDisclosed")}
          value={data.vacancies.salaryDisclosedPct === null ? t("admin.unavailable") : pct(data.vacancies.salaryDisclosedPct)}
          note={t("admin.current")}
        />
        <Stat
          label={t("admin.scamFlagged")}
          value={number(data.vacancies.scamFlagged)}
          note={`${t("admin.mergedDuplicates")}: ${number(data.vacancies.merged)}`}
        />
        <Stat
          label={t("admin.offersCount")}
          value={number(data.offers)}
          note={`${t("admin.interviews")}: ${number(data.interviews.total)}`}
        />
      </div>

      <Panel
        title={t("admin.vacanciesNewDaily")}
        note={t("admin.vacanciesDailyBody")}
        action={
          <Button
            variant="secondary"
            onClick={() =>
              downloadCsv(
                data.vacancies.newDaily,
                [
                  { key: "date", label: "date" },
                  { key: "hh", label: "hh" },
                  { key: "telegram", label: "telegram" },
                  { key: "manual", label: "manual" },
                  { key: "total", label: "total" },
                ],
                `admin-vacancies-${data.window.days}d.csv`,
              )
            }
          >
            <Icon name="download" size={16} />
            {t("admin.exportCsv")}
          </Button>
        }
      >
        <StackedBars
          title={t("admin.vacanciesNewDaily")}
          points={data.vacancies.newDaily.map((d) => ({
            label: date(d.date),
            rawDate: d.date,
            values: { hh: d.hh, telegram: d.telegram, manual: d.manual },
          }))}
          segments={[
            { key: "hh", label: t("admin.hh"), fillClass: "fill-ink", dotClass: "bg-ink" },
            { key: "telegram", label: t("admin.telegram"), fillClass: "fill-lime-deep", dotClass: "bg-lime-deep" },
            { key: "manual", label: t("admin.manual"), fillClass: "fill-apricot-deep", dotClass: "bg-apricot-deep" },
          ]}
        />
      </Panel>

      <div className="grid gap-6 xl:grid-cols-3">
        <Panel title={t("admin.activeByMarket")} note={t("admin.current")}>
          <Bars items={data.vacancies.activeByMarket} label={marketLabel} />
        </Panel>
        <Panel title={t("admin.vacanciesByStatus")} note={t("admin.current")}>
          <Bars items={data.vacancies.activeByStatus} label={vacancyStatusLabel} />
          <p className="mt-4 text-xs text-ink-3">
            {t("admin.expiredInPeriod")}: {number(data.vacancies.expiredInPeriod)}
          </p>
        </Panel>
        <Panel title={t("admin.topCities")} note={t("admin.current")}>
          <Bars items={data.vacancies.topCities} label={cityLabel} />
        </Panel>
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <Panel title={t("admin.workFormats")}>
          <Bars items={data.vacancies.workFormats} label={workFormatLabel} />
        </Panel>
        <Panel title={t("admin.schedules")}>
          <Bars items={data.vacancies.schedules} label={scheduleLabel} />
        </Panel>
        <Panel title={t("admin.currencies")}>
          <Bars items={data.vacancies.currencies} label={currencyLabel} />
        </Panel>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <Panel title={t("admin.languages")}>
          <Bars items={data.vacancies.languages} label={postLanguageLabel} />
        </Panel>
        <Panel title={t("admin.extractedBy")}>
          <Bars items={data.vacancies.extractedBy} label={extractedByLabel} />
        </Panel>
      </div>

      <Panel title={t("admin.pipelineTitle")} note={t("admin.period")}>
        <div className="grid gap-6 xl:grid-cols-2">
          <div>
            <h3 className="mb-3 text-sm font-semibold text-ink-2">{t("admin.pipelineStatuses")}</h3>
            <Bars items={data.pipeline.statuses} label={listingStatusLabel} />
          </div>
          <div>
            <h3 className="mb-3 text-sm font-semibold text-ink-2">{t("admin.processingReasons")}</h3>
            <Bars items={data.pipeline.reasons} label={processingReasonLabel} />
          </div>
        </div>
      </Panel>

      <Panel title={t("admin.matchesTitle")} note={t("admin.period")}>
        <div className="grid gap-6 xl:grid-cols-3">
          <div>
            <h3 className="mb-3 text-sm font-semibold text-ink-2">{t("admin.matchLevels")}</h3>
            <Bars items={data.matches.levels} label={matchLevelLabel} />
          </div>
          <div>
            <h3 className="mb-3 text-sm font-semibold text-ink-2">{t("admin.matchDecisions")}</h3>
            <Bars items={data.matches.decisions} label={matchDecisionLabel} />
          </div>
          <div>
            <h3 className="mb-3 text-sm font-semibold text-ink-2">{t("admin.skipReasons")}</h3>
            <Bars items={data.matches.skipReasons} label={skipReasonLabel} />
          </div>
        </div>
      </Panel>

      <Panel title={t("admin.applicationsTitle")} note={t("admin.period")}>
        <div className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Stat label={t("admin.applications")} value={number(data.applications.total)} note={t("admin.period")} />
          <Stat label={t("admin.appFailed")} value={number(data.applications.failed)} note={t("admin.period")} />
          <Stat label={t("admin.appUnconfirmed")} value={number(data.applications.unconfirmed)} note={t("admin.period")} />
          <Stat
            label={t("admin.medianHoursToSubmit")}
            value={data.applications.medianHoursToSubmit === null ? t("admin.unavailable") : hours(data.applications.medianHoursToSubmit)}
            note={t("admin.period")}
          />
        </div>

        <div className="grid gap-6 xl:grid-cols-2">
          <div>
            <h3 className="mb-3 text-sm font-semibold text-ink-2">{t("admin.byChannelStatus")}</h3>
            {data.applications.byChannel.length ? (
              <DataTable label={t("admin.byChannelStatus")} headers={[t("admin.channel"), t("admin.status"), t("admin.count")]}>
                {data.applications.byChannel.map((row) => (
                  <tr key={`${row.channel}:${row.status}`}>
                    <td>{tCode("channels.name", row.channel)}</td>
                    <td>{tCode("applications.status", row.status)}</td>
                    <td className="tabular-nums">{number(row.count)}</td>
                  </tr>
                ))}
              </DataTable>
            ) : (
              <p className="py-4 text-sm text-ink-3">{t("admin.noData")}</p>
            )}
          </div>
          <div className="space-y-6">
            <div>
              <h3 className="mb-3 text-sm font-semibold text-ink-2">{t("admin.appOrigin")}</h3>
              <Bars items={data.applications.origin} label={applicationOriginLabel} />
            </div>
            <div>
              <h3 className="mb-3 text-sm font-semibold text-ink-2">{t("admin.appOutcomes")}</h3>
              <Bars items={data.applications.outcomes} label={(k) => tCode("applications.status", k)} />
            </div>
          </div>
        </div>
      </Panel>

      <Panel title={t("admin.interviewsTitle")} note={t("admin.period")}>
        <div className="grid gap-6 xl:grid-cols-3">
          <div>
            <h3 className="mb-3 text-sm font-semibold text-ink-2">{t("admin.interviewStatuses")}</h3>
            <Bars items={data.interviews.statuses} label={interviewStatusLabel} />
          </div>
          <div>
            <h3 className="mb-3 text-sm font-semibold text-ink-2">{t("admin.interviewOutcomes")}</h3>
            <Bars items={data.interviews.outcomes} label={interviewOutcomeLabel} />
          </div>
          <div>
            <h3 className="mb-3 text-sm font-semibold text-ink-2">{t("admin.interviewFormats")}</h3>
            <Bars items={data.interviews.formats} label={interviewFormatLabel} />
          </div>
        </div>
      </Panel>
    </>
  );
}
