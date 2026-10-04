import { pageCategory } from "./traffic";
import { useEffect } from "react";
import { useRouterState } from "@tanstack/react-router";
import { api } from "@/api/client";
import { readSession, writeSession } from "@/lib/storage";

const key = "ish:analytics-session";
let memory: { id: string; last: number } | null = null;
let lastNavigation = "";

export function TrafficTracker() {
  const location = useRouterState({ select: (state) => state.location });
  useEffect(() => {
    const page = pageCategory(location.pathname);
    if (!page || navigator.doNotTrack === "1" || (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl) return;
    // StrictMode and query-string-only updates must not double-count navigation.
    const navigation = location.pathname;
    if (lastNavigation === navigation) return;
    lastNavigation = navigation;
    const now = Date.now();
    if (!memory) {
      try {
        memory = JSON.parse(readSession(key) ?? "null") as typeof memory;
      } catch {
        /* Invalid storage starts a new visit. */
      }
    }
    if (!memory || typeof memory.id !== "string" || !Number.isFinite(memory.last) || now - memory.last > 30 * 60_000)
      memory = { id: crypto.randomUUID(), last: now };
    memory.last = now;
    writeSession(key, JSON.stringify(memory));
    // Analytics is best effort and never blocks navigation or retries in the background.
    void api.POST("/api/v1/analytics/page-view", { body: { id: crypto.randomUUID(), sessionId: memory.id, page } }).catch(() => undefined);
  }, [location.pathname]);
  return null;
}
