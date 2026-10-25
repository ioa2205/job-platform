import { exportDaily } from "./export";
import { CostControls } from "./CostControls";
import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import type { User } from "@/api/types";
import { Button } from "@/components/Button";
import { Icon, type IconName } from "@/components/Icon";
import { EmptyState, QueryState } from "@/components/States";
import { Wordmark } from "@/components/Wordmark";
import { AccountMenu } from "@/features/layout/AccountMenu";
import { LanguageMenu } from "@/features/layout/LanguageMenu";
import { OfflineBanner } from "@/features/layout/Status";
import { useLocaleSync } from "@/features/session/locale";
import { localeInfo, useI18n } from "@/i18n";
import { cn } from "@/lib/cn";
import { useDocumentTitle } from "@/lib/useDocumentTitle";
import { Bars, DataTable, Panel, Stat, Trend } from "./components";
import { type Analytics, useAnalytics, useDirectory, useSources } from "./queries";

const tabs = ["overview", "traffic", "ai", "people", "operations"] as const;
type Tab = (typeof tabs)[number];
const icons: Record<Tab, IconName> = { overview: "today", traffic: "external", ai: "form", people: "profile", operations: "shield" };

export function AdminDashboard({ user }: { user: User }) {
  const { t } = useI18n();
  const [tab, setTab] = useState<Tab>("overview");
  const [days, setDays] = useState(30);
  const query = useAnalytics(days);
  const client = useQueryClient();
  const main = useRef<HTMLElement>(null);
  const mounted = useRef(false);
  useLocaleSync(user);
  useDocumentTitle(t("admin.admin"));
  useEffect(() => {
    if (mounted.current) main.current?.focus({ preventScroll: true });
    mounted.current = true;
  }, [tab]);
  return (
    <div className="min-h-dvh">
      <a
        href="#main"
        className="fixed top-3 left-3 z-50 -translate-y-24 rounded-full bg-ink px-5 py-3 text-white focus-visible:translate-y-0"
      >
        {t("a11y.skipToContent")}
      </a>
      <header className="mx-auto flex max-w-[96rem] items-center justify-between gap-4 px-4 py-5 sm:px-8 lg:px-10">
        <div className="flex items-center gap-4">
          <Wordmark className="text-[1.75rem]" />
          <span className="rounded-full bg-lime-soft px-3 py-1 text-xs font-semibold text-lime-ink">{t("admin.admin")}</span>
        </div>
        <div className="flex items-center gap-2 sm:gap-4">
          <Link to="/today" className="hidden items-center gap-2 rounded-full px-3 py-2 text-sm font-medium text-ink-2 sm:flex">
            {t("admin.back")}
            <Icon name="arrowRight" />
          </Link>
          <LanguageMenu />
          <AccountMenu user={user} withLanguages />
        </div>
      </header>
      <OfflineBanner />
      <div className="mx-auto grid max-w-[96rem] gap-6 px-4 pb-12 sm:px-8 lg:grid-cols-[12rem_minmax(0,1fr)] lg:gap-8 lg:px-10">
        <aside className="min-w-0 lg:pt-6">
          <nav aria-label={t("admin.admin")} className="flex flex-wrap gap-2 lg:sticky lg:top-6 lg:flex-col">
            {tabs.map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={tab === value}
                onClick={() => setTab(value)}
                className={cn(
                  "flex cursor-pointer items-center gap-3 rounded-full px-4 py-3 text-sm font-medium transition-colors",
                  tab === value ? "bg-ink text-white" : "text-ink-2 hover:bg-surface",
                )}
              >
                <Icon name={icons[value]} size={18} />
                {t(`admin.${value}`)}
              </button>
            ))}
            <Link to="/today" className="px-4 py-3 text-sm text-ink-3 sm:hidden">
              {t("admin.back")}
            </Link>
          </nav>
        </aside>
        <main id="main" ref={main} tabIndex={-1} className="min-w-0 outline-none">
          <div className="mb-7 flex flex-wrap items-end justify-between gap-5 pt-4">
            <div>
              <p className="mb-3 text-xs font-semibold tracking-[.14em] text-ink-3 uppercase">{t("admin.live")}</p>
              <h1 className="font-display text-[clamp(1.5rem,3vw,2.25rem)] leading-tight font-medium tracking-tight">
                {t(
                  tab === "people"
                    ? "admin.peopleTitle"
                    : tab === "operations"
                      ? "admin.operationsTitle"
                      : tab === "ai"
                        ? "admin.aiTitle"
                        : "admin.title",
                )}
              </h1>
              <p className="mt-3 max-w-2xl text-sm leading-relaxed text-ink-3">
                {t(
                  tab === "people"
                    ? "admin.peopleBody"
                    : tab === "operations"
                      ? "admin.operationsBody"
                      : tab === "ai"
                        ? "admin.aiBody"
                        : "admin.lead",
                )}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {tab !== "people" && tab !== "operations" && (
                <label>
                  <span className="sr-only">{t("admin.range")}</span>
                  <select
                    value={days}
                    onChange={(e) => setDays(Number(e.target.value))}
                    className="h-11 rounded-full bg-surface px-4 text-sm font-medium"
                  >
                    {[7, 30, 90].map((d) => (
                      <option key={d} value={d}>
                        {t("admin.days", { days: d })}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <Button
                variant="secondary"
                aria-label={t("admin.refresh")}
                disabled={query.isFetching}
                onClick={() => void client.invalidateQueries({ queryKey: ["admin"] })}
              >
                <Icon name="refresh" />
                <span className="sr-only sm:not-sr-only">{t("admin.refresh")}</span>
              </Button>
            </div>
          </div>
          {tab === "people" ? <People /> : <QueryState query={query}>{(data) => <DashboardContent tab={tab} data={data} />}</QueryState>}
        </main>
      </div>
    </div>
  );
}

function useFormats(timezone = "Asia/Tashkent") {
  const { locale, t } = useI18n();
  return {
    date: (date: string | null, time = false) =>
      date
        ? new Intl.DateTimeFormat(localeInfo[locale].tag, {
            dateStyle: "medium",
            ...(time ? { timeStyle: "short" as const } : {}),
            timeZone: timezone,
          }).format(new Date(date))
        : t("admin.unknown"),
    usd: (value: number | null) =>
      value === null
        ? t("admin.unknown")
        : new Intl.NumberFormat(localeInfo[locale].tag, {
            style: "currency",
            currency: "USD",
            minimumFractionDigits: 2,
            maximumFractionDigits: 4,
          }).format(value),
  };
}

function DashboardContent({ tab, data }: { tab: Exclude<Tab, "people">; data: Analytics }) {
  const { t, tCode, formatNumber: number } = useI18n();
  const { date, usd } = useFormats(data.timezone);
  const totals = data.ai.reduce(
    (sum, a) => ({
      input: sum.input + a.inputTokens,
      output: sum.output + a.outputTokens,
      calls: sum.calls + a.calls,
      failures: sum.failures + a.failures,
    }),
    { input: 0, output: 0, calls: 0, failures: 0 },
  );
  const trafficNotice = (
    <p className="rounded-panel bg-apricot-soft px-5 py-4 text-sm leading-relaxed text-apricot-ink">
      {data.collectionStartedAt ? t("admin.tracking", { date: date(data.collectionStartedAt) }) : t("admin.trackingPending")}
    </p>
  );
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-ink-3">
        <p>
          {t("admin.updated", { time: date(data.generatedAt, true) })} · {t("admin.timezone", { zone: data.timezone })}
        </p>
        {tab !== "operations" && (
          <button
            onClick={() => exportDaily(data)}
            className="cursor-pointer rounded-full px-2 py-2 font-medium text-ink-2 underline decoration-ink/20 underline-offset-4"
          >
            {t("admin.export")}
          </button>
        )}
      </div>
      {tab === "overview" && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Stat label={t("admin.visits")} value={number(data.period.visits)} note={t("admin.period")} accent />
            <Stat label={t("admin.registrations")} value={number(data.period.registrations)} note={t("admin.period")} />
            <Stat label={t("admin.tokens")} value={number(totals.input + totals.output)} note={t("admin.period")} />
            <Stat
              label={t("admin.cost")}
              value={usd(data.ai.length && !data.ai.some((row) => row.estimatedCostUsd !== null) ? null : data.estimatedCostUsd)}
              note={data.unpricedModels.length ? t("admin.unpriced", { models: data.unpricedModels.join(", ") }) : t("admin.period")}
            />
          </div>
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
                    ["activeAccounts", data.period.activeAccounts],
                    ["gmailActive", data.current.gmailActive],
                  ] as const
                ).map(([key, value]) => (
                  <p key={key} className="flex justify-between gap-3">
                    <span className="text-on-night-2">{t(`admin.${key}`)}</span>
                    <span className="font-semibold text-lime">{number(value)}</span>
                  </p>
                ))}
              </div>
              <p className="mt-6 text-xs text-on-night-3">{t("admin.accountsNote")}</p>
            </section>
          </div>
          {trafficNotice}
          <Panel title={t("admin.activity")} note={t("admin.activityBody")}>
            <div className="grid grid-cols-2 gap-6 lg:grid-cols-4">
              {(["applications", "submitted", "matches", "interviews"] as const).map((key) => (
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
                  { name: "incomplete", count: data.period.registrations - data.period.cohortComplete },
                ]}
                label={(key) => tCode("admin", key === "other" ? "pageOther" : key) ?? key}
              />
            </Panel>
            <Panel title={t("admin.applicationStatuses")} note={t("admin.applicationStatusBody")}>
              <Bars items={data.applicationStatuses} label={(key) => tCode("applications.status", key) ?? key} />
            </Panel>
          </div>
        </>
      )}
      {tab === "traffic" && (
        <>
          {trafficNotice}
          <div className="grid gap-3 sm:grid-cols-3">
            {(["visits", "pageViews", "activeAccounts"] as const).map((key) => (
              <Stat
                key={key}
                label={t(`admin.${key}`)}
                value={number(data.period[key])}
                note={t("admin.period")}
                accent={key === "visits"}
              />
            ))}
          </div>
          <Panel title={t("admin.growth")} note={t("admin.growthBody")}>
            <Trend data={data} />
            <p className="mt-4 text-xs leading-relaxed text-ink-3">{t("admin.dailyNote")}</p>
          </Panel>
          <div className="grid gap-6 xl:grid-cols-2">
            <Panel title={t("admin.pages")} note={t("admin.pagesBody")}>
              <Bars items={data.pages} label={(key) => tCode("admin", key === "other" ? "pageOther" : key) ?? key} />
            </Panel>
            <Panel title={t("admin.onboarding")} note={t("admin.current")}>
              <Bars items={data.onboarding} label={(key) => tCode("admin", key === "other" ? "pageOther" : key) ?? key} />
            </Panel>
          </div>
          <p className="text-sm leading-relaxed text-ink-3">{t("admin.trafficNote")}</p>
          <p className="text-sm leading-relaxed text-ink-3">{t("admin.accountsNote")}</p>
        </>
      )}
      {tab === "ai" && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Stat label={t("admin.input")} value={number(totals.input)} note={t("admin.period")} accent />
            <Stat label={t("admin.output")} value={number(totals.output)} note={t("admin.period")} />
            <Stat label={t("admin.calls")} value={number(totals.calls)} note={`${t("admin.failures")}: ${number(totals.failures)}`} />
            <Stat
              label={t("admin.cost")}
              value={usd(data.ai.length && !data.ai.some((row) => row.estimatedCostUsd !== null) ? null : data.estimatedCostUsd)}
              note={t("admin.period")}
            />
          </div>
          {data.unpricedModels.length > 0 && (
            <p className="rounded-panel bg-apricot-soft p-5 text-sm text-apricot-ink">
              {t("admin.unpriced", { models: data.unpricedModels.join(", ") })}
            </p>
          )}
          <Panel title={t("admin.tokensChart")} note={t("admin.aiBody")}>
            <Trend data={data} mode="tokens" />
          </Panel>
          {data.costControls && <CostControls data={data.costControls} />}
          <Panel title={t("admin.aiBreakdown")}>
            <DataTable
              label={t("admin.aiBreakdown")}
              headers={[
                t("admin.task"),
                t("admin.model"),
                t("admin.calls"),
                t("admin.failures"),
                t("admin.input"),
                t("admin.output"),
                t("admin.cost"),
              ]}
            >
              {data.ai.map((row) => (
                <tr key={`${row.task}:${row.provider}:${row.model}`}>
                  <td>{tCode("admin", row.task) ?? row.task}</td>
                  <td>
                    <span className="whitespace-nowrap">{row.model}</span>
                    <span className="block text-xs text-ink-3">{row.provider}</span>
                  </td>
                  <td>{number(row.calls)}</td>
                  <td className={row.failures ? "font-medium text-danger" : ""}>{number(row.failures)}</td>
                  <td>{number(row.inputTokens)}</td>
                  <td>{number(row.outputTokens)}</td>
                  <td className="whitespace-nowrap">{usd(row.estimatedCostUsd)}</td>
                </tr>
              ))}
            </DataTable>
            {!data.ai.length && <p className="py-5 text-sm text-ink-3">{t("admin.noData")}</p>}
          </Panel>
          <p className="text-sm leading-relaxed text-ink-3">{t("admin.aiNote")}</p>
        </>
      )}
      {tab === "operations" && <Operations data={data} />}
    </div>
  );
}

