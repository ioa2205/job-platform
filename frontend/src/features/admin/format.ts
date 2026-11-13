import { localeInfo, type Locale } from "@/i18n";

export function formatUsd(locale: Locale, value: number | null, fallback = "—"): string {
  if (value === null || Number.isNaN(value)) return fallback;
  const maxDigits = value > 0 && value < 0.01 ? 6 : 4;
  return new Intl.NumberFormat(localeInfo[locale].tag, {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: maxDigits,
  }).format(value);
}

export function formatBytes(locale: Locale, bytes: number | null, fallback = "—"): string {
  if (bytes === null || Number.isNaN(bytes) || bytes < 0) return fallback;
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let val = bytes / 1024;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  const formatted = new Intl.NumberFormat(localeInfo[locale].tag, {
    minimumFractionDigits: 0,
    maximumFractionDigits: val >= 100 ? 0 : val >= 10 ? 1 : 2,
  }).format(val);
  return `${formatted} ${units[idx]}`;
}

export function formatDuration(seconds: number | null, fallback = "—"): string {
  if (seconds === null || Number.isNaN(seconds) || seconds < 0) return fallback;
  const s = Math.round(seconds);
  if (s < 60) return `${s}s`;
  const mins = Math.floor(s / 60);
  const remS = s % 60;
  if (mins < 60) return remS ? `${mins}m ${remS}s` : `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remM = mins % 60;
  if (hrs < 24) return remM ? `${hrs}h ${remM}m` : `${hrs}h`;
  const days = Math.floor(hrs / 24);
  const remH = hrs % 24;
  return remH ? `${days}d ${remH}h` : `${days}d`;
}

export function formatMs(ms: number | null, fallback = "—"): string {
  if (ms === null || Number.isNaN(ms) || ms < 0) return fallback;
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

export function formatPercent(locale: Locale, value: number | null, isFraction = true, fallback = "—"): string {
  if (value === null || Number.isNaN(value)) return fallback;
  const pct = isFraction ? value * 100 : value;
  const formatted = new Intl.NumberFormat(localeInfo[locale].tag, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 1,
  }).format(pct);
  return `${formatted}%`;
}

export type DeltaResult = {
  direction: "up" | "down" | "flat";
  pct: number | null;
  diff: number;
};

export function computeDelta(current: number | null, previous: number | null): DeltaResult | null {
  if (current === null || previous === null || Number.isNaN(current) || Number.isNaN(previous)) return null;
  const diff = current - previous;
  if (previous === 0) {
    if (diff === 0) return { direction: "flat", pct: 0, diff: 0 };
    return { direction: diff > 0 ? "up" : "down", pct: null, diff };
  }
  const pct = Math.round((diff / Math.abs(previous)) * 1000) / 10;
  const direction = diff > 0 ? "up" : diff < 0 ? "down" : "flat";
  return { direction, pct, diff };
}
