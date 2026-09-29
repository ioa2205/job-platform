import { useState } from "react";
import type { OffersView } from "@/api/types";
import { Button } from "@/components/Button";
import { QueryState } from "@/components/States";
import { formatSalary } from "@/features/jobs/format";
import { groupDigits, salaryDigits } from "@/features/onboarding/preferences";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { errorMessage } from "@/lib/errorMessage";
import { useOffers, useSaveOffer, type OfferInput } from "./queries";

type OfferItem = OffersView["items"][number];
const money = (n: number, i18n: ReturnType<typeof useI18n>) =>
  formatSalary({ salaryMin: n, salaryMax: n, salaryCurrency: "UZS", salaryPeriod: "month" }, i18n)?.amount ?? i18n.formatNumber(n);

export function OfferComparison({ item, minimum }: { item: OfferItem; minimum: number | null }) {
  const i18n = useI18n();
  const { t } = i18n;
  const market = item.market;
  const width = market ? Math.max(1, market.p75 - market.p25) : 1;
  const marker = market && item.monthlyUzs !== null ? Math.max(0, Math.min(100, ((item.monthlyUzs - market.p25) / width) * 100)) : null;
  return (
    <div className="rounded-panel bg-canvas p-5">
      <h3 className="font-semibold">{t("applications.offer.comparison")}</h3>
      {item.monthlyUzs !== null && (
        <p className="mt-3 text-xl font-semibold tabular-nums">
          {t("applications.offer.monthly", { amount: money(item.monthlyUzs, i18n) })}
        </p>
      )}
      {minimum !== null && <p className="mt-1 text-sm text-ink-3">{t("applications.offer.minimum", { amount: money(minimum, i18n) })}</p>}
      {market ? (
        <>
          <div className="relative mt-6 h-2 rounded-full bg-ink/15">
            <span className="absolute top-0 bottom-0 left-1/2 w-1 rounded-full bg-ink/40" />
            <span
              className={`absolute -top-1 h-4 w-2 rounded-full ${minimum !== null && item.monthlyUzs !== null && item.monthlyUzs < minimum ? "bg-apricot-deep" : "bg-ink"}`}
              style={{ left: `${marker ?? 50}%` }}
            />
          </div>
          <div className="mt-2 flex justify-between gap-2 text-xs text-ink-3">
            <span>{money(market.p25, i18n)}</span>
            <span>{money(market.median, i18n)}</span>
            <span>{money(market.p75, i18n)}</span>
          </div>
          <p className="mt-3 text-sm text-ink-3">{t("applications.offer.market", { sample: market.sample })}</p>
        </>
      ) : (
        <p className="mt-3 text-sm text-ink-3">{t("applications.offer.noMarket")}</p>
      )}
      {item.points.length > 0 && (
        <ul className="mt-4 space-y-2 text-sm">
          {item.points.map((point, index) => (
            <li key={index}>
              {i18n.tCode("applications.offerPoint", point.code, {
                ...(point.params ?? {}),
                ...(point.params?.minimum !== undefined ? { minimum: money(Number(point.params.minimum), i18n) } : {}),
                ...(point.params?.target !== undefined ? { target: money(Number(point.params.target), i18n) } : {}),
              }) ?? t("applications.offerPoint.fallback")}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function OfferCard({ id }: { id: string }) {
  const offers = useOffers();
  return (
    <QueryState query={offers}>
      {(view) => {
        const item = view.items.find((entry) => entry.applicationId === id);
        return <OfferEditor key={`${id}-${JSON.stringify(item?.offer)}`} id={id} item={item} minimum={view.minimumMonthlyUzs} />;
      }}
    </QueryState>
  );
}

function OfferEditor({ id, item, minimum }: { id: string; item?: OfferItem; minimum: number | null }) {
  const i18n = useI18n();
  const { t } = i18n;
  const save = useSaveOffer(id);
  const current = item?.offer as Partial<OfferInput> | null | undefined;
  const [salary, setSalary] = useState(current?.salary?.toString() ?? "");
  const [currency, setCurrency] = useState<OfferInput["currency"]>(current?.currency ?? "UZS");
  const [period, setPeriod] = useState<OfferInput["period"]>(current?.period ?? "month");
  const [gross, setGross] = useState<boolean | null>(current?.gross ?? null);
  const [startDate, setStartDate] = useState(current?.startDate ?? "");
  const [deadline, setDeadline] = useState(current?.deadline ?? "");
  const [notes, setNotes] = useState(current?.notes ?? "");
  return (
    <section className="rounded-card bg-surface p-6 sm:p-8">
      <h2 className="text-xl font-semibold">{t("applications.offer.title")}</h2>
      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <label className="text-sm font-semibold">
          {t("applications.offer.salary")}
          <input
            inputMode="numeric"
            className="mt-2 block w-full rounded-panel bg-canvas px-4 py-3 font-normal"
            value={groupDigits(salary)}
            onChange={(event) => setSalary(salaryDigits(event.target.value))}
          />
        </label>
        <label className="text-sm font-semibold">
          {t("applications.offer.currency")}
          <select
            className="mt-2 block w-full rounded-panel bg-canvas px-4 py-3 font-normal"
            value={currency}
            onChange={(event) => setCurrency(event.target.value as OfferInput["currency"])}
          >
            {(["UZS", "USD", "EUR", "RUB"] as const).map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </label>
        <label className="text-sm font-semibold">
          {t("applications.offer.period")}
          <select
            className="mt-2 block w-full rounded-panel bg-canvas px-4 py-3 font-normal"
            value={period}
            onChange={(event) => setPeriod(event.target.value as OfferInput["period"])}
          >
            {(["month", "hour", "day", "week", "year", "project"] as const).map((value) => (
              <option key={value} value={value}>
                {t(`money.period.${value}`)}
              </option>
            ))}
          </select>
        </label>
        <div className="flex flex-wrap items-end gap-2">
          {([true, false, null] as const).map((value, index) => (
            <Button
              key={index}
              variant={gross === value ? "primary" : "secondary"}
              aria-pressed={gross === value}
              onClick={() => setGross(value)}
            >
              {t(
                value === true
                  ? "applications.offer.beforeTax"
                  : value === false
                    ? "applications.offer.afterTax"
                    : "applications.offer.notSaid",
              )}
            </Button>
          ))}
        </div>
        <label className="text-sm font-semibold">
          {t("applications.offer.start")}
          <input
            type="date"
            className="mt-2 block w-full rounded-panel bg-canvas px-4 py-3 font-normal"
            value={startDate}
            onChange={(event) => setStartDate(event.target.value)}
          />
        </label>
        <label className="text-sm font-semibold">
          {t("applications.offer.deadline")}
          <input
            type="date"
            className="mt-2 block w-full rounded-panel bg-canvas px-4 py-3 font-normal"
            value={deadline}
            onChange={(event) => setDeadline(event.target.value)}
          />
        </label>
        <label className="text-sm font-semibold sm:col-span-2">
          {t("applications.offer.notes")}
          <textarea
            className="mt-2 block w-full rounded-panel bg-canvas p-4 font-normal"
            value={notes}
            maxLength={2000}
            onChange={(event) => setNotes(event.target.value)}
          />
        </label>
      </div>
      <Button
        className="mt-5"
        busy={save.isPending}
        onClick={() =>
          save.mutate(
            {
              salary: salary ? Number(salary) : null,
              currency,
              period,
              gross,
              startDate: startDate || null,
              deadline: deadline || null,
              notes: notes.trim() || null,
            },
            { onSuccess: () => announce(t("applications.offer.saved")) },
          )
        }
      >
        {t("applications.offer.save")}
      </Button>
      {save.error && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {errorMessage(i18n, save.error)}
        </p>
      )}
      {item && (
        <div className="mt-8">
          <OfferComparison item={item} minimum={minimum} />
        </div>
      )}
    </section>
  );
}
