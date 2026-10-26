import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { api, unwrap } from "@/api/client";
import type { CatalogueRefresh } from "@/api/types";
import { profileKeys } from "@/features/onboarding/queries";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { jobsKeys } from "./queries";

// Query-scoped windows survive filter changes/remounts and disappear with the cache entry.
const pendingWindows = new WeakMap<object, number>();

/** Rapid polling is bounded by monotonic time; idle updates remain inexpensive status reads. */
export function cataloguePollInterval(
  state: CatalogueRefresh["state"] | undefined,
  startedAt: number | null,
  now = performance.now(),
): number | false {
  if (!state) return false;
  if ((state === "queued" || state === "running") && (startedAt === null || now - startedAt < 180_000)) return 3000;
  return 30_000;
}

export function useCatalogueRefresh(initial: CatalogueRefresh | undefined) {
  const client = useQueryClient();
  const { t } = useI18n();
  const revision = useRef<string | null | undefined>(undefined);
  const query = useQuery({
    queryKey: jobsKeys.refresh,
    queryFn: ({ signal }) => unwrap(api.GET("/api/v1/feed/refresh", { signal })),
    enabled: initial !== undefined,
    staleTime: 0,
    refetchInterval: (q) => {
      const state = q.state.data?.state ?? initial?.state;
      if (state === "queued" || state === "running") {
        if (!pendingWindows.has(q)) pendingWindows.set(q, performance.now());
      } else pendingWindows.delete(q);
      if (q.state.error) return 30_000;
      return cataloguePollInterval(state, pendingWindows.get(q) ?? null);
    },
    refetchIntervalInBackground: false,
  });
  const info = query.data ?? initial;
  const pending = info?.state === "queued" || info?.state === "running";
  useEffect(() => {
    if (initial && client.getQueryData(jobsKeys.refresh) === undefined) client.setQueryData(jobsKeys.refresh, initial);
  }, [client, initial]);
  useEffect(() => {
    if (!info) return;
    if (revision.current !== undefined && revision.current !== info.revision) {
      void client.invalidateQueries({ queryKey: jobsKeys.feeds });
      void client.invalidateQueries({ queryKey: profileKeys.today });
      void client.invalidateQueries({ queryKey: ["daily-plan"] });
      announce(t("feedRefresh.updated"));
    }
    revision.current = info.revision;
  }, [client, info, t]);
  const retry = useMutation({
    mutationFn: () => unwrap(api.POST("/api/v1/feed/refresh")),
    onSuccess: (data) => {
      client.setQueryData(jobsKeys.refresh, data);
      void client.invalidateQueries({ queryKey: jobsKeys.feeds });
    },
  });
  return {
    info,
    pending,
    failed: query.isError || (retry.isError && retry.submittedAt >= query.dataUpdatedAt) || info?.state === "failed",
    retry,
  };
}
