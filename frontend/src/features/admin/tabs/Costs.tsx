import { useState, type FormEvent } from "react";
import { Dialog } from "radix-ui";
import { Button } from "@/components/Button";
import { Icon } from "@/components/Icon";
import { QueryState } from "@/components/States";
import { errorMessage } from "@/lib/errorMessage";
import { useI18n } from "@/i18n";
import { Bars, ConfirmDialog, DataTable, Panel, SectionNote, StackedBars, Stat } from "../components";
import { downloadCsv } from "../export";
import {
  type CostItem,
  type CostItemCreateInput,
  type CostsReport,
  useCostItems,
  useCosts,
  useCreateCostItem,
  useDeleteCostItem,
  useUpdateCostItem,
} from "../queries";
import { useAdminFormats } from "../useAdminFormats";

const CATEGORIES = ["hosting", "database", "storage", "domain", "sms", "ai", "email", "tools", "marketing", "other"] as const;
const PERIODS = ["monthly", "yearly", "one_time"] as const;

type FormState = {
  id: string | null;
  name: string;
  category: (typeof CATEGORIES)[number];
  amount: string;
  currency: "USD" | "UZS";
  period: (typeof PERIODS)[number];
  startsOn: string;
  endsOn: string;
  notes: string;
};

function todayYmd(): string {
  return new Date().toISOString().slice(0, 10);
}

function emptyForm(): FormState {
  return {
    id: null,
    name: "",
    category: "hosting",
    amount: "",
    currency: "USD",
    period: "monthly",
    startsOn: todayYmd(),
    endsOn: "",
    notes: "",
  };
}

export function CostsTab({ days, timezone }: { days: number; timezone: string }) {
  const costsQuery = useCosts(days);
  const itemsQuery = useCostItems();

  return (
    <QueryState query={costsQuery}>
      {(costs) => <CostsBody costs={costs} items={itemsQuery.data?.items ?? costs.costItems} timezone={timezone} />}
    </QueryState>
  );
}

