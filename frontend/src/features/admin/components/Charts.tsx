import { useId } from "react";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/cn";
import { DataTable } from "./Primitives";

export type ChartSeries = {
  key: string;
  label: string;
  strokeClass: string;
  dotClass: string;
  fillClass?: string;
};

export type ChartPoint = {
  label: string;
  rawDate?: string;
  values: Record<string, number | null>;
};

export function LineChart({
  title,
  points,
  series,
  area = false,
  formatValue,
}: {
  title: string;
  points: readonly ChartPoint[];
  series: readonly ChartSeries[];
  area?: boolean;
  formatValue?: (v: number) => string;
}) {
  const { t, formatNumber } = useI18n();
  const id = useId();
  const fmt = formatValue ?? ((v: number) => formatNumber(Math.round(v)));

  const allValues = points.flatMap((p) => series.map((s) => p.values[s.key] ?? 0));
  const max = Math.max(1e-9, ...allValues);
  const hasData = allValues.some((v) => v > 0);
  const leftPad = 56;
  const topPad = 14;
  const chartW = 760;
  const chartH = 200;
  const count = Math.max(1, points.length);
  const xAt = (i: number) => (count === 1 ? leftPad + chartW / 2 : leftPad + (i / (count - 1)) * chartW);
  const yAt = (v: number) => topPad + chartH - (v / max) * chartH;
  const tickIdx = count > 2 ? [0, Math.floor((count - 1) / 2), count - 1] : count === 2 ? [0, 1] : [0];

  return (
    <div>
      <div className="mb-5 flex flex-wrap gap-5 text-xs text-ink-2">
        {series.map((s) => (
          <span key={s.key} className="flex items-center gap-2">
            <span className={cn("size-2.5 rounded-full", s.dotClass)} />
            {s.label}
          </span>
        ))}
      </div>
      {hasData ? (
        <svg role="img" aria-labelledby={id} viewBox="0 0 840 250" className="w-full overflow-visible">
          <title id={id}>{title}</title>
          {[0, 0.5, 1].map((ratio) => (
            <g key={ratio}>
              <text x="0" y={yAt(max * ratio) + 4} className="fill-ink-3 text-[11px]">
                {fmt(max * ratio)}
              </text>
              <path d={`M${leftPad} ${yAt(max * ratio)} H830`} className="stroke-ink/5" />
            </g>
          ))}
          {series.map((s) => {
            const coords = points.map((p, i) => ({
              x: xAt(i),
              y: yAt(p.values[s.key] ?? 0),
              v: p.values[s.key],
              label: p.label,
            }));
            const linePath = coords.map((c, idx) => `${idx === 0 ? "M" : "L"}${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(" ");
            const areaPath = `${linePath} L${coords.at(-1)!.x.toFixed(1)} ${topPad + chartH} L${coords[0]!.x.toFixed(1)} ${topPad + chartH} Z`;
            return (
              <g key={s.key}>
                {area && s.fillClass && coords.length > 1 && <path d={areaPath} className={cn(s.fillClass, "opacity-15")} />}
                {coords.length > 1 && (
                  <path d={linePath} fill="none" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className={s.strokeClass} />
                )}
                {coords.map((c, idx) => (
                  <circle key={`${s.key}-${idx}`} cx={c.x} cy={c.y} r={count > 45 ? 2.5 : 3.5} className={s.fillClass ?? s.dotClass}>
                    <title>
                      {c.label}: {s.label} {c.v === null || c.v === undefined ? t("admin.unknown") : fmt(c.v)}
                    </title>
                  </circle>
                ))}
              </g>
            );
          })}
          {tickIdx.map((i, j) => (
            <text
              key={i}
              x={j === tickIdx.length - 1 && tickIdx.length > 1 ? 820 : j === 0 ? leftPad : leftPad + chartW / 2}
              y="242"
              textAnchor={j === tickIdx.length - 1 && tickIdx.length > 1 ? "end" : j === 0 ? "start" : "middle"}
              className="fill-ink-3 text-[12px]"
            >
              {points[i]?.label ?? ""}
            </text>
          ))}
        </svg>
      ) : (
        <div className="flex min-h-24 items-center justify-center rounded-panel bg-canvas p-6 text-center text-sm text-ink-3">
          {t("admin.noDataBody")}
        </div>
      )}
      <details className="mt-5 text-sm">
        <summary className="w-fit cursor-pointer rounded-full py-2 font-medium">{t("admin.viewChartData")}</summary>
        <div className="mt-3">
          <DataTable label={title} headers={[t("admin.date"), ...series.map((s) => s.label)]}>
            {points.map((p, idx) => (
              <tr key={`${p.label}-${idx}`}>
                <td className="whitespace-nowrap">{p.rawDate ?? p.label}</td>
                {series.map((s) => (
                  <td key={s.key} className="tabular-nums">
                    {p.values[s.key] === null ? t("admin.unknown") : fmt(p.values[s.key] ?? 0)}
                  </td>
                ))}
              </tr>
            ))}
          </DataTable>
        </div>
      </details>
    </div>
  );
}

export type StackSegment = {
  key: string;
  label: string;
  fillClass: string;
  dotClass: string;
};

export function StackedBars({
  title,
  points,
  segments,
  formatValue,
}: {
  title: string;
  points: readonly ChartPoint[];
  segments: readonly StackSegment[];
  formatValue?: (v: number) => string;
}) {
  const { t, formatNumber } = useI18n();
  const id = useId();
  const fmt = formatValue ?? ((v: number) => formatNumber(Math.round(v)));

  const totals = points.map((p) => segments.reduce((sum, s) => sum + Math.max(0, p.values[s.key] ?? 0), 0));
  const max = Math.max(1e-9, ...totals);
  const hasData = totals.some((v) => v > 0);
  const leftPad = 56;
  const topPad = 14;
  const width = 770;
  const height = 200;
  const count = Math.max(1, points.length);
  const step = width / count;
  const barW = Math.max(2, step * 0.68);
  const tickIdx = count > 2 ? [0, Math.floor((count - 1) / 2), count - 1] : count === 2 ? [0, 1] : [0];

  return (
    <div>
      <div className="mb-5 flex flex-wrap gap-5 text-xs text-ink-2">
        {segments.map((s) => (
          <span key={s.key} className="flex items-center gap-2">
            <span className={cn("size-2.5 rounded-full", s.dotClass)} />
            {s.label}
          </span>
        ))}
      </div>
      {hasData ? (
        <svg role="img" aria-labelledby={id} viewBox="0 0 840 250" className="w-full overflow-visible">
          <title id={id}>{title}</title>
          {[0, 0.5, 1].map((ratio) => (
            <g key={ratio}>
              <text x="0" y={topPad + height - ratio * height + 4} className="fill-ink-3 text-[11px]">
                {fmt(max * ratio)}
              </text>
              <path d={`M${leftPad} ${topPad + height - ratio * height} H830`} className="stroke-ink/5" />
            </g>
          ))}
          {points.map((p, i) => {
            let accY = topPad + height;
            return (
              <g key={`${p.label}-${i}`}>
                {segments.map((s) => {
                  const val = Math.max(0, p.values[s.key] ?? 0);
                  const segH = (val / max) * height;
                  accY -= segH;
                  if (segH <= 0) return null;
                  return (
                    <rect
                      key={s.key}
                      x={leftPad + i * step + (step - barW) / 2}
                      y={accY}
                      width={barW}
                      height={segH}
                      rx={Math.min(3, barW * 0.15)}
                      className={s.fillClass}
                    >
                      <title>
                        {p.label}: {s.label} {fmt(val)}
                      </title>
                    </rect>
                  );
                })}
              </g>
            );
          })}
          {tickIdx.map((i, j) => (
            <text
              key={i}
              x={j === tickIdx.length - 1 && tickIdx.length > 1 ? 820 : j === 0 ? leftPad : leftPad + width / 2}
              y="242"
              textAnchor={j === tickIdx.length - 1 && tickIdx.length > 1 ? "end" : j === 0 ? "start" : "middle"}
              className="fill-ink-3 text-[12px]"
            >
              {points[i]?.label ?? ""}
            </text>
          ))}
        </svg>
      ) : (
        <div className="flex min-h-24 items-center justify-center rounded-panel bg-canvas p-6 text-center text-sm text-ink-3">
          {t("admin.noDataBody")}
        </div>
      )}
      <details className="mt-5 text-sm">
        <summary className="w-fit cursor-pointer rounded-full py-2 font-medium">{t("admin.viewChartData")}</summary>
        <div className="mt-3">
          <DataTable label={title} headers={[t("admin.date"), ...segments.map((s) => s.label)]}>
            {points.map((p, idx) => (
              <tr key={`${p.label}-${idx}`}>
                <td className="whitespace-nowrap">{p.rawDate ?? p.label}</td>
                {segments.map((s) => (
                  <td key={s.key} className="tabular-nums">
                    {fmt(p.values[s.key] ?? 0)}
                  </td>
                ))}
              </tr>
            ))}
          </DataTable>
        </div>
      </details>
    </div>
  );
}

export function Heatmap({
  title,
  matrix,
  dayLabels,
}: {
  title: string;
  matrix: readonly (readonly number[])[];
  dayLabels: readonly string[];
}) {
  const { t, formatNumber } = useI18n();
  const id = useId();
  const max = Math.max(0, ...matrix.flat());
  const cellW = 30;
  const cellH = 26;
  const gap = 3;
  const leftPad = 48;
  const topPad = 24;

  const cellClass = (val: number) => {
    if (!max || val === 0) return "fill-canvas";
    const r = val / max;
    if (r >= 0.75) return "fill-ink";
    if (r >= 0.45) return "fill-lime-deep";
    if (r >= 0.2) return "fill-lime";
    return "fill-lime-soft";
  };

  return (
    <div>
      {max > 0 ? (
        <div className="overflow-x-auto">
          <svg
            role="img"
            aria-labelledby={id}
            viewBox={`0 0 ${leftPad + 24 * (cellW + gap) + 8} ${topPad + 7 * (cellH + gap) + 8}`}
            className="w-full min-w-[640px]"
          >
            <title id={id}>{title}</title>
            {Array.from({ length: 24 }, (_, hour) => (
              <text key={hour} x={leftPad + hour * (cellW + gap) + cellW / 2} y="14" textAnchor="middle" className="fill-ink-3 text-[10px]">
                {hour % 3 === 0 ? String(hour).padStart(2, "0") : ""}
              </text>
            ))}
            {dayLabels.slice(0, 7).map((dayLabel, dow) => (
              <g key={dayLabel}>
                <text x="0" y={topPad + dow * (cellH + gap) + cellH * 0.65} className="fill-ink-3 text-[11px] font-medium">
                  {dayLabel}
                </text>
                {Array.from({ length: 24 }, (_, hour) => {
                  const val = matrix[dow]?.[hour] ?? 0;
                  return (
                    <rect
                      key={`${dow}-${hour}`}
                      x={leftPad + hour * (cellW + gap)}
                      y={topPad + dow * (cellH + gap)}
                      width={cellW}
                      height={cellH}
                      rx={5}
                      className={cellClass(val)}
                    >
                      <title>
                        {dayLabel} {String(hour).padStart(2, "0")}:00 — {formatNumber(val)}
                      </title>
                    </rect>
                  );
                })}
              </g>
            ))}
          </svg>
        </div>
      ) : (
        <div className="flex min-h-24 items-center justify-center rounded-panel bg-canvas p-6 text-center text-sm text-ink-3">
          {t("admin.noDataBody")}
        </div>
      )}
      <details className="mt-5 text-sm">
        <summary className="w-fit cursor-pointer rounded-full py-2 font-medium">{t("admin.viewChartData")}</summary>
        <div className="mt-3">
          <DataTable label={title} headers={[t("admin.date"), "00–05", "06–11", "12–17", "18–23"]}>
            {dayLabels.slice(0, 7).map((dayLabel, dow) => {
              const row = matrix[dow] ?? [];
              const sliceSum = (a: number, b: number) => row.slice(a, b).reduce((s, v) => s + v, 0);
              return (
                <tr key={dayLabel}>
                  <td className="font-medium">{dayLabel}</td>
                  <td className="tabular-nums">{formatNumber(sliceSum(0, 6))}</td>
                  <td className="tabular-nums">{formatNumber(sliceSum(6, 12))}</td>
                  <td className="tabular-nums">{formatNumber(sliceSum(12, 18))}</td>
                  <td className="tabular-nums">{formatNumber(sliceSum(18, 24))}</td>
                </tr>
              );
            })}
          </DataTable>
        </div>
      </details>
    </div>
  );
}

export function Funnel({ title, stages }: { title: string; stages: ReadonlyArray<{ step: string; label: string; count: number }> }) {
  const { t, formatNumber } = useI18n();
  const id = useId();
  const top = Math.max(1, stages[0]?.count ?? 0);

  if (!stages.length) return <p className="py-4 text-sm text-ink-3">{t("admin.noData")}</p>;

  return (
    <div>
      <svg role="img" aria-labelledby={id} viewBox={`0 0 840 ${stages.length * 36 + 10}`} className="w-full overflow-visible">
        <title id={id}>{title}</title>
        {stages.map((s, idx) => {
          const prev = idx > 0 ? stages[idx - 1]!.count : s.count;
          const stepPct = prev > 0 ? Math.round((s.count / prev) * 1000) / 10 : 0;
          const overallPct = top > 0 ? Math.round((s.count / top) * 1000) / 10 : 0;
          const barMax = 440;
          const barW = Math.max(s.count > 0 ? 4 : 0, (s.count / top) * barMax);
          const y = idx * 36 + 6;
          return (
            <g key={s.step}>
              <text x="0" y={y + 17} className="fill-ink text-[12px] font-medium">
                {s.label}
              </text>
              <rect x="210" y={y + 4} width={barMax} height="18" rx="9" className="fill-canvas" />
              {barW > 0 && (
                <rect x="210" y={y + 4} width={barW} height="18" rx="9" className="fill-lime-deep">
                  <title>
                    {s.label}: {formatNumber(s.count)} ({overallPct}%)
                  </title>
                </rect>
              )}
              <text x="665" y={y + 17} className="fill-ink text-[12px] font-semibold tabular-nums">
                {formatNumber(s.count)}
              </text>
              <text x="835" y={y + 17} textAnchor="end" className="fill-ink-3 text-[11px] tabular-nums">
                {idx === 0 ? "100%" : `${stepPct}% · ${overallPct}%`}
              </text>
            </g>
          );
        })}
      </svg>
      <details className="mt-5 text-sm">
        <summary className="w-fit cursor-pointer rounded-full py-2 font-medium">{t("admin.viewChartData")}</summary>
        <div className="mt-3">
          <DataTable
            label={title}
            headers={[t("admin.step"), t("admin.candidates"), t("admin.stepConversion"), t("admin.overallConversion")]}
          >
            {stages.map((s, idx) => {
              const prev = idx > 0 ? stages[idx - 1]!.count : s.count;
              const stepPct = prev > 0 ? `${Math.round((s.count / prev) * 1000) / 10}%` : "—";
              const overallPct = stages[0]!.count > 0 ? `${Math.round((s.count / stages[0]!.count) * 1000) / 10}%` : "—";
              return (
                <tr key={s.step}>
                  <td className="font-medium">{s.label}</td>
                  <td className="tabular-nums">{formatNumber(s.count)}</td>
                  <td className="tabular-nums">{idx === 0 ? "100%" : stepPct}</td>
                  <td className="tabular-nums">{overallPct}</td>
                </tr>
              );
            })}
          </DataTable>
        </div>
      </details>
    </div>
  );
}

export function CohortGrid({ rows }: { rows: ReadonlyArray<{ cohortWeek: string; size: number; weeks: readonly number[] }> }) {
  const { t, formatNumber } = useI18n();
  if (!rows.length) return <p className="py-4 text-sm text-ink-3">{t("admin.retentionUnavailable")}</p>;
  const maxWeeks = Math.max(1, ...rows.map((r) => r.weeks.length));
  const tone = (pct: number | undefined) => {
    if (pct === undefined) return "text-ink-4";
    if (pct >= 50) return "bg-lime text-ink font-semibold";
    if (pct >= 25) return "bg-lime-soft text-lime-ink font-medium";
    if (pct > 0) return "bg-canvas text-ink";
    return "bg-canvas/40 text-ink-3";
  };

  return (
    <div
      role="region"
      aria-label={t("admin.retentionTitle")}
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabIndex={0}
      className="overflow-x-auto rounded-tile focus-visible:outline-2 focus-visible:outline-lime-deep"
    >
      <table className="w-full min-w-[540px] text-left text-xs">
        <thead>
          <tr className="bg-canvas text-ink-3">
            <th scope="col" className="px-3 py-2.5 font-medium whitespace-nowrap">
              {t("admin.cohortWeek")}
            </th>
            <th scope="col" className="px-3 py-2.5 font-medium whitespace-nowrap">
              {t("admin.cohortSize")}
            </th>
            {Array.from({ length: maxWeeks }, (_, i) => (
              <th scope="col" key={i} className="px-2 py-2.5 text-center font-medium whitespace-nowrap">
                {t("admin.weekN", { n: i })}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.cohortWeek} className="border-t border-ink/5">
              <td className="px-3 py-2.5 font-medium whitespace-nowrap">{r.cohortWeek}</td>
              <td className="px-3 py-2.5 tabular-nums">{formatNumber(r.size)}</td>
              {Array.from({ length: maxWeeks }, (_, w) => {
                const val = r.weeks[w];
                return (
                  <td key={w} className="p-1 text-center">
                    <span className={cn("inline-block min-w-11 rounded-md px-1.5 py-1 tabular-nums", tone(val))}>
                      {val === undefined ? "—" : `${formatNumber(val)}%`}
                    </span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ShareBar({ segments }: { segments: ReadonlyArray<{ key: string; label: string; count: number; bgClass: string }> }) {
  const { t, formatNumber } = useI18n();
  const total = segments.reduce((sum, s) => sum + s.count, 0);
  if (!total) return <p className="py-3 text-sm text-ink-3">{t("admin.noData")}</p>;
  return (
    <div className="space-y-3">
      <div className="flex h-3 w-full overflow-hidden rounded-full bg-canvas" role="presentation">
        {segments
          .filter((s) => s.count > 0)
          .map((s) => (
            <div
              key={s.key}
              className={cn("h-full", s.bgClass)}
              style={{ width: `${(s.count / total) * 100}%` }}
              title={`${s.label}: ${formatNumber(s.count)} (${Math.round((s.count / total) * 1000) / 10}%)`}
            />
          ))}
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-ink-2">
        {segments.map((s) => {
          const pct = Math.round((s.count / total) * 1000) / 10;
          return (
            <span key={s.key} className="flex items-center gap-2">
              <span className={cn("size-2.5 rounded-full", s.bgClass)} />
              <span>{s.label}</span>
              <span className="font-semibold text-ink tabular-nums">
                {formatNumber(s.count)} ({pct}%)
              </span>
            </span>
          );
        })}
      </div>
    </div>
  );
}
