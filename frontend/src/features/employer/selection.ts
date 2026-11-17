import { useCallback, useSyncExternalStore } from "react";
import { readStored, writeStored } from "@/lib/storage";
import type { CompanySummary } from "./types";

const KEY = "employer.company";
const listeners = new Set<() => void>();

/** The company the workspace shows: the one chosen on this device if the person still belongs to it, else the first. */
export function pickCompany<T extends Pick<CompanySummary, "id">>(companies: readonly T[], storedId: string | null): T | null {
  return companies.find((c) => c.id === storedId) ?? companies[0] ?? null;
}

/** Remembers the chosen company on this device (an id only, never company data). */
export function chooseCompany(id: string | null): void {
  writeStored(KEY, id);
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useSelectedCompany(companies: readonly CompanySummary[]): CompanySummary | null {
  const stored = useSyncExternalStore(
    subscribe,
    () => readStored(KEY),
    () => null,
  );
  return pickCompany(companies, stored);
}

export function useChooseCompany() {
  return useCallback((id: string) => chooseCompany(id), []);
}
