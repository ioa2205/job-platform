import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, unwrap } from "@/api/client";
import type { paths } from "@/api/schema";

export type Analytics = paths["/api/v1/admin/analytics"]["get"]["responses"][200]["content"]["application/json"];
export type DirectoryReport = paths["/api/v1/admin/directory"]["get"]["responses"][200]["content"]["application/json"];
export type DirectoryQueryParams = NonNullable<paths["/api/v1/admin/directory"]["get"]["parameters"]["query"]>;
export type DirectoryItem = DirectoryReport["items"][number];

export type CostsReport = paths["/api/v1/admin/costs"]["get"]["responses"][200]["content"]["application/json"];
export type CostItemsReport = paths["/api/v1/admin/cost-items"]["get"]["responses"][200]["content"]["application/json"];
export type CostItem = CostItemsReport["items"][number];
export type CostItemCreateInput = paths["/api/v1/admin/cost-items"]["post"]["requestBody"]["content"]["application/json"];
export type CostItemUpdateInput = paths["/api/v1/admin/cost-items/{id}"]["patch"]["requestBody"]["content"]["application/json"];

export type AiReport = paths["/api/v1/admin/ai"]["get"]["responses"][200]["content"]["application/json"];
export type GrowthReport = paths["/api/v1/admin/growth"]["get"]["responses"][200]["content"]["application/json"];
export type MarketplaceReport = paths["/api/v1/admin/marketplace"]["get"]["responses"][200]["content"]["application/json"];
export type SystemReport = paths["/api/v1/admin/system"]["get"]["responses"][200]["content"]["application/json"];
export type AuditReport = paths["/api/v1/admin/audit"]["get"]["responses"][200]["content"]["application/json"];
export type UserDetailReport = paths["/api/v1/admin/users/{id}/detail"]["get"]["responses"][200]["content"]["application/json"];

export type SourcesReport = paths["/api/v1/admin/sources"]["get"]["responses"][200]["content"]["application/json"];
export type AddSourceInput = paths["/api/v1/admin/sources"]["post"]["requestBody"]["content"]["application/json"];
export type ListingsReport = paths["/api/v1/admin/listings"]["get"]["responses"][200]["content"]["application/json"];
export type ListingStatus = NonNullable<NonNullable<paths["/api/v1/admin/listings"]["get"]["parameters"]["query"]>["status"]>;
export type ChannelsReport = paths["/api/v1/admin/channels"]["get"]["responses"][200]["content"]["application/json"];
export type SendingChannel = paths["/api/v1/admin/channels/{channel}/reset"]["post"]["parameters"]["path"]["channel"];

