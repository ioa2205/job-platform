import { useState } from "react";
import { Button } from "@/components/Button";
import { Icon } from "@/components/Icon";
import { QueryState } from "@/components/States";
import { DataTable, Pager, Panel, Stat } from "../components";
import { downloadCsv } from "../export";
import { type CostsReport, type SystemReport, useAudit, useSystem } from "../queries";

type Storage = CostsReport["storage"];
const HTTP_ROWS = 10;
import { useAdminFormats } from "../useAdminFormats";

export function SystemTab({ timezone, storage }: { timezone: string; storage?: Storage }) {
  const systemQuery = useSystem();
  return <QueryState query={systemQuery}>{(sys) => <SystemBody sys={sys} timezone={timezone} storage={storage} />}</QueryState>;
}

function SystemBody({ sys, timezone, storage }: { sys: SystemReport; timezone: string; storage?: Storage }) {
  const [auditPage, setAuditPage] = useState(1);
  const [allRoutes, setAllRoutes] = useState(false);
  const auditQuery = useAudit(auditPage);
  const {
    t,
    number,
    date,
    bytes,
    duration,
    ms,
    configAiProviderLabel,
    configSmsProviderLabel,
    configTelegramModeLabel,
    configAssessmentModeLabel,
    processRoleLabel,
    eventLabel,
    entityTypeLabel,
    auditDetailEntries,
  } = useAdminFormats(timezone);

  const flagRows: Array<[string, string]> = [
    [
      t("admin.aiProvider"),
      `${configAiProviderLabel(sys.config.aiProvider)}${sys.config.activeAiProvider ? ` (${configAiProviderLabel(sys.config.activeAiProvider)})` : ""}`,
    ],
    [t("admin.budgetEnforced"), sys.config.budgetEnforced ? t("admin.yes") : t("admin.no")],
    [t("admin.smsProvider"), configSmsProviderLabel(sys.config.smsProvider)],
    [t("admin.smsPriced"), sys.config.smsPriced ? t("admin.yes") : t("admin.no")],
    [t("admin.gmailConfigured"), sys.config.gmailConfigured ? t("admin.yes") : t("admin.no")],
    [t("admin.hhConfigured"), sys.config.hhConfigured ? t("admin.yes") : t("admin.no")],
    [t("admin.telegramMode"), configTelegramModeLabel(sys.config.telegramMode)],
    [t("admin.metricsEnabled"), sys.config.metricsEnabled ? t("admin.yes") : t("admin.no")],
    [t("admin.assessmentMode"), configAssessmentModeLabel(sys.config.assessmentMode)],
  ];

  return (
    <>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Stat label={t("admin.uptime")} value={duration(sys.runtime.uptimeSec)} note={sys.runtime.node} accent />
        <Stat
          label={t("admin.memoryRss")}
          value={bytes(sys.runtime.rssBytes)}
          note={`${t("admin.heapUsed")}: ${bytes(sys.runtime.heapUsedBytes)}`}
        />
        <Stat label={t("admin.databaseSize")} value={bytes(sys.database.bytes)} note={sys.database.version} />
        <Stat
          label={t("admin.dbConnections")}
          value={`${number(sys.database.connections.active)} / ${number(sys.database.connections.total)}`}
          note={sys.config.timezone}
        />
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <Panel title={t("admin.runtimeTitle")}>
          <dl className="space-y-3 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-ink-3">{t("admin.appVersion")}</dt>
              <dd className="font-mono text-xs">{sys.runtime.version}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-ink-3">{t("admin.deployment")}</dt>
              <dd className="font-mono text-xs">{sys.runtime.deploymentId ?? t("admin.unknown")}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-ink-3">{t("admin.processRoles")}</dt>
              <dd>{sys.runtime.roles.map(processRoleLabel).join(", ") || t("admin.none")}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-ink-3">{t("admin.workerIdle")}</dt>
              <dd className="tabular-nums">{number(sys.runtime.workerIdleMinutes)}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-ink-3">{t("admin.securityTitle")}</dt>
              <dd className="tabular-nums">
                {t("admin.activeSessions")}: {number(sys.security.activeSessions)}
              </dd>
            </div>
          </dl>
          <hr className="my-5 border-ink/10" />
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div>
              <p className="text-xs text-ink-3">{t("admin.authFailures24h")}</p>
              <p className="mt-1 font-semibold tabular-nums">{number(sys.security.authFailures24h)}</p>
            </div>
            <div>
              <p className="text-xs text-ink-3">{t("admin.loginFailed24h")}</p>
              <p className="mt-1 font-semibold tabular-nums">{number(sys.security.loginFailed24h)}</p>
            </div>
            <div>
              <p className="text-xs text-ink-3">{t("admin.newSessions24h")}</p>
              <p className="mt-1 font-semibold tabular-nums">{number(sys.security.newSessions24h)}</p>
            </div>
            <div>
              <p className="text-xs text-ink-3">{t("admin.smsSent24h")}</p>
              <p className="mt-1 font-semibold tabular-nums">{number(sys.security.smsSent24h)}</p>
            </div>
          </div>
        </Panel>

        <Panel title={t("admin.configTitle")} note={t("admin.configBody")}>
          <dl className="space-y-3 text-sm">
            {flagRows.map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4">
                <dt className="text-ink-3">{k}</dt>
                <dd className="font-medium">{v}</dd>
              </div>
            ))}
          </dl>
        </Panel>
      </div>

      <Panel
        title={t("admin.httpTitle")}
        note={t("admin.httpBody", { since: date(sys.httpSince, true) })}
        action={
          sys.http.length ? (
            <Button
              variant="secondary"
              onClick={() =>
                downloadCsv(
                  sys.http,
                  [
                    { key: "route", label: "route" },
                    { key: "count", label: "requests" },
                    { key: "errors4xx", label: "4xx" },
                    { key: "errors5xx", label: "5xx" },
                    { key: "p50Ms", label: "p50Ms" },
                    { key: "p95Ms", label: "p95Ms" },
                  ],
                  `admin-http-latency.csv`,
                )
              }
            >
              <Icon name="download" size={16} />
              {t("admin.exportCsv")}
            </Button>
          ) : undefined
        }
      >
        {sys.http.length ? (
          <DataTable
            label={t("admin.httpTitle")}
            headers={[
              t("admin.route"),
              t("admin.requestsCount"),
              t("admin.errors4xx"),
              t("admin.errors5xx"),
              t("admin.p50Latency"),
              t("admin.p95Latency"),
            ]}
          >
            {(allRoutes ? sys.http : sys.http.slice(0, HTTP_ROWS)).map((row) => (
              <tr key={row.route}>
                <td className="font-mono text-xs">{row.route}</td>
                <td className="tabular-nums">{number(row.count)}</td>
                <td className="tabular-nums">{number(row.errors4xx)}</td>
                <td className={row.errors5xx ? "font-semibold text-danger tabular-nums" : "tabular-nums"}>{number(row.errors5xx)}</td>
                <td className="whitespace-nowrap tabular-nums">{ms(row.p50Ms)}</td>
                <td className="whitespace-nowrap tabular-nums">{ms(row.p95Ms)}</td>
              </tr>
            ))}
          </DataTable>
        ) : (
          <p className="py-4 text-sm text-ink-3">{t("admin.noData")}</p>
        )}
        {sys.http.length > HTTP_ROWS && (
          <Button variant="quiet" className="mt-3" onClick={() => setAllRoutes((v) => !v)}>
            {allRoutes ? t("admin.showFewerRoutes", { count: HTTP_ROWS }) : t("admin.showAllRoutes", { count: sys.http.length })}
          </Button>
        )}
      </Panel>

      {storage && (
        <Panel
          title={t("admin.storageTitle")}
          note={t("admin.storageBody")}
          action={
            <Button
              variant="secondary"
              onClick={() =>
                downloadCsv(
                  storage.tables,
                  [
                    { key: "name", label: "table" },
                    { key: "bytes", label: "bytes" },
                    { key: "rows", label: "estimatedRows" },
                  ],
                  `admin-storage-tables.csv`,
                )
              }
            >
              <Icon name="download" size={16} />
              {t("admin.exportCsv")}
            </Button>
          }
        >
          <dl className="mb-5 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-xs text-ink-3">{t("admin.documentsVolume")}</dt>
              <dd className="mt-1 font-semibold tabular-nums">{bytes(storage.documentsBytes)}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-3">{t("admin.documentsCount")}</dt>
              <dd className="mt-1 font-semibold tabular-nums">{number(storage.documents)}</dd>
            </div>
          </dl>
          <DataTable label={t("admin.storageTitle")} headers={[t("admin.tableName"), t("admin.tableSize"), t("admin.tableRows")]}>
            {storage.tables.slice(0, 12).map((tbl) => (
              <tr key={tbl.name}>
                <td className="font-mono text-xs">{tbl.name}</td>
                <td className="whitespace-nowrap tabular-nums">{bytes(tbl.bytes)}</td>
                <td className="tabular-nums">{number(tbl.rows)}</td>
              </tr>
            ))}
          </DataTable>
        </Panel>
      )}

      <QueryState query={auditQuery}>
        {(audit) => (
          <Panel
            title={t("admin.auditTitle")}
            note={`${t("admin.auditBody")} · ${t("admin.auditPagination", { page: audit.page, total: audit.total })}`}
          >
            {audit.items.length ? (
              <DataTable
                label={t("admin.auditTitle")}
                headers={[t("admin.date"), t("admin.auditAdmin"), t("admin.auditAction"), t("admin.auditTarget"), t("admin.auditDetails")]}
              >
                {audit.items.map((row) => (
                  <tr key={row.id}>
                    <td className="whitespace-nowrap">{date(row.at, true)}</td>
                    <td>{row.adminName ?? t("admin.unnamed")}</td>
                    <td title={row.type}>{eventLabel(row.type)}</td>
                    <td className="text-xs">
                      {row.entityType ? `${entityTypeLabel(row.entityType)}${row.entityId ? ` · ${row.entityId.slice(0, 8)}` : ""}` : "—"}
                    </td>
                    <td>
                      <div className="flex flex-wrap gap-1.5">
                        {auditDetailEntries(row.details).map((d) => (
                          <span key={d.key} className="rounded-full bg-canvas px-2.5 py-0.5 text-xs text-ink-2">
                            {d.text}
                          </span>
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </DataTable>
            ) : (
              <p className="py-4 text-sm text-ink-3">{t("admin.auditEmpty")}</p>
            )}
            <div className="mt-5">
              <Pager page={auditPage} pageSize={audit.pageSize} total={audit.total} onPage={setAuditPage} />
            </div>
          </Panel>
        )}
      </QueryState>
    </>
  );
}