function People() {
  const { t, tCode, formatNumber: number } = useI18n();
  const { date } = useFormats();
  const [draft, setDraft] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const query = useDirectory(q, page);
  return (
    <div className="space-y-6">
      <form
        className="flex flex-wrap gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          setQ(draft.trim());
          setPage(1);
        }}
      >
        <label className="min-w-0 flex-1">
          <span className="sr-only">{t("admin.search")}</span>
          <input
            type="search"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={t("admin.search")}
            maxLength={100}
            className="h-12 w-full min-w-48 rounded-full bg-surface px-5 text-sm"
          />
        </label>
        <Button type="submit">{t("admin.searchButton")}</Button>
      </form>
      <QueryState query={query}>
        {(data) => (
          <>
            <Panel title={t("admin.people")} note={t("admin.pagination", { page: data.page, total: data.total })}>
              {data.items.length ? (
                <DataTable
                  label={t("admin.people")}
                  headers={[
                    t("admin.name"),
                    t("admin.role"),
                    t("admin.onboarding"),
                    t("admin.joined"),
                    t("admin.lastSeen"),
                    t("admin.lifetimeTokens"),
                  ]}
                >
                  {data.items.map((user) => (
                    <tr key={user.id}>
                      <td>
                        <p className="font-medium">{user.displayName ?? t("admin.unnamed")}</p>
                        <p className="mt-1 text-xs break-all text-ink-3">
                          {user.email ?? (user.telegramUsername ? `@${user.telegramUsername}` : user.id)}
                        </p>
                      </td>
                      <td>
                        <span className="rounded-full bg-lime-soft px-2 py-1 text-xs text-lime-ink">
                          {t(user.role === "admin" ? "admin.adminRole" : "admin.candidate")}
                        </span>
                      </td>
                      <td className="whitespace-nowrap">
                        {tCode("admin", user.onboardingStep) ?? user.onboardingStep}
                        {user.paused && <span className="mt-1 block text-xs text-apricot-ink">{t("admin.paused")}</span>}
                      </td>
                      <td className="whitespace-nowrap">{date(user.createdAt)}</td>
                      <td className="whitespace-nowrap">{date(user.lastSeenAt, true)}</td>
                      <td className="tabular-nums">{number(user.tokens)}</td>
                    </tr>
                  ))}
                </DataTable>
              ) : (
                <EmptyState title={t("admin.noPeople")} body={t("admin.noPeopleBody")} />
              )}
            </Panel>
            <div className="flex items-center justify-between gap-3">
              <Button variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                {t("admin.previous")}
              </Button>
              <span className="text-xs text-ink-3">{t("admin.pagination", { page: data.page, total: data.total })}</span>
              <Button variant="secondary" disabled={page * data.pageSize >= data.total} onClick={() => setPage((p) => p + 1)}>
                {t("admin.next")}
              </Button>
            </div>
          </>
        )}
      </QueryState>
    </div>
  );
}