export function useAnalytics(days: number) {
  return useQuery({
    queryKey: ["admin", "analytics", days],
    queryFn: ({ signal }) => unwrap(api.GET("/api/v1/admin/analytics", { params: { query: { days } }, signal })),
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
}

export function useDirectory(filtersOrQuery: string | DirectoryQueryParams, pageArg = 1) {
  const query: DirectoryQueryParams = typeof filtersOrQuery === "string" ? { q: filtersOrQuery, page: pageArg } : filtersOrQuery;
  return useQuery({
    queryKey: ["admin", "directory", query],
    queryFn: ({ signal }) => unwrap(api.GET("/api/v1/admin/directory", { params: { query }, signal })),
    staleTime: 30_000,
  });
}

export function useUserDetail(userId: string | null) {
  return useQuery({
    queryKey: ["admin", "user-detail", userId],
    queryFn: ({ signal }) => unwrap(api.GET("/api/v1/admin/users/{id}/detail", { params: { path: { id: userId! } }, signal })),
    enabled: Boolean(userId),
    staleTime: 30_000,
  });
}

export function useCosts(days: number) {
  return useQuery({
    queryKey: ["admin", "costs", days],
    queryFn: ({ signal }) => unwrap(api.GET("/api/v1/admin/costs", { params: { query: { days } }, signal })),
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
}

export function useCostItems() {
  return useQuery({
    queryKey: ["admin", "cost-items"],
    queryFn: ({ signal }) => unwrap(api.GET("/api/v1/admin/cost-items", { signal })),
    staleTime: 30_000,
  });
}

export function useAiReport(days: number) {
  return useQuery({
    queryKey: ["admin", "ai", days],
    queryFn: ({ signal }) => unwrap(api.GET("/api/v1/admin/ai", { params: { query: { days } }, signal })),
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
}

export function useGrowth(days: number) {
  return useQuery({
    queryKey: ["admin", "growth", days],
    queryFn: ({ signal }) => unwrap(api.GET("/api/v1/admin/growth", { params: { query: { days } }, signal })),
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
}

export function useMarketplace(days: number) {
  return useQuery({
    queryKey: ["admin", "marketplace", days],
    queryFn: ({ signal }) => unwrap(api.GET("/api/v1/admin/marketplace", { params: { query: { days } }, signal })),
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
}

export function useSystem() {
  return useQuery({
    queryKey: ["admin", "system"],
    queryFn: ({ signal }) => unwrap(api.GET("/api/v1/admin/system", { signal })),
    staleTime: 15_000,
    refetchInterval: 30_000,
  });
}

export function useAudit(page: number) {
  return useQuery({
    queryKey: ["admin", "audit", page],
    queryFn: ({ signal }) => unwrap(api.GET("/api/v1/admin/audit", { params: { query: { page } }, signal })),
    staleTime: 15_000,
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

export function useListings(status: ListingStatus, limit = 30) {
  return useQuery({
    queryKey: ["admin", "listings", status, limit],
    queryFn: ({ signal }) => unwrap(api.GET("/api/v1/admin/listings", { params: { query: { status, limit } }, signal })),
    staleTime: 15_000,
  });
}

export function useChannelsHealth() {
  return useQuery({
    queryKey: ["admin", "channels"],
    queryFn: ({ signal }) => unwrap(api.GET("/api/v1/admin/channels", { signal })),
    staleTime: 15_000,
  });
}

export function useCreateCostItem() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: CostItemCreateInput) => unwrap(api.POST("/api/v1/admin/cost-items", { body })),
    onSuccess: () => void client.invalidateQueries({ queryKey: ["admin"] }),
  });
}

export function useUpdateCostItem() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: CostItemUpdateInput }) =>
      unwrap(api.PATCH("/api/v1/admin/cost-items/{id}", { params: { path: { id } }, body })),
    onSuccess: () => void client.invalidateQueries({ queryKey: ["admin"] }),
  });
}

export function useDeleteCostItem() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => unwrap(api.DELETE("/api/v1/admin/cost-items/{id}", { params: { path: { id } } })),
    onSuccess: () => void client.invalidateQueries({ queryKey: ["admin"] }),
  });
}

export function useAddSource() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: AddSourceInput) => unwrap(api.POST("/api/v1/admin/sources", { body })),
    onSuccess: () => void client.invalidateQueries({ queryKey: ["admin"] }),
  });
}

export function useToggleSource() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) =>
      unwrap(api.PATCH("/api/v1/admin/sources/{id}", { params: { path: { id } }, body: { enabled } })),
    onSuccess: () => void client.invalidateQueries({ queryKey: ["admin"] }),
  });
}

export function useCollectSource() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => unwrap(api.POST("/api/v1/admin/sources/{id}/collect", { params: { path: { id } } })),
    onSuccess: () => void client.invalidateQueries({ queryKey: ["admin"] }),
  });
}

export function useRetryListing() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => unwrap(api.POST("/api/v1/admin/listings/{id}/retry", { params: { path: { id } } })),
    onSuccess: () => void client.invalidateQueries({ queryKey: ["admin"] }),
  });
}

export function useResetChannel() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (channel: SendingChannel) => unwrap(api.POST("/api/v1/admin/channels/{channel}/reset", { params: { path: { channel } } })),
    onSuccess: () => void client.invalidateQueries({ queryKey: ["admin"] }),
  });
}

// ── Employers (EMPLOYER_ADMIN_PLAN.md M2) ───────────────────────────────────

