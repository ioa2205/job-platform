import type { SourcesReport } from "./queries";

type Source = SourcesReport["items"][number];

/** An enabled source with no successful collection for this long is shown as stale, not "No recent failures". */
export const STALE_AFTER_MS = 48 * 60 * 60 * 1000;

/**
 * Days since the last successful collection when an enabled, collecting source has gone quiet; `null` when it is fine,
 * disabled, failing (shown as failing instead) or the manual source, which never collects. `Infinity` means never.
 */
export function staleDays(source: Source, now: Date): number | null {
  if (!source.enabled || source.kind === "manual" || source.consecutiveFailures > 0) return null;
  if (!source.lastSuccessAt) return Number.POSITIVE_INFINITY;
  const age = now.getTime() - new Date(source.lastSuccessAt).getTime();
  return age > STALE_AFTER_MS ? Math.floor(age / (24 * 60 * 60 * 1000)) : null;
}
