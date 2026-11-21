import { queryOptions } from "@tanstack/react-query";
import { api, unwrap } from "@/api/client";
import { retryDatabaseWake } from "@/features/landing/queries";

/** A verified company's public page (HIRING_PLAN.md H11), readable signed out. */
export function publicCompanyQueryOptions(slug: string) {
  return queryOptions({
    queryKey: ["public-company", slug],
    queryFn: ({ signal }) => unwrap(api.GET("/api/v1/public/companies/{slug}", { params: { path: { slug } }, signal })),
    staleTime: 60_000,
    retry: (count: number, error: Error) => retryDatabaseWake(count, error),
    retryDelay: 1000,
    refetchOnWindowFocus: false,
  });
}