export type AdminCompaniesReport = paths["/api/v1/admin/companies"]["get"]["responses"][200]["content"]["application/json"];
export type AdminCompaniesQuery = NonNullable<paths["/api/v1/admin/companies"]["get"]["parameters"]["query"]>;
export type AdminCompany = AdminCompaniesReport["items"][number];
export type AdminCompanyDetail = paths["/api/v1/admin/companies/{id}"]["get"]["responses"][200]["content"]["application/json"];
export type CompanyDecision = paths["/api/v1/admin/companies/{id}/verification"]["post"]["requestBody"]["content"]["application/json"];
export type CompanySuspension = paths["/api/v1/admin/companies/{id}/suspension"]["post"]["requestBody"]["content"]["application/json"];
export type RefusalReason = NonNullable<CompanyDecision["reason"]>;
export type SuspensionReason = NonNullable<CompanySuspension["reason"]>;

export const REFUSAL_REASONS = [
  "not_found_in_registry",
  "cannot_confirm_representative",
  "details_mismatch",
  "outside_scope",
  "other",
] as const satisfies readonly RefusalReason[];
export const SUSPENSION_REASONS = [
  "fraud",
  "misleading_vacancies",
  "abuse",
  "impersonation",
  "other",
] as const satisfies readonly SuspensionReason[];

/** Employer side at a glance (EMPLOYER_ADMIN_PLAN.md M7): counts only. */
export function useEmployerSummary(days: number) {
  return useQuery({
    queryKey: ["admin", "employers-summary", days],
    queryFn: ({ signal }) =>
      unwrap(api.GET("/api/v1/admin/employers/summary", { params: { query: { days: days as 1 | 7 | 30 | 90 } }, signal })),
    staleTime: 30_000,
  });
}

export function useAdminCompanies(query: AdminCompaniesQuery) {
  return useQuery({
    queryKey: ["admin", "companies", query],
    queryFn: ({ signal }) => unwrap(api.GET("/api/v1/admin/companies", { params: { query }, signal })),
    staleTime: 30_000,
  });
}

export function useAdminCompany(id: string | null) {
  return useQuery({
    queryKey: ["admin", "company", id],
    queryFn: ({ signal }) => unwrap(api.GET("/api/v1/admin/companies/{id}", { params: { path: { id: id! } }, signal })),
    enabled: Boolean(id),
    staleTime: 30_000,
  });
}

/** After a decision every admin list, the drawer and Overview's count refresh. */
export function useDecideCompany() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: CompanyDecision }) =>
      unwrap(api.POST("/api/v1/admin/companies/{id}/verification", { params: { path: { id } }, body })),
    onSuccess: () => void client.invalidateQueries({ queryKey: ["admin"] }),
  });
}

export function useSuspendCompany() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: CompanySuspension }) =>
      unwrap(api.POST("/api/v1/admin/companies/{id}/suspension", { params: { path: { id } }, body })),
    onSuccess: () => void client.invalidateQueries({ queryKey: ["admin"] }),
  });
}

/** Changes a company's public page address, /c/<slug> (HIRING_PLAN.md H11). */
export function useSetCompanySlug() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, slug }: { id: string; slug: string }) =>
      unwrap(api.PATCH("/api/v1/admin/companies/{id}/slug", { params: { path: { id } }, body: { slug } })),
    onSuccess: () => void client.invalidateQueries({ queryKey: ["admin"] }),
  });
}

/** Removes a company's logo or one of its photos (HIRING_PLAN.md H11); recorded in the audit log. */
export function useRemoveCompanyImage() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, photoId }: { id: string; photoId?: string }) =>
      photoId
        ? unwrap(api.DELETE("/api/v1/admin/companies/{id}/photos/{photoId}", { params: { path: { id, photoId } } }))
        : unwrap(api.DELETE("/api/v1/admin/companies/{id}/logo", { params: { path: { id } } })),
    onSuccess: () => void client.invalidateQueries({ queryKey: ["admin"] }),
  });
}