function Operations({ data }: { data: Analytics }) {
  const { t, tCode, formatNumber: number } = useI18n();
  const { date } = useFormats(data.timezone);
  const sources = useSources();
  return (
    <>
      {data.candidateFirst && (
        <Panel title={t("candidateRules.technical")}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Stat label={t("candidateRules.ai")} value={number(data.candidateFirst.matchingPlanningAiCalls)} note={t("admin.current")} />
            <Stat
              label={t("candidateRules.cache")}
              value={number(data.candidateFirst.cache.candidateHits + data.candidateFirst.cache.vacancyHits)}
              note={t("admin.current")}
            />
          </div>
          <h3 className="mt-5 font-semibold">{t("candidateRules.metrics")}</h3>
          <ul className="mt-3 space-y-2">
            {data.candidateFirst.events.map((e) => (
              <li key={e.name} className="flex flex-wrap justify-between gap-3 text-sm">
                <span>{e.name}</span>
                <span>{number(e.count)}</span>
              </li>
            ))}
          </ul>
          <h3 className="mt-5 font-semibold">{t("candidateRules.excluded")}</h3>
          <ul className="mt-3 space-y-2">
            {data.candidateFirst.exclusions.map((e) => (
              <li key={e.name} className="flex flex-wrap justify-between gap-3 text-sm">
                <span>{tCode("candidate.notes", e.name) ?? e.name}</span>
                <span>{number(e.count)}</span>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {(["activeVacancies", "queuedListings", "failedListings", "gmailReconnect"] as const).map((key) => (
          <Stat
            key={key}
            label={t(`admin.${key}`)}
            value={number(data.current[key])}
            note={t("admin.current")}
            accent={key === "activeVacancies"}
          />
        ))}
      </div>
      <QueryState query={sources}>
        {(result) => (
          <Panel
            title={t("admin.sources")}
            note={t("admin.healthSummary", {
              sources: result.items.filter((s) => s.enabled).length,
              issues: result.items.filter((s) => s.enabled && s.consecutiveFailures > 0).length,
            })}
          >
            <DataTable
              label={t("admin.sources")}
              headers={[t("admin.source"), t("admin.status"), t("admin.collected"), t("admin.lastSuccess"), t("admin.failures")]}
            >
              {result.items.map((source) => (
                <tr key={source.id}>
                  <td>
                    <p className="font-medium">{source.title ?? source.handle}</p>
                    <p className="mt-1 text-xs break-all text-ink-3">
                      {source.handle} · {source.market.toUpperCase()}
                    </p>
                  </td>
                  <td>
                    <span
                      className={cn(
                        "inline-block rounded-full px-3 py-1 text-xs whitespace-nowrap",
                        !source.enabled
                          ? "bg-canvas text-ink-3"
                          : source.consecutiveFailures
                            ? "bg-apricot-soft text-apricot-ink"
                            : "bg-lime-soft text-lime-ink",
                      )}
                    >
                      {t(!source.enabled ? "admin.disabled" : source.consecutiveFailures ? "admin.attention" : "admin.healthy")}
                    </span>
                  </td>
                  <td>{number(source.itemsCollected)}</td>
                  <td className="whitespace-nowrap">{source.lastSuccessAt ? date(source.lastSuccessAt, true) : t("admin.never")}</td>
                  <td>{number(source.consecutiveFailures)}</td>
                </tr>
              ))}
            </DataTable>
            {!result.items.length && <p className="py-5 text-sm text-ink-3">{t("admin.noData")}</p>}
            <p className="mt-5 text-xs leading-relaxed text-ink-3">{t("admin.sourceNote")}</p>
          </Panel>
        )}
      </QueryState>
      <Panel title={t("admin.channels")} note={t("admin.current")}>
        {data.channels.length ? (
          <DataTable
            label={t("admin.channels")}
            headers={[t("admin.channel"), t("admin.status"), t("admin.lastSuccess"), t("admin.recovery")]}
          >
            {data.channels.map((c) => (
              <tr key={c.channel}>
                <td>{tCode("channels.name", c.channel) ?? c.channel}</td>
                <td>
                  {t(
                    c.failures || (c.degradedUntil && new Date(c.degradedUntil) > new Date(data.generatedAt))
                      ? "admin.attention"
                      : "admin.healthy",
                  )}
                </td>
                <td className="whitespace-nowrap">{date(c.lastSuccessAt, true)}</td>
                <td className="whitespace-nowrap">{date(c.degradedUntil, true)}</td>
              </tr>
            ))}
          </DataTable>
        ) : (
          <p className="text-sm text-ink-3">{t("admin.channelsEmpty")}</p>
        )}
      </Panel>
    </>
  );
}
