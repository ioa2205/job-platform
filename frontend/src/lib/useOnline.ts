import { onlineManager } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";

/** Online state as TanStack Query sees it, so banners and paused queries always agree. */
export function useOnline(): boolean {
  return useSyncExternalStore(
    (listener) => onlineManager.subscribe(listener),
    () => onlineManager.isOnline(),
    () => true,
  );
}