/** Reverses a company's claim of a collected vacancy (EMPLOYER_ADMIN_PLAN.md M8); the drawer and lists refresh. */
export function useUnclaimVacancy() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ vacancyId, reason }: { vacancyId: string; reason: string }) =>
      unwrap(api.POST("/api/v1/admin/vacancies/{id}/unclaim", { params: { path: { id: vacancyId } }, body: { reason } })),
    onSuccess: () => void client.invalidateQueries({ queryKey: ["admin"] }),
  });
}

// ── Safety and operations (HIRING_PLAN.md H13) ──────────────────────────────

export type HealthSort = NonNullable<AdminCompaniesQuery["sort"]>;
export const HEALTH_SORTS = [
  "answerRate",
  "waiting",
  "downloads",
  "reports",
  "aiUsd",
  "lastActive",
] as const satisfies readonly HealthSort[];
export type CompanyHealth = AdminCompany["health"];

export type SignalsReport = paths["/api/v1/admin/signals"]["get"]["responses"][200]["content"]["application/json"];
export type CompanySignal = SignalsReport["items"][number];
export type SignalStatus = "open" | "dismissed";

/** Signals the daily job raised (open) or that an admin dismissed while they last. */
export function useCompanySignals(status: SignalStatus) {
  return useQuery({
    queryKey: ["admin", "signals", status],
    queryFn: ({ signal }) => unwrap(api.GET("/api/v1/admin/signals", { params: { query: { status } }, signal })),
    staleTime: 30_000,
  });
}

export function useDismissSignal() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, note }: { id: string; note: string }) =>
      unwrap(api.POST("/api/v1/admin/signals/{id}/dismiss", { params: { path: { id } }, body: { note } })),
    onSuccess: () => void client.invalidateQueries({ queryKey: ["admin", "signals"] }),
  });
}

/** Computes the signals now instead of waiting for the morning run (no AI). */
export function useCheckSignals() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => unwrap(api.POST("/api/v1/admin/signals/check")),
    onSuccess: () => void client.invalidateQueries({ queryKey: ["admin", "signals"] }),
  });
}

export type CompanyLimits = paths["/api/v1/admin/employers/{id}/limits"]["get"]["responses"][200]["content"]["application/json"]["limits"];
export type LimitsChange = paths["/api/v1/admin/employers/{id}/limits"]["patch"]["requestBody"]["content"]["application/json"];

export function useCompanyLimits(id: string) {
  return useQuery({
    queryKey: ["admin", "company-limits", id],
    queryFn: ({ signal }) => unwrap(api.GET("/api/v1/admin/employers/{id}/limits", { params: { path: { id } }, signal })),
    staleTime: 30_000,
  });
}

/** A number sets an override, null returns to the default; recorded in the audit log. */
export function useSetCompanyLimits() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: LimitsChange }) =>
      unwrap(api.PATCH("/api/v1/admin/employers/{id}/limits", { params: { path: { id } }, body })),
    onSuccess: (data, { id }) => {
      client.setQueryData(["admin", "company-limits", id], data);
      void client.invalidateQueries({ queryKey: ["admin", "company"] });
    },
  });
}

export type VerificationHelp =
  paths["/api/v1/admin/companies/{id}/verification-help"]["get"]["responses"][200]["content"]["application/json"];
export type VerificationCheck =
  paths["/api/v1/admin/companies/{id}/verification-check"]["post"]["responses"][200]["content"]["application/json"];

/** STIR, names against the domain and handle, the registry link. Computed from stored strings; no model call. */
export function useVerificationHelp(id: string) {
  return useQuery({
    queryKey: ["admin", "verification-help", id],
    queryFn: ({ signal }) => unwrap(api.GET("/api/v1/admin/companies/{id}/verification-help", { params: { path: { id } }, signal })),
    staleTime: 60_000,
  });
}

/** One AI consistency note, only when the admin asks for it. */
export function useVerificationCheck() {
  return useMutation({
    mutationFn: (id: string) => unwrap(api.POST("/api/v1/admin/companies/{id}/verification-check", { params: { path: { id } } })),
  });
}

// ── Moderation (EMPLOYER_ADMIN_PLAN.md M3) ──────────────────────────────────