function CostsBody({ costs, items, timezone }: { costs: CostsReport; items: CostItem[]; timezone: string }) {
  const i18n = useI18n();
  const { t, number, date, usd, uzs, bytes, pct, categoryLabel, periodLabel, locale } = useAdminFormats(timezone);
  const createMut = useCreateCostItem();
  const updateMut = useUpdateCostItem();
  const deleteMut = useDeleteCostItem();

  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [formError, setFormError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CostItem | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const openCreate = () => {
    setForm(emptyForm());
    setFormError(null);
    setFormOpen(true);
  };

  const openEdit = (item: CostItem) => {
    setForm({
      id: item.id,
      name: item.name,
      category: item.category,
      amount: String(item.amount),
      currency: item.currency,
      period: item.period,
      startsOn: item.startsOn,
      endsOn: item.endsOn ?? "",
      notes: item.notes ?? "",
    });
    setFormError(null);
    setFormOpen(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const amount = Number(form.amount);
    if (!form.name.trim() || !Number.isFinite(amount) || amount <= 0) {
      setFormError(t("errors.invalid_request"));
      return;
    }
    const payload: CostItemCreateInput = {
      name: form.name.trim(),
      category: form.category,
      amount,
      currency: form.currency,
      period: form.period,
      startsOn: form.startsOn,
      endsOn: form.endsOn.trim() ? form.endsOn.trim() : null,
      notes: form.notes.trim() ? form.notes.trim() : null,
    };
    try {
      if (form.id) {
        await updateMut.mutateAsync({ id: form.id, body: payload });
      } else {
        await createMut.mutateAsync(payload);
      }
      setFormOpen(false);
      setNotice(t("admin.costItemSaved"));
    } catch (err) {
      setFormError(errorMessage(i18n, err));
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteMut.mutateAsync(deleteTarget.id);
      setDeleteTarget(null);
      setNotice(t("admin.costItemDeleted"));
    } catch (err) {
      setNotice(errorMessage(i18n, err));
      setDeleteTarget(null);
    }
  };

  const busy = createMut.isPending || updateMut.isPending;

  return (
    <>
      {notice && <p className="rounded-panel bg-lime-soft px-5 py-3.5 text-sm font-medium text-lime-ink">{notice}</p>}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label={t("admin.totalCost")} value={usd(costs.totals.totalUsd)} note={t("admin.period")} accent />
        <Stat
          label={t("admin.aiCost")}
          value={usd(costs.totals.aiUsd)}
          note={
            costs.totals.unpricedAiCalls > 0
              ? `${t("admin.unknownUsageTokens")}: ${number(costs.totals.unpricedAiCalls)}`
              : t("admin.period")
          }
        />
        <Stat
          label={t("admin.smsCost")}
          value={costs.totals.smsUsd === null ? t("admin.smsUnpriced") : usd(costs.totals.smsUsd)}
          note={
            costs.totals.smsUsd === null
              ? t("admin.smsUnpricedNote", { count: costs.totals.unpricedSmsCount })
              : `${number(costs.sms.sent)} · ${number(costs.sms.failed)}`
          }
        />
        <Stat label={t("admin.fixedCost")} value={usd(costs.totals.fixedUsd)} note={t("admin.period")} />
      </div>

      <Panel
        title={t("admin.dailyCostTitle")}
        note={t("admin.dailyCostBody")}
        action={
          <Button
            variant="secondary"
            onClick={() =>
              downloadCsv(
                costs.daily,
                [
                  { key: "date", label: "date" },
                  { key: "aiUsd", label: "aiUsd" },
                  { key: "smsUsd", label: "smsUsd" },
                  { key: "fixedUsd", label: "fixedUsd" },
                  { key: "totalUsd", label: "totalUsd" },
                ],
                `admin-daily-costs-${costs.window.days}d.csv`,
              )
            }
          >
            <Icon name="download" size={16} />
            {t("admin.exportCsv")}
          </Button>
        }
      >
        <StackedBars
          title={t("admin.dailyCostTitle")}
          formatValue={(v) => usd(v)}
          points={costs.daily.map((d) => ({
            label: date(d.date),
            rawDate: d.date,
            values: { aiUsd: d.aiUsd, smsUsd: d.smsUsd, fixedUsd: d.fixedUsd },
          }))}
          segments={[
            { key: "aiUsd", label: t("admin.aiCost"), fillClass: "fill-lime-deep", dotClass: "bg-lime-deep" },
            { key: "smsUsd", label: t("admin.smsCost"), fillClass: "fill-apricot-deep", dotClass: "bg-apricot-deep" },
            { key: "fixedUsd", label: t("admin.fixedCost"), fillClass: "fill-ink", dotClass: "bg-ink" },
          ]}
        />
      </Panel>

      <div className="grid gap-6 xl:grid-cols-2">
        <Panel
          title={t("admin.mtdTitle")}
          note={t("admin.mtdDayProgress", { day: costs.monthToDate.dayOfMonth, total: costs.monthToDate.daysInMonth })}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Stat label={t("admin.mtdSpent")} value={usd(costs.monthToDate.totalUsd)} note={costs.monthToDate.month} accent />
            <Stat label={t("admin.mtdProjected")} value={usd(costs.monthToDate.projectedMonthEndUsd)} note={costs.monthToDate.month} />
          </div>
          <dl className="mt-5 grid grid-cols-3 gap-3 text-sm">
            <div>
              <dt className="text-xs text-ink-3">{t("admin.aiCost")}</dt>
              <dd className="mt-1 font-semibold tabular-nums">{usd(costs.monthToDate.aiUsd)}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-3">{t("admin.smsCost")}</dt>
              <dd className="mt-1 font-semibold tabular-nums">
                {costs.monthToDate.smsUsd === null ? t("admin.smsUnpriced") : usd(costs.monthToDate.smsUsd)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-ink-3">{t("admin.fixedCost")}</dt>
              <dd className="mt-1 font-semibold tabular-nums">{usd(costs.monthToDate.fixedUsd)}</dd>
            </div>
          </dl>
          <div className="mt-5">
            <SectionNote>{t("admin.projectionNote")}</SectionNote>
          </div>
        </Panel>

        <Panel title={t("admin.byCategory")} note={t("admin.byCategoryBody")}>
          <Bars
            items={costs.byCategory.map((c) => ({ name: c.category, count: Math.round(c.usd * 100) / 100 }))}
            label={(c) => `${categoryLabel(c)} (${usd(costs.byCategory.find((x) => x.category === c)?.usd ?? 0)})`}
          />
        </Panel>
      </div>

      <Panel title={t("admin.unitTitle")} note={t("admin.unitBody")}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Stat
            label={t("admin.perActiveCandidate")}
            value={costs.unit.perActiveCandidate === null ? t("admin.unavailable") : usd(costs.unit.perActiveCandidate)}
            note={`${t("admin.activeAccounts")}: ${number(costs.unit.activeCandidates)}`}
          />
          <Stat
            label={t("admin.perRegistration")}
            value={costs.unit.perRegistration === null ? t("admin.unavailable") : usd(costs.unit.perRegistration)}
            note={`${t("admin.registrations")}: ${number(costs.unit.registrations)}`}
          />
          <Stat
            label={t("admin.perApplicationPrepared")}
            value={costs.unit.perApplicationPrepared === null ? t("admin.unavailable") : usd(costs.unit.perApplicationPrepared)}
            note={`${t("admin.applications")}: ${number(costs.unit.applicationsPrepared)}`}
          />
          <Stat
            label={t("admin.perSubmitted")}
            value={costs.unit.perSubmitted === null ? t("admin.unavailable") : usd(costs.unit.perSubmitted)}
            note={`${t("admin.submitted")}: ${number(costs.unit.applicationsSubmitted)}`}
          />
          <Stat
            label={t("admin.per1000NewVacancies")}
            value={costs.unit.per1000NewVacancies === null ? t("admin.unavailable") : usd(costs.unit.per1000NewVacancies)}
            note={`${t("admin.activeVacancies")}: ${number(costs.unit.newVacancies)}`}
          />
          <Stat
            label={t("admin.ingestionShare")}
            value={costs.unit.ingestionShare === null ? t("admin.unavailable") : pct(costs.unit.ingestionShare)}
            note={`${usd(costs.unit.ingestionUsd)} / ${usd(costs.totals.aiUsd)}`}
          />
        </div>
      </Panel>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <Panel title={t("admin.budgetHitsTitle")}>
          <div className="space-y-4">
            <div className="flex items-center justify-between text-sm">
              <span className="text-ink-2">{t("admin.usersAtLimitDays")}</span>
              <span className="font-semibold tabular-nums">{number(costs.budgetHits.usersAtLimitDays)}</span>
            </div>
            <div className="flex items-center justify-between text-sm">
              <span className="text-ink-2">{t("admin.budgetExceededErrors")}</span>
              <span className="font-semibold tabular-nums">{number(costs.budgetHits.budgetExceededErrors)}</span>
            </div>
            <div className="flex items-center justify-between text-sm">
              <span className="text-ink-2">{t("admin.deferredByBudget")}</span>
              <span className="font-semibold tabular-nums">{number(costs.budgetHits.deferredByBudget)}</span>
            </div>
            <hr className="border-ink/10" />
            <h3 className="text-sm font-semibold">{t("admin.smsTitle")}</h3>
            <div className="flex items-center justify-between text-sm">
              <span className="text-ink-2">{t("admin.smsSent")}</span>
              <span className="font-semibold tabular-nums">{number(costs.sms.sent)}</span>
            </div>
            <div className="flex items-center justify-between text-sm">
              <span className="text-ink-2">{t("admin.smsFailed")}</span>
              <span className="font-semibold tabular-nums">{number(costs.sms.failed)}</span>
            </div>
            <div className="flex items-center justify-between text-sm">
              <span className="text-ink-2">{t("admin.smsUnitPrice")}</span>
              <span className="font-semibold tabular-nums">
                {costs.sms.configuredPriceUzs === null ? t("admin.smsUnpriced") : uzs(costs.sms.configuredPriceUzs)}
              </span>
            </div>
          </div>
        </Panel>

        <Panel
          title={t("admin.budgetHistoryTitle")}
          note={t("admin.budgetHistoryBody")}
          action={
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
          }
        >
          {costs.budgetHistory.length ? (
            <DataTable
              label={t("admin.budgetHistoryTitle")}
              headers={[t("admin.date"), t("admin.task"), t("admin.budgetLimit"), t("admin.budgetCharged"), t("admin.budgetReserved")]}
            >
              {costs.budgetHistory.slice(0, 30).map((b) => (
                <tr key={`${b.day}-${b.scope}`}>
                  <td className="whitespace-nowrap">{b.day}</td>
                  <td>{b.scope}</td>
                  <td className="tabular-nums">{usd(b.limitUsd)}</td>
                  <td className="tabular-nums">{usd(b.chargedUsd)}</td>
                  <td className="tabular-nums">{usd(b.reservedUsd)}</td>
                </tr>
              ))}
            </DataTable>
          ) : (
            <p className="py-4 text-sm text-ink-3">{t("admin.noData")}</p>
          )}
        </Panel>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <Panel title={t("admin.topCandidatesTitle")} note={t("admin.topCandidatesBody")}>
          {costs.topCandidates.length ? (
            <DataTable
              label={t("admin.topCandidatesTitle")}
              headers={[t("admin.name"), t("admin.calls"), t("admin.input"), t("admin.output"), t("admin.cost")]}
            >
              {costs.topCandidates.map((c) => (
                <tr key={c.userId}>
                  <td>
                    <p className="font-medium">{c.displayName ?? t("admin.unnamed")}</p>
                    <p className="mt-0.5 text-xs break-all text-ink-3">
                      {c.email ?? (c.telegramUsername ? `@${c.telegramUsername}` : c.userId)}
                    </p>
                  </td>
                  <td className="tabular-nums">{number(c.calls)}</td>
                  <td className="tabular-nums">{number(c.inputTokens)}</td>
                  <td className="tabular-nums">{number(c.outputTokens)}</td>
                  <td className="whitespace-nowrap tabular-nums">{usd(c.estimatedCostUsd)}</td>
                </tr>
              ))}
            </DataTable>
          ) : (
            <p className="py-4 text-sm text-ink-3">{t("admin.noData")}</p>
          )}
        </Panel>

        <Panel
          title={t("admin.storageTitle")}
          note={t("admin.storageBody")}
          action={
            <Button
              variant="secondary"
              onClick={() =>
                downloadCsv(
                  costs.storage.tables,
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
          <div className="mb-5 grid gap-3 sm:grid-cols-3">
            <Stat label={t("admin.databaseSize")} value={bytes(costs.storage.databaseBytes)} note={t("admin.current")} />
            <Stat label={t("admin.documentsVolume")} value={bytes(costs.storage.documentsBytes)} note={t("admin.current")} />
            <Stat label={t("admin.documentsCount")} value={number(costs.storage.documents)} note={t("admin.current")} />
          </div>
          <DataTable label={t("admin.storageTitle")} headers={[t("admin.tableName"), t("admin.tableSize"), t("admin.tableRows")]}>
            {costs.storage.tables.slice(0, 12).map((tbl) => (
              <tr key={tbl.name}>
                <td className="font-mono text-xs">{tbl.name}</td>
                <td className="whitespace-nowrap tabular-nums">{bytes(tbl.bytes)}</td>
                <td className="tabular-nums">{number(tbl.rows)}</td>
              </tr>
            ))}
          </DataTable>
        </Panel>
      </div>

      <Panel
        title={t("admin.costItemsTitle")}
        note={`${t("admin.costItemsBody")} (${locale.toUpperCase()} · 1 USD = ${number(costs.usdUzsRate)} UZS)`}
        action={
          <Button onClick={openCreate}>
            <Icon name="plus" size={16} />
            {t("admin.addCostItem")}
          </Button>
        }
      >
        {items.length ? (
          <DataTable
            label={t("admin.costItemsTitle")}
            headers={[
              t("admin.costName"),
              t("admin.costCategory"),
              t("admin.costAmount"),
              t("admin.usdEquivalent"),
              t("admin.costPeriod"),
              t("admin.startsOn"),
              t("admin.status"),
            ]}
          >
            {items.map((item) => (
              <tr key={item.id}>
                <td>
                  <p className="font-medium">{item.name}</p>
                  {item.notes && <p className="mt-0.5 text-xs text-ink-3">{item.notes}</p>}
                </td>
                <td>{categoryLabel(item.category)}</td>
                <td className="whitespace-nowrap tabular-nums">{item.currency === "USD" ? usd(item.amount) : uzs(item.amount)}</td>
                <td className="whitespace-nowrap tabular-nums">{usd(item.usdEquivalent)}</td>
                <td>{periodLabel(item.period)}</td>
                <td className="whitespace-nowrap">
                  {item.startsOn}
                  {item.endsOn ? ` → ${item.endsOn}` : ""}
                </td>
                <td>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="secondary" onClick={() => openEdit(item)}>
                      {t("admin.editCostItem")}
                    </Button>
                    <Button variant="quiet" onClick={() => setDeleteTarget(item)}>
                      {t("admin.deleteCostItem")}
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </DataTable>
        ) : (
          <p className="py-4 text-sm text-ink-3">{t("admin.noData")}</p>
        )}
      </Panel>

      <SectionNote>{t("admin.estimateNote")}</SectionNote>

      <Dialog.Root open={formOpen} onOpenChange={setFormOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-ink/50" />
          <Dialog.Content className="fixed top-1/2 left-1/2 z-50 max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-card bg-surface p-6 shadow-menu outline-none sm:p-7">
            <Dialog.Title className="font-display text-xl font-medium">
              {form.id ? t("admin.editCostItem") : t("admin.addCostItem")}
            </Dialog.Title>
            <Dialog.Description className="mt-1 text-sm text-ink-3">{t("admin.costItemsBody")}</Dialog.Description>
            <form onSubmit={handleSubmit} className="mt-5 space-y-4">
              {formError && (
                <p role="alert" className="rounded-tile bg-danger-soft px-4 py-3 text-sm text-danger">
                  {formError}
                </p>
              )}
              <label className="block text-sm">
                <span className="font-medium text-ink-2">{t("admin.costName")}</span>
                <input
                  required
                  maxLength={120}
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  className="mt-1.5 h-11 w-full rounded-tile bg-canvas px-4 text-sm"
                />
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-sm">
                  <span className="font-medium text-ink-2">{t("admin.costCategory")}</span>
                  <select
                    value={form.category}
                    onChange={(e) => setForm((f) => ({ ...f, category: e.target.value as FormState["category"] }))}
                    className="mt-1.5 h-11 w-full rounded-tile bg-canvas px-3 text-sm"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {categoryLabel(c)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-sm">
                  <span className="font-medium text-ink-2">{t("admin.costPeriod")}</span>
                  <select
                    value={form.period}
                    onChange={(e) => setForm((f) => ({ ...f, period: e.target.value as FormState["period"] }))}
                    className="mt-1.5 h-11 w-full rounded-tile bg-canvas px-3 text-sm"
                  >
                    {PERIODS.map((p) => (
                      <option key={p} value={p}>
                        {periodLabel(p)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-sm">
                  <span className="font-medium text-ink-2">{t("admin.costAmount")}</span>
                  <input
                    required
                    type="number"
                    min="0.0001"
                    step="any"
                    value={form.amount}
                    onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
                    className="mt-1.5 h-11 w-full rounded-tile bg-canvas px-4 text-sm"
                  />
                </label>
                <label className="block text-sm">
                  <span className="font-medium text-ink-2">{t("admin.costCurrency")}</span>
                  <select
                    value={form.currency}
                    onChange={(e) => setForm((f) => ({ ...f, currency: e.target.value as "USD" | "UZS" }))}
                    className="mt-1.5 h-11 w-full rounded-tile bg-canvas px-3 text-sm"
                  >
                    <option value="USD">USD</option>
                    <option value="UZS">UZS</option>
                  </select>
                </label>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-sm">
                  <span className="font-medium text-ink-2">{t("admin.startsOn")}</span>
                  <input
                    required
                    type="date"
                    value={form.startsOn}
                    onChange={(e) => setForm((f) => ({ ...f, startsOn: e.target.value }))}
                    className="mt-1.5 h-11 w-full rounded-tile bg-canvas px-4 text-sm"
                  />
                </label>
                <label className="block text-sm">
                  <span className="font-medium text-ink-2">{t("admin.endsOn")}</span>
                  <input
                    type="date"
                    value={form.endsOn}
                    onChange={(e) => setForm((f) => ({ ...f, endsOn: e.target.value }))}
                    className="mt-1.5 h-11 w-full rounded-tile bg-canvas px-4 text-sm"
                  />
                </label>
              </div>
              <label className="block text-sm">
                <span className="font-medium text-ink-2">{t("admin.notes")}</span>
                <input
                  maxLength={500}
                  value={form.notes}
                  onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                  className="mt-1.5 h-11 w-full rounded-tile bg-canvas px-4 text-sm"
                />
              </label>
              <div className="flex flex-wrap justify-end gap-2 pt-2">
                <Dialog.Close asChild>
                  <Button type="button" variant="secondary" disabled={busy}>
                    {t("admin.cancel")}
                  </Button>
                </Dialog.Close>
                <Button type="submit" busy={busy}>
                  {busy ? t("admin.saving") : t("admin.save")}
                </Button>
              </div>
            </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title={t("admin.deleteCostItem")}
        description={t("admin.deleteCostConfirm", { name: deleteTarget?.name ?? "" })}
        confirmLabel={deleteMut.isPending ? t("admin.deleting") : t("admin.deleteCostItem")}
        busy={deleteMut.isPending}
        onConfirm={() => void handleDelete()}
      />
    </>
  );
}
