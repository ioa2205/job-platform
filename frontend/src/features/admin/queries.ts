import { useQuery } from "@tanstack/react-query";
import { api, unwrap } from "@/api/client";
import type { paths } from "@/api/schema";

export type Analytics = paths["/api/v1/admin/analytics"]["get"]["responses"][200]["content"]["application/json"];
export function useAnalytics(days: number) {
  return useQuery({
    queryKey: ["admin", "analytics", days],
    queryFn: ({ signal }) => unwrap(api.GET("/api/v1/admin/analytics", { params: { query: { days: days as 7 | 30 | 90 } }, signal })),
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
}
export function useDirectory(q: string, page: number) {
  return useQuery({
    queryKey: ["admin", "directory", q, page],
    queryFn: ({ signal }) => unwrap(api.GET("/api/v1/admin/directory", { params: { query: { q, page } }, signal })),
    staleTime: 30_000,
  });
}
export function useSources() {
  return useQuery({
    queryKey: ["admin", "sources"],
    queryFn: ({ signal }) => unwrap(api.GET("/api/v1/admin/sources", { signal })),
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
}
