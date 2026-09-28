import { useSyncExternalStore } from "react";

/**
 * Screen-reader announcements for changes that happen without a page change (pause, resume, saved).
 * <LiveRegion /> renders the latest message in a polite live region.
 */
let current = { message: "", id: 0 };
const listeners = new Set<() => void>();

export function announce(message: string): void {
  current = { message, id: current.id + 1 };
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useAnnouncement() {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => current,
  );
}
