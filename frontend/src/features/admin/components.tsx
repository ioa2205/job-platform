import { useId, type ReactNode } from "react";
import { useI18n, localeInfo } from "@/i18n";
import { cn } from "@/lib/cn";
import type { Analytics } from "./queries";

export function Panel({ title, note, children, className }: { title: string; note?: string; children: ReactNode; className?: string }) {
  return (
    <section className={cn("min-w-0 rounded-card bg-surface p-5 sm:p-7", className)}>
      <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
      {note && <p className="mt-2 max-w-3xl text-sm leading-relaxed text-ink-3">{note}</p>}
      <div className="mt-6">{children}</div>
    </section>
  );
}

export function Stat({ label, value, note, accent = false }: { label: string; value: string; note: string; accent?: boolean }) {
  return (
    <div className={cn("flex min-w-0 flex-col rounded-card p-5 sm:p-6", accent ? "bg-lime" : "bg-surface")}>
      <p className="text-sm font-medium text-ink-2">{label}</p>
      <p
        className={cn(
          "my-3 font-display leading-tight font-medium tracking-tight tabular-nums",
          value.length > 14
            ? "text-base"
            : value.length > 10
              ? "text-xl"
              : value.length > 7
                ? "text-2xl"
                : "text-[clamp(1.6rem,3vw,2.5rem)]",
        )}
      >
        {value}
      </p>
      <p className="mt-auto text-xs text-ink-3">{note}</p>
    </div>
  );
}

export function DataTable({ label, headers, children }: { label: string; headers: string[]; children: ReactNode }) {
  return (
    <div
      role="region"
      aria-label={label}
      // Horizontal overflow must be keyboard-scrollable, including when the table has no links.
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabIndex={0}
      className="overflow-x-auto rounded-tile focus-visible:outline-2 focus-visible:outline-lime-deep"
    >
      <table className={cn("w-full text-left text-sm [&_td]:min-w-28", headers.length > 3 && "min-w-[640px]")}>
        <caption className="sr-only">{label}</caption>
        <thead>
          <tr className="bg-canvas text-xs text-ink-3">
            {headers.map((h, i) => (
              <th scope="col" key={`${h}-${i}`} className="px-4 py-3 font-medium whitespace-nowrap">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="[&_td]:px-4 [&_td]:py-4 [&_tr:nth-child(even)]:bg-canvas/50">{children}</tbody>
      </table>
    </div>
  );
}

export function Bars({ items, label }: { items: { name: string; count: number }[]; label: (name: string) => string }) {
  const { formatNumber, t } = useI18n();
  const max = Math.max(1, ...items.map((i) => i.count));
  if (!items.length) return <p className="py-4 text-sm text-ink-3">{t("admin.noData")}</p>;
  return (
    <ul className="space-y-5">
      {items.map((i) => (
        <li key={i.name}>
          <div className="mb-2 flex justify-between gap-4 text-sm">
            <span>{label(i.name)}</span>
            <span className="font-semibold tabular-nums">{formatNumber(i.count)}</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-canvas">
            <div className="h-full rounded-full bg-lime-deep" style={{ width: `${(i.count / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export function Trend({ data, mode = "traffic" }: { data: Analytics; mode?: "traffic" | "tokens" }) {
  const { t, formatNumber, locale } = useI18n();
  const id = useId();
  const series = mode === "traffic" ? (["visits", "registrations"] as const) : (["inputTokens", "outputTokens"] as const);
  const names = mode === "traffic" ? [t("admin.visits"), t("admin.registrations")] : [t("admin.input"), t("admin.output")];
  const max = Math.max(1, ...data.daily.flatMap((d) => [d[series[0]] ?? 0, d[series[1]] ?? 0]));
  const width = 780,
    height = 210,
    step = width / data.daily.length;
  const date = (value: string) =>
    new Intl.DateTimeFormat(localeInfo[locale].tag, { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(value));
  const hasData = data.daily.some((d) => d[series[0]] || d[series[1]]);
  return (
    <div>
      <div className="mb-5 flex flex-wrap gap-5 text-xs text-ink-2">
        {names.map((name, i) => (
          <span key={name} className="flex items-center gap-2">
            <span className={cn("size-2.5 rounded-full", i === 0 ? "bg-lime-deep" : "bg-apricot-deep")} />
            {name}
          </span>
        ))}
      </div>
      {hasData ? (
        <svg role="img" aria-labelledby={id} viewBox="0 0 840 260" className="w-full overflow-visible">
          <title id={id}>{mode === "traffic" ? t("admin.growth") : t("admin.tokensChart")}</title>
          {[0, 0.5, 1].map((ratio) => (
            <g key={ratio}>
              <text x="0" y={height - ratio * height + 14} className="fill-ink-3 text-[11px]">
                {formatNumber(Math.round(max * ratio))}
              </text>
              <path d={`M50 ${height - ratio * height + 10} H835`} className="stroke-ink/5" />
            </g>
          ))}
          {data.daily.map((d, i) => (
            <g key={d.date}>
              {series.map((s, k) => (
                <rect
                  key={s}
                  x={50 + i * step + k * step * 0.38}
                  y={10 + height - ((d[s] ?? 0) / max) * height}
                  width={Math.max(1, step * 0.32)}
                  height={((d[s] ?? 0) / max) * height}
                  rx={Math.min(3, step * 0.1)}
                  className={k === 0 ? "fill-lime-deep" : "fill-apricot-deep"}
                >
                  <title>
                    {date(d.date)}: {names[k]} {d[s] === null ? t("admin.unknown") : formatNumber(d[s])}
                  </title>
                </rect>
              ))}
            </g>
          ))}
          {[0, Math.floor((data.daily.length - 1) / 2), data.daily.length - 1].map((i, j) => (
            <text
              key={i}
              x={j === 2 ? 830 : j === 0 ? 50 : 440}
              y="248"
              textAnchor={j === 2 ? "end" : j === 0 ? "start" : "middle"}
              className="fill-ink-3 text-[12px]"
            >
              {date(data.daily[i]!.date)}
            </text>
          ))}
        </svg>
      ) : (
        <div className="flex min-h-44 items-center justify-center rounded-panel bg-canvas p-6 text-center text-sm text-ink-3">
          {t("admin.noDataBody")}
        </div>
      )}
      <details className="mt-5 text-sm">
        <summary className="w-fit cursor-pointer rounded-full py-2 font-medium">{t("admin.viewTable")}</summary>
        <div className="mt-3">
          <DataTable label={t("admin.viewTable")} headers={[t("admin.date"), ...names]}>
            {data.daily.map((d) => (
              <tr key={d.date}>
                <td className="whitespace-nowrap">{date(d.date)}</td>
                <td>{d[series[0]] === null ? t("admin.unknown") : formatNumber(d[series[0]] ?? 0)}</td>
                <td>{d[series[1]] === null ? t("admin.unknown") : formatNumber(d[series[1]] ?? 0)}</td>
              </tr>
            ))}
          </DataTable>
        </div>
      </details>
    </div>
  );
}
