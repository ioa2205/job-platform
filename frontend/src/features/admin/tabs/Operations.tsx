import { useState, type FormEvent } from "react";
import { Button } from "@/components/Button";
import { Icon } from "@/components/Icon";
import { QueryState } from "@/components/States";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/errorMessage";
import { ConfirmDialog, DataTable, Panel, Stat } from "../components";
import { downloadCsv } from "../export";
import {
  type Analytics,
  type ListingStatus,
  type SendingChannel,
  type SystemReport,
  useAddSource,
  useChannelsHealth,
  useCollectSource,
  useListings,
  useResetChannel,
  useRetryListing,
  useSources,
  useToggleSource,
} from "../queries";
import { staleDays } from "../sources";
import { useAdminFormats } from "../useAdminFormats";

const LISTING_STATUSES: readonly ListingStatus[] = ["failed", "deferred", "new", "not_vacancy", "extracted"];
const MARKETS = ["uz", "kz", "kg", "tj"] as const;

export function OperationsTab({ data, system }: { data: Analytics; system?: SystemReport }) {
  const i18n = useI18n();
  const {
    t,
    tCode,
    number,
    date,
    duration,
    exclusionLabel,
    marketLabel,
    listingStatusLabel,
    processingReasonLabel,
    queueLabel,
    catalogueStateLabel,
  } = useAdminFormats(data.timezone);

  const sourcesQuery = useSources();
  const [listingStatus, setListingStatus] = useState<ListingStatus>("failed");
  const listingsQuery = useListings(listingStatus, 30);
  const channelsQuery = useChannelsHealth();

  const addSourceMut = useAddSource();
  const toggleSourceMut = useToggleSource();
  const collectSourceMut = useCollectSource();
  const retryListingMut = useRetryListing();
  const resetChannelMut = useResetChannel();

  const [handle, setHandle] = useState("");
  const [market, setMarket] = useState<(typeof MARKETS)[number]>("uz");
  const [tagsRaw, setTagsRaw] = useState("");
  const [notice, setNotice] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const [resetTarget, setResetTarget] = useState<string | null>(null);

  const handleAddSource = async (e: FormEvent) => {
    e.preventDefault();
    setNotice(null);
    const trimmed = handle.trim();
    if (!trimmed) return;
    const tags = tagsRaw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      await addSourceMut.mutateAsync({ handle: trimmed, market, tags });
      setHandle("");
      setTagsRaw("");
      setNotice({ tone: "ok", text: t("admin.sourceAdded") });
    } catch (err) {
      setNotice({ tone: "err", text: errorMessage(i18n, err) });
    }
  };

  const toggleSource = async (id: string, enabled: boolean) => {
    setNotice(null);
    try {
      await toggleSourceMut.mutateAsync({ id, enabled });
      setNotice({ tone: "ok", text: t("admin.sourceUpdated") });
    } catch (err) {
      setNotice({ tone: "err", text: errorMessage(i18n, err) });
    }
  };

  const collectSource = async (id: string) => {
    setNotice(null);
    try {
      await collectSourceMut.mutateAsync(id);
      setNotice({ tone: "ok", text: t("admin.collectQueued") });
    } catch (err) {
      setNotice({ tone: "err", text: errorMessage(i18n, err) });
    }
  };

  const retryListing = async (id: string) => {
    setNotice(null);
    try {
      await retryListingMut.mutateAsync(id);
      setNotice({ tone: "ok", text: t("admin.listingRetried") });
    } catch (err) {
      setNotice({ tone: "err", text: errorMessage(i18n, err) });
    }
  };

  const confirmResetChannel = async () => {
    if (!resetTarget) return;
    setNotice(null);
    try {
      await resetChannelMut.mutateAsync(resetTarget as SendingChannel);
      setResetTarget(null);
      setNotice({ tone: "ok", text: t("admin.channelResetDone") });
    } catch (err) {
      setResetTarget(null);
      setNotice({ tone: "err", text: errorMessage(i18n, err) });
    }
  };

  const now = new Date(data.generatedAt);

  const channelsList =
    channelsQuery.data?.items ??
    data.channels.map((c) => ({
      channel: c.channel,
      consecutiveFailures: c.failures,
      degradedUntil: c.degradedUntil,
      lastError: null as string | null,
      lastFailureAt: null as string | null,
      lastSuccessAt: c.lastSuccessAt,
    }));

  return (
    <>
      {notice && (
        <p
          role="status"
          className={cn(
            "rounded-panel px-5 py-3.5 text-sm font-medium",
            notice.tone === "ok" ? "bg-lime-soft text-lime-ink" : "bg-danger-soft text-danger",
          )}
        >
          {notice.text}
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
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

      <Panel title={t("admin.addChannel")}>
        <form onSubmit={handleAddSource} className="flex flex-wrap items-end gap-3">
          <label className="min-w-48 flex-1 text-sm">
            <span className="block text-xs text-ink-3">{t("admin.channel")}</span>
            <input
              required
              value={handle}
              onChange={(e) => setHandle(e.target.value)}
              placeholder={t("admin.channelPlaceholder")}
              className="mt-1.5 h-11 w-full rounded-tile bg-canvas px-4 text-sm"
            />
          </label>
          <label className="w-28 text-sm">
            <span className="block text-xs text-ink-3">{t("admin.marketLabel")}</span>
            <select
              value={market}
              onChange={(e) => setMarket(e.target.value as (typeof MARKETS)[number])}
              className="mt-1.5 h-11 w-full rounded-tile bg-canvas px-3 text-sm"
            >
              {MARKETS.map((m) => (
                <option key={m} value={m}>
                  {marketLabel(m)}
                </option>
              ))}
            </select>
          </label>
          <label className="min-w-44 flex-1 text-sm">
            <span className="block text-xs text-ink-3">{t("admin.tagsPlaceholder")}</span>
            <input
              value={tagsRaw}
              onChange={(e) => setTagsRaw(e.target.value)}
              className="mt-1.5 h-11 w-full rounded-tile bg-canvas px-4 text-sm"
            />
          </label>
          <Button type="submit" busy={addSourceMut.isPending}>
            <Icon name="plus" size={16} />
            {t("admin.addSourceBtn")}
          </Button>
        </form>
      </Panel>

      <QueryState query={sourcesQuery}>
        {(result) => (
          <Panel
            title={t("admin.sources")}
            note={t("admin.healthSummary", {
              sources: result.items.filter((s) => s.enabled).length,
              issues: result.items.filter((s) => s.enabled && (s.consecutiveFailures > 0 || staleDays(s, now) !== null)).length,
            })}
          >
            <DataTable
              label={t("admin.sources")}
              headers={[
                t("admin.source"),
                t("admin.status"),
                t("admin.collected"),
                t("admin.lastSuccess"),
                t("admin.failures"),
                t("admin.auditAction"),
              ]}
            >
              {result.items.map((source) => {
                const stale = staleDays(source, now);
                return (
                  <tr key={source.id}>
                    <td>
                      <p className="font-medium">{source.title ?? source.handle}</p>
                      <p className="mt-1 text-xs break-all text-ink-3">
                        {source.handle} · {marketLabel(source.market)}
                      </p>
                    </td>
                    <td>
                      <span
                        className={cn(
                          "inline-block rounded-full px-3 py-1 text-xs whitespace-nowrap",
                          !source.enabled
                            ? "bg-canvas text-ink-3"
                            : source.consecutiveFailures || stale !== null
                              ? "bg-apricot-soft text-apricot-ink"
                              : "bg-lime-soft text-lime-ink",
                        )}
                      >
                        {!source.enabled
                          ? t("admin.disabled")
                          : source.consecutiveFailures
                            ? t("admin.attention")
                            : stale === null
                              ? t("admin.healthy")
                              : stale === Number.POSITIVE_INFINITY
                                ? t("admin.sourceNeverCollected")
                                : t("admin.sourceStale", { days: stale })}
                      </span>
                    </td>
                    <td className="tabular-nums">{number(source.itemsCollected)}</td>
                    <td className="whitespace-nowrap">{source.lastSuccessAt ? date(source.lastSuccessAt, true) : t("admin.never")}</td>
                    <td className="tabular-nums">{number(source.consecutiveFailures)}</td>
                    <td>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          variant="secondary"
                          disabled={toggleSourceMut.isPending}
                          onClick={() => void toggleSource(source.id, !source.enabled)}
                        >
                          {t(source.enabled ? "admin.disable" : "admin.enable")}
                        </Button>
                        <Button variant="quiet" disabled={collectSourceMut.isPending} onClick={() => void collectSource(source.id)}>
                          {t("admin.collectNow")}
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </DataTable>
            {!result.items.length && <p className="py-5 text-sm text-ink-3">{t("admin.noData")}</p>}
          </Panel>
        )}
      </QueryState>

      <Panel
        title={t("admin.listingsTitle")}
        note={t("admin.listingsBody")}
        action={
          <label className="text-sm">
            <span className="sr-only">{t("admin.listingStatus")}</span>
            <select
              value={listingStatus}
              onChange={(e) => setListingStatus(e.target.value as ListingStatus)}
              className="h-10 rounded-full bg-canvas px-4 text-sm font-medium"
            >
              {LISTING_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {listingStatusLabel(s)}
                </option>
              ))}
            </select>
          </label>
        }
      >
        {listingsQuery.data?.items.length ? (
          <DataTable
            label={t("admin.listingsTitle")}
            headers={[
              t("admin.source"),
              t("admin.collectedAt"),
              t("admin.attempts"),
              t("admin.errorText"),
              t("admin.previewText"),
              t("admin.auditAction"),
            ]}
          >
            {listingsQuery.data.items.map((item) => (
              <tr key={item.id}>
                <td className="whitespace-nowrap">{item.source}</td>
                <td className="whitespace-nowrap">{date(item.collectedAt, true)}</td>
                <td className="tabular-nums">{number(item.attempts)}</td>
                <td className="max-w-xs text-xs text-ink-2">
                  {item.error ?? (item.processingReason ? processingReasonLabel(item.processingReason) : "—")}
                </td>
                <td className="max-w-xs truncate text-xs text-ink-3">{item.preview}</td>
                <td>
                  <Button variant="secondary" disabled={retryListingMut.isPending} onClick={() => void retryListing(item.id)}>
                    {t("admin.retryListing")}
                  </Button>
                </td>
              </tr>
            ))}
          </DataTable>
        ) : (
          <p className="py-4 text-sm text-ink-3">{t("admin.noData")}</p>
        )}
      </Panel>

      <Panel title={t("admin.channels")} note={t("admin.current")}>
        {channelsList.length ? (
          <DataTable
            label={t("admin.channels")}
            headers={[
              t("admin.channel"),
              t("admin.status"),
              t("admin.failuresCount"),
              t("admin.lastSuccess"),
              t("admin.recovery"),
              t("admin.auditAction"),
            ]}
          >
            {channelsList.map((c) => {
              const degraded = c.consecutiveFailures > 0 || (c.degradedUntil && new Date(c.degradedUntil) > new Date(data.generatedAt));
              return (
                <tr key={c.channel}>
                  <td>{tCode("channels.name", c.channel)}</td>
                  <td>{t(degraded ? "admin.attention" : "admin.healthy")}</td>
                  <td className="tabular-nums">{number(c.consecutiveFailures)}</td>
                  <td className="whitespace-nowrap">{date(c.lastSuccessAt, true)}</td>
                  <td className="whitespace-nowrap">{date(c.degradedUntil, true)}</td>
                  <td>
                    <Button variant="secondary" onClick={() => setResetTarget(c.channel)}>
                      {t("admin.resetChannel")}
                    </Button>
                  </td>
                </tr>
              );
            })}
          </DataTable>
        ) : (
          <p className="text-sm text-ink-3">{t("admin.channelsEmpty")}</p>
        )}
      </Panel>

      {system && (
        <Panel
          title={t("admin.queueTitle")}
          note={t("admin.queueBody")}
          action={
            system.queue.length ? (
              <Button
                variant="secondary"
                onClick={() =>
                  downloadCsv(
                    system.queue,
                    [
                      { key: "queue", label: "queue" },
                      { key: "created", label: "queued" },
                      { key: "retry", label: "retry" },
                      { key: "active", label: "active" },
                      { key: "failed24h", label: "failed24h" },
                      { key: "oldestWaitingSec", label: "oldestWaitingSec" },
                    ],
                    `admin-job-queue.csv`,
                  )
                }
              >
                <Icon name="download" size={16} />
                {t("admin.exportCsv")}
              </Button>
            ) : undefined
          }
        >
          {system.queue.length ? (
            <DataTable
              label={t("admin.queueTitle")}
              headers={[
                t("admin.queueName"),
                t("admin.queuedWaiting"),
                t("admin.retrying"),
                t("admin.activeJobs"),
                t("admin.failed24h"),
                t("admin.oldestWaiting"),
              ]}
            >
              {system.queue.map((q) => (
                <tr key={q.queue}>
                  <td title={q.queue}>{queueLabel(q.queue)}</td>
                  <td className="tabular-nums">{number(q.created)}</td>
                  <td className="tabular-nums">{number(q.retry)}</td>
                  <td className="tabular-nums">{number(q.active)}</td>
                  <td className={q.failed24h ? "font-semibold text-danger tabular-nums" : "tabular-nums"}>{number(q.failed24h)}</td>
                  <td className="whitespace-nowrap tabular-nums">{duration(q.oldestWaitingSec)}</td>
                </tr>
              ))}
            </DataTable>
          ) : (
            <p className="py-4 text-sm text-ink-3">{t("admin.noData")}</p>
          )}
        </Panel>
      )}

      <div className="grid gap-6 xl:grid-cols-2">
        {data.candidateFirst && (
          <Panel title={t("candidateRules.technical")}>
            <div className="grid grid-cols-2 gap-3">
              <Stat label={t("candidateRules.ai")} value={number(data.candidateFirst.matchingPlanningAiCalls)} note={t("admin.current")} />
              <Stat
                label={t("candidateRules.cache")}
                value={number(data.candidateFirst.cache.candidateHits + data.candidateFirst.cache.vacancyHits)}
                note={t("admin.current")}
              />
            </div>
            {data.candidateFirst.exclusions.length > 0 && (
              <>
                <h3 className="mt-5 font-semibold">{t("candidateRules.excluded")}</h3>
                <ul className="mt-3 space-y-2">
                  {data.candidateFirst.exclusions.map((e) => (
                    <li key={e.name} className="flex flex-wrap justify-between gap-3 text-sm">
                      <span>{exclusionLabel(e.name)}</span>
                      <span>{number(e.count)}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Panel>
        )}
        {system && (
          <Panel title={t("admin.catalogueTitle")} note={t("admin.catalogueBody")}>
            {system.catalogue.length ? (
              <ul className="space-y-2.5 text-sm">
                {system.catalogue.map((c) => (
                  <li key={c.state} className="flex justify-between gap-3 rounded-tile bg-canvas px-4 py-3">
                    <span>{catalogueStateLabel(c.state)}</span>
                    <span className="font-semibold tabular-nums">{number(c.count)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="py-4 text-sm text-ink-3">{t("admin.catalogueEmpty")}</p>
            )}
          </Panel>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(resetTarget)}
        onOpenChange={(open) => {
          if (!open) setResetTarget(null);
        }}
        title={t("admin.resetConfirmTitle")}
        description={t("admin.resetConfirmBody", { channel: resetTarget ? tCode("channels.name", resetTarget) : "" })}
        confirmLabel={t("admin.resetChannel")}
        busy={resetChannelMut.isPending}
        onConfirm={() => void confirmResetChannel()}
      />
    </>
  );
}
