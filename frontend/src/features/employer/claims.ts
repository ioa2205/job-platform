import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { api, unwrap } from "@/api/client";
import type { paths } from "@/api/schema";
import { postingKeys } from "./postings";

type List = paths["/api/v1/employer/companies/{companyId}/claimable"]["get"]["responses"][200]["content"]["application/json"];
export type Claimable = List["items"][number];

export const claimKeys = { claimable: (companyId: string) => ["employer", "claimable", companyId] as const };

/** Collected vacancies the company can prove are its own (EMPLOYER_ADMIN_PLAN.md M8). Only for verified companies. */
export const claimableQueryOptions = (companyId: string) =>
  queryOptions({
    queryKey: claimKeys.claimable(companyId),
    queryFn: async () =>
      (await unwrap(api.GET("/api/v1/employer/companies/{companyId}/claimable", { params: { path: { companyId } } }))).items,
    staleTime: 60_000,
  });

/** A claim adds a live posting and takes the vacancy off the list, so both refresh. */
export function useClaimVacancy(companyId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (vacancyId: string) =>
      (await unwrap(api.POST("/api/v1/employer/companies/{companyId}/claims", { params: { path: { companyId } }, body: { vacancyId } })))
        .posting,
    onSettled: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: claimKeys.claimable(companyId) }),
        client.invalidateQueries({ queryKey: postingKeys.all(companyId) }),
      ]);
    },
  });
}

/** Which sentence the note uses: "in Telegram channels" only when every one was collected from a channel. */
export function claimNoteKey(items: Pick<Claimable, "sources">[]): "employer.claims.found" | "employer.claims.foundAnywhere" {
  return items.every((i) => i.sources.length > 0 && i.sources.every((s) => s === "telegram_channel"))
    ? "employer.claims.found"
    : "employer.claims.foundAnywhere";
}

/** Only a verified company that is not suspended may claim; the API answers 403 otherwise, so nothing is asked. */
export function canClaim(company: { verification: string; suspended: boolean } | null | undefined): boolean {
  return !!company && company.verification === "verified" && !company.suspended;
}
