import { Button } from "@/components/Button";
import { Icon } from "@/components/Icon";
import { Bars, DataTable, Panel, SectionNote, StackedBars, Stat, Trend } from "../components";
import { CostControls } from "../CostControls";
import { downloadCsv } from "../export";
import { type Analytics, useAiReport, useCosts } from "../queries";
import { useAdminFormats } from "../useAdminFormats";

export function AiTab({ data, days }: { data: Analytics; days: number }) {
  const aiQuery = useAiReport(days);
  // The same query (and cache entry) as the Costs tab: budget hits and their history.
  const costsQuery = useCosts(days);
  const { t, number, date, usd, ms, pct, taskLabel, aiErrorKindLabel, aiReasonLabel, versionLabel } = useAdminFormats(data.timezone);

  const report = aiQuery.data;
  const fallbackTotals = data.ai.reduce(
    (sum, a) => ({
      input: sum.input + a.inputTokens,
      output: sum.output + a.outputTokens,
      calls: sum.calls + a.calls,
      failures: sum.failures + a.failures,
    }),
    { input: 0, output: 0, calls: 0, failures: 0 },
  );

  const inputTokens = report?.summary.inputTokens ?? fallbackTotals.input;
  const outputTokens = report?.summary.outputTokens ?? fallbackTotals.output;
  const totalCalls = report?.summary.calls ?? fallbackTotals.calls;
  const totalFailures = report?.summary.failures ?? fallbackTotals.failures;
  const totalUsd =
    report?.summary.estimatedCostUsd ??
    (data.ai.length && !data.ai.some((row) => row.estimatedCostUsd !== null) ? null : data.estimatedCostUsd);
  const unpriced = report?.unpricedModels ?? data.unpricedModels;

  const taskRows =
    report?.byTaskModel ??
    data.ai.map((r) => ({
      ...r,
      failureRate: r.calls ? r.failures / r.calls : 0,
      cachedInputTokens: 0,
      visibleOutputTokens: r.outputTokens,
      thinkingTokens: 0,
      unknownUsage: 0,
      p50LatencyMs: null,
      p95LatencyMs: null,
      maxLatencyMs: null,
    }));

  return (
    <>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Stat label={t("admin.calls")} value={number(totalCalls)} note={`${t("admin.failures")}: ${number(totalFailures)}`} accent />
        <Stat label={t("admin.cost")} value={usd(totalUsd)} />
        <Stat label={t("admin.input")} value={number(inputTokens)} />
        <Stat label={t("admin.output")} value={number(outputTokens)} />
      </div>

      {unpriced.length > 0 && <SectionNote tone="warn">{t("admin.unpriced", { models: unpriced.join(", ") })}</SectionNote>}

      <Panel title={t("admin.tokensChart")}>
        <Trend data={data} mode="tokens" />
        {report && (
          <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-4 border-t border-ink/10 pt-5 text-sm sm:grid-cols-4">
            {(
              [
                [t("admin.cachedInputTokens"), number(report.summary.cachedInputTokens)],
                [t("admin.visibleOutputTokens"), number(report.summary.visibleOutputTokens)],
                [t("admin.thinkingTokens"), number(report.summary.thinkingTokens)],
                [
                  t("admin.latencyTitle"),
                  report.summary.p95LatencyMs === null
                    ? t("admin.unavailable")
                    : `p50 ${ms(report.summary.p50LatencyMs)} · p95 ${ms(report.summary.p95LatencyMs)}`,
                ],
              ] as const
            ).map(([label, value]) => (
              <div key={label} className="min-w-0">
                <dt className="text-xs text-ink-3">{label}</dt>
                <dd className="mt-1 font-semibold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
        )}
      </Panel>

      {report && (
        <Panel
          title={t("admin.dailyScopeCostTitle")}
          note={t("admin.dailyScopeCostBody")}
          action={
            <Button
              variant="secondary"
              onClick={() =>
                downloadCsv(
                  report.dailyCost,
                  [
                    { key: "date", label: "date" },
                    { key: "ingestionUsd", label: "ingestionUsd" },
                    { key: "candidateUsd", label: "candidateUsd" },
                    { key: "evaluationUsd", label: "evaluationUsd" },
                    { key: "totalUsd", label: "totalUsd" },
                    { key: "calls", label: "calls" },
                    { key: "failures", label: "failures" },
                  ],
                  `admin-ai-daily-${report.window.days}d.csv`,
                )
              }
            >
              <Icon name="download" size={16} />
              {t("admin.exportCsv")}
            </Button>
          }
        >
          <StackedBars
            title={t("admin.dailyScopeCostTitle")}
            formatValue={(v) => usd(v)}
            points={report.dailyCost.map((d) => ({
              label: date(d.date),
              rawDate: d.date,
              values: { ingestionUsd: d.ingestionUsd, candidateUsd: d.candidateUsd, evaluationUsd: d.evaluationUsd },
            }))}
            segments={[
              { key: "ingestionUsd", label: t("admin.ingestion"), fillClass: "fill-lime-deep", dotClass: "bg-lime-deep" },
              { key: "candidateUsd", label: t("admin.candidate"), fillClass: "fill-apricot-deep", dotClass: "bg-apricot-deep" },
              { key: "evaluationUsd", label: t("admin.evaluation"), fillClass: "fill-ink", dotClass: "bg-ink" },
            ]}
          />
        </Panel>
      )}

      {report && (
        <Panel title={t("admin.reviewsTitle")} note={t("admin.reviewsBody")}>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-4 text-sm sm:grid-cols-4">
            {(
              [
                [t("admin.calls"), number(report.employerReviews.calls)],
                [t("admin.failures"), number(report.employerReviews.failures)],
                [t("admin.cost"), usd(report.employerReviews.estimatedCostUsd)],
                [t("admin.reviewsDone"), number(report.employerReviews.reviews)],
                [t("admin.reviewsFlagged"), number(report.employerReviews.flagged)],
                [t("admin.reviewsWaiting"), number(report.employerReviews.waitingAllowance)],
                [t("admin.reviewsReported"), number(report.employerReviews.reported)],
                [
                  t("admin.reviewsPer100"),
                  report.employerReviews.reportedPer100 === null ? t("admin.unavailable") : number(report.employerReviews.reportedPer100),
                ],
              ] as const
            ).map(([label, value]) => (
              <div key={label} className="min-w-0">
                <dt className="text-xs text-ink-3">{label}</dt>
                <dd className="mt-1 font-semibold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
        </Panel>
      )}

      {report && (
        <Panel title={t("admin.aieTitle")} note={t("admin.aieBody")}>
          <div data-testid="admin-ai-employer" className="space-y-5">
            {report.employer.byTask.length ? (
              <>
                <DataTable label={t("admin.aieTitle")} headers={[t("admin.task"), t("admin.calls"), t("admin.failures"), t("admin.cost")]}>
                  {report.employer.byTask.map((row) => (
                    <tr key={row.task}>
                      <td>{taskLabel(row.task)}</td>
                      <td className="tabular-nums">{number(row.calls)}</td>
                      <td className="tabular-nums">{number(row.failures)}</td>
                      <td className="tabular-nums">{usd(row.estimatedCostUsd)}</td>
                    </tr>
                  ))}
                </DataTable>
                <DataTable
                  label={t("admin.aieByCompany")}
                  headers={[t("admin.aieCompany"), t("admin.calls"), t("admin.failures"), t("admin.cost")]}
                >
                  {report.employer.byCompany.map((row) => (
                    <tr key={row.companyId}>
                      <td className="break-words">{row.name}</td>
                      <td className="tabular-nums">{number(row.calls)}</td>
                      <td className="tabular-nums">{number(row.failures)}</td>
                      <td className="tabular-nums">{usd(row.estimatedCostUsd)}</td>
                    </tr>
                  ))}
                </DataTable>
              </>
            ) : (
              <p className="text-sm text-ink-3">{t("admin.aieEmpty")}</p>
            )}
            <div>
              <h3 className="text-sm font-semibold">{t("admin.aieDrafts")}</h3>
              <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-4 text-sm sm:grid-cols-4">
                {(
                  [
                    [t("admin.aieDraftsMade"), report.employer.drafts.made],
                    [t("admin.aieDraftsKept"), report.employer.drafts.kept],
                    [t("admin.aieDraftsDiscarded"), report.employer.drafts.discarded],
                    [t("admin.aieDraftsOpen"), report.employer.drafts.open],
                  ] as const
                ).map(([label, value]) => (
                  <div key={label} className="min-w-0">
                    <dt className="text-xs text-ink-3">{label}</dt>
                    <dd className="mt-1 font-semibold tabular-nums">{number(value)}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        </Panel>
      )}

      {data.costControls && <CostControls data={data.costControls} costs={costsQuery.data} />}

      <Panel
        title={t("admin.aiBreakdown")}
        action={
          <Button
            variant="secondary"
            onClick={() =>
              downloadCsv(
                taskRows,
                [
                  { key: "task", label: "task" },
                  { key: "provider", label: "provider" },
                  { key: "model", label: "model" },
                  { key: "calls", label: "calls" },
                  { key: "failures", label: "failures" },
                  { key: "inputTokens", label: "inputTokens" },
                  { key: "cachedInputTokens", label: "cachedInputTokens" },
                  { key: "visibleOutputTokens", label: "visibleOutputTokens" },
                  { key: "thinkingTokens", label: "thinkingTokens" },
                  { key: "p50LatencyMs", label: "p50LatencyMs" },
                  { key: "p95LatencyMs", label: "p95LatencyMs" },
                  { key: "estimatedCostUsd", label: "estimatedCostUsd" },
                ],
                `admin-ai-tasks-${days}d.csv`,
              )
            }
          >
            <Icon name="download" size={16} />
            {t("admin.exportCsv")}
          </Button>
        }
      >
        <DataTable
          label={t("admin.aiBreakdown")}
          headers={[
            t("admin.task"),
            t("admin.model"),
            t("admin.calls"),
            t("admin.failureRate"),
            t("admin.input"),
            t("admin.cachedInputTokens"),
            t("admin.output"),
            t("admin.thinkingTokens"),
            t("admin.p50Latency"),
            t("admin.p95Latency"),
            t("admin.cost"),
          ]}
        >
          {taskRows.map((row) => (
            <tr key={`${row.task}:${row.provider}:${row.model}`}>
              <td>{taskLabel(row.task)}</td>
              <td>
                <span className="whitespace-nowrap">{row.model}</span>
                <span className="block text-xs text-ink-3">{row.provider}</span>
              </td>
              <td className="tabular-nums">{number(row.calls)}</td>
              <td className={row.failures ? "font-medium text-danger tabular-nums" : "tabular-nums"}>
                {number(row.failures)} ({pct(row.failureRate)})
              </td>
              <td className="tabular-nums">{number(row.inputTokens)}</td>
              <td className="tabular-nums">{number(row.cachedInputTokens)}</td>
              <td className="tabular-nums">{number(row.visibleOutputTokens)}</td>
              <td className="tabular-nums">{number(row.thinkingTokens)}</td>
              <td className="whitespace-nowrap tabular-nums">{ms(row.p50LatencyMs)}</td>
              <td className="whitespace-nowrap tabular-nums">{ms(row.p95LatencyMs)}</td>
              <td className="whitespace-nowrap tabular-nums">{usd(row.estimatedCostUsd)}</td>
            </tr>
          ))}
        </DataTable>
        {!taskRows.length && <p className="py-5 text-sm text-ink-3">{t("admin.noData")}</p>}
      </Panel>

      {report && (
        <div className="grid gap-6 xl:grid-cols-3">
          <Panel title={t("admin.errorKindsTitle")} note={t("admin.errorKindsBody")}>
            <Bars items={report.errorKinds.map((e) => ({ name: e.kind, count: e.count }))} label={aiErrorKindLabel} />
          </Panel>

          <Panel title={t("admin.reasonsTitle")}>
            {report.reasons.length ? (
              <DataTable label={t("admin.reasonsTitle")} headers={[t("admin.reason"), t("admin.calls"), t("admin.cost")]}>
                {report.reasons.map((r) => (
                  <tr key={r.reason}>
                    <td>{aiReasonLabel(r.reason)}</td>
                    <td className="tabular-nums">{number(r.calls)}</td>
                    <td className="whitespace-nowrap tabular-nums">{usd(r.estimatedCostUsd)}</td>
                  </tr>
                ))}
              </DataTable>
            ) : (
              <p className="py-4 text-sm text-ink-3">{t("admin.noData")}</p>
            )}
          </Panel>

          <Panel title={t("admin.versionsTitle")}>
            {report.versions.length ? (
              <DataTable label={t("admin.versionsTitle")} headers={[t("admin.task"), t("admin.promptVersion"), t("admin.calls")]}>
                {report.versions.map((v) => (
                  <tr key={`${v.task}:${v.version}`}>
                    <td>{taskLabel(v.task)}</td>
                    <td className={v.version === "unversioned" ? undefined : "font-mono text-xs"}>{versionLabel(v.version)}</td>
                    <td className="tabular-nums">{number(v.calls)}</td>
                  </tr>
                ))}
              </DataTable>
            ) : (
              <p className="py-4 text-sm text-ink-3">{t("admin.noData")}</p>
            )}
          </Panel>
        </div>
      )}

      <SectionNote>{t("admin.aiNote")}</SectionNote>
    </>
  );
}