export type AdminPostingsReport = paths["/api/v1/admin/postings"]["get"]["responses"][200]["content"]["application/json"];
export type AdminPosting = AdminPostingsReport["items"][number];
export type PostingReview = paths["/api/v1/admin/postings/{id}/review"]["post"]["requestBody"]["content"]["application/json"];
export type PostingRefusalReason = NonNullable<PostingReview["reason"]>;

export const POSTING_REFUSAL_REASONS = [
  "asks_for_money",
  "not_a_job",
  "misleading",
  "outside_scope",
  "duplicate",
  "incomplete",
  "other",
] as const satisfies readonly PostingRefusalReason[];

/** Postings waiting for a person, oldest first. */
export function useAdminPostings(page = 1) {
  return useQuery({
    queryKey: ["admin", "postings", page],
    queryFn: ({ signal }) => unwrap(api.GET("/api/v1/admin/postings", { params: { query: { status: "pending_review", page } }, signal })),
    staleTime: 15_000,
  });
}

/** Approve or refuse the version the admin read; every admin list and Overview's count refresh afterwards. */
export function useReviewPosting() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: PostingReview }) =>
      unwrap(api.POST("/api/v1/admin/postings/{id}/review", { params: { path: { id } }, body })),
    onSettled: () => void client.invalidateQueries({ queryKey: ["admin"] }),
  });
}

// ── Safety tools (EMPLOYER_ADMIN_PLAN.md M4) ────────────────────────────────

export type AdminReportsReport = paths["/api/v1/admin/reports"]["get"]["responses"][200]["content"]["application/json"];
export type ReportGroup = AdminReportsReport["items"][number];
export type AdminVacancy = ReportGroup["vacancy"];
export type ReportResolution =
  paths["/api/v1/admin/reports/vacancy/{vacancyId}/resolve"]["post"]["requestBody"]["content"]["application/json"]["resolution"];
export type VacancyStatusChange = paths["/api/v1/admin/vacancies/{id}/status"]["post"]["requestBody"]["content"]["application/json"];
export type UserSuspension = paths["/api/v1/admin/users/{id}/suspension"]["post"]["requestBody"]["content"]["application/json"];
export type UserSuspensionReason = NonNullable<UserSuspension["reason"]>;

export const USER_SUSPENSION_REASONS = [
  "fraud",
  "abuse",
  "spam",
  "impersonation",
  "other",
] as const satisfies readonly UserSuspensionReason[];

/** Open reports grouped by vacancy, most reported first. Never says who reported. */
export function useAdminReports(page = 1) {
  return useQuery({
    queryKey: ["admin", "reports", page],
    queryFn: ({ signal }) => unwrap(api.GET("/api/v1/admin/reports", { params: { query: { status: "open", page } }, signal })),
    staleTime: 15_000,
  });
}

export function useResolveReports() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ vacancyId, resolution }: { vacancyId: string; resolution: ReportResolution }) =>
      unwrap(api.POST("/api/v1/admin/reports/vacancy/{vacancyId}/resolve", { params: { path: { vacancyId } }, body: { resolution } })),
    onSettled: () => void client.invalidateQueries({ queryKey: ["admin"] }),
  });
}

/** Search by id, title or company; runs only for two or more characters. */
export function useAdminVacancySearch(q: string) {
  return useQuery({
    queryKey: ["admin", "vacancies", q],
    queryFn: ({ signal }) => unwrap(api.GET("/api/v1/admin/vacancies", { params: { query: { q } }, signal })),
    enabled: q.trim().length >= 2,
    staleTime: 15_000,
  });
}

export function useSetVacancyStatus() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: VacancyStatusChange }) =>
      unwrap(api.POST("/api/v1/admin/vacancies/{id}/status", { params: { path: { id } }, body })),
    onSettled: () => void client.invalidateQueries({ queryKey: ["admin"] }),
  });
}

/** Suspend or restore an account; the drawer and every admin list refresh afterwards. */
export function useSuspendUser() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UserSuspension }) =>
      unwrap(api.POST("/api/v1/admin/users/{id}/suspension", { params: { path: { id } }, body })),
    onSettled: () => void client.invalidateQueries({ queryKey: ["admin"] }),
  });
}
