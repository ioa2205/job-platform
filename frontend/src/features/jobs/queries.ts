import { infiniteQueryOptions, queryOptions, useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, unwrap } from "@/api/client";
import type { Application, VacancyView } from "@/api/types";
import { profileKeys } from "@/features/onboarding/queries";
import { applicationsKeys } from "@/features/applications/queries";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { shouldPollApplication, type FeedTab } from "./format";
import { serverFilters, type JobSearch } from "./search";

export const jobsKeys = {
  refresh: ["catalogue-refresh"] as const,
  feeds: ["feed"] as const,
  feed: (tab: FeedTab, filters?: JobSearch) => ["feed", tab, filters ? serverFilters(filters) : {}] as const,
  vacancy: (id: string) => ["vacancy", id] as const,
  application: (id: string) => ["application", id] as const,
};
export const feedQueryOptions = (tab: FeedTab, filters?: JobSearch) =>
  infiniteQueryOptions({
    queryKey: jobsKeys.feed(tab, filters),
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      unwrap(api.GET("/api/v1/feed", { params: { query: { ...serverFilters(filters ?? { tab }), tab, limit: 20, offset: pageParam } } })),
    getNextPageParam: (page, _pages, offset) =>
      page.items.length && offset + page.items.length < page.total ? offset + page.items.length : undefined,
  });
export function useFeed(tab: FeedTab, filters?: JobSearch) {
  return useInfiniteQuery(feedQueryOptions(tab, filters));
}
export const vacancyQueryOptions = (id: string) =>
  queryOptions({ queryKey: jobsKeys.vacancy(id), queryFn: () => unwrap(api.GET("/api/v1/vacancies/{id}", { params: { path: { id } } })) });

function useRefreshJobs() {
  const client = useQueryClient();
  return () =>
    Promise.all([
      client.invalidateQueries({ queryKey: jobsKeys.feeds }),
      client.invalidateQueries({ queryKey: profileKeys.today }),
      client.invalidateQueries({ queryKey: ["daily-plan"] }),
    ]);
}
export type Decision = { decision: "save" | "skip" | "none"; reason?: "role" | "salary" | "location" | "company" | "other" };
export function useDecision(matchId: string, vacancyId: string) {
  const client = useQueryClient();
  const refresh = useRefreshJobs();
  const { t } = useI18n();
  return useMutation({
    mutationFn: (body: Decision) => unwrap(api.POST("/api/v1/matches/{id}/decision", { params: { path: { id: matchId } }, body })),
    onSuccess: async ({ match }, { decision }) => {
      client.setQueryData<VacancyView>(jobsKeys.vacancy(vacancyId), (view) => (view ? { ...view, match } : view));
      announce(
        t(decision === "save" ? "jobs.announced.saved" : decision === "skip" ? "jobs.announced.skipped" : "jobs.announced.restored"),
      );
      await refresh();
    },
  });
}
export type Confirmations = { confirmRepeat?: boolean; confirmRisk?: boolean; language?: "auto" | "en" | "ru" | "uz" | "uz_cyrl" };
export function useStartApplication(matchId: string, vacancyId: string) {
  const client = useQueryClient();
  const refresh = useRefreshJobs();
  return useMutation({
    mutationFn: (body: Confirmations) => unwrap(api.POST("/api/v1/matches/{id}/applications", { params: { path: { id: matchId } }, body })),
    onSuccess: ({ application }) => {
      client.setQueryData(jobsKeys.application(application.id), application);
      client.setQueryData(applicationsKeys.one(application.id), application);
      void client.invalidateQueries({ queryKey: applicationsKeys.list });
      void client.invalidateQueries({ queryKey: jobsKeys.vacancy(vacancyId) });
      void refresh();
    },
  });
}

/** One bounded polling run per mounted application (including failed fetch attempts). */
export function useApplication(application: Application, pollStart: number) {
  return useQuery({
    queryKey: jobsKeys.application(application.id),
    queryFn: async () => (await unwrap(api.GET("/api/v1/applications/{id}", { params: { path: { id: application.id } } }))).application,
    initialData: application,
    retry: false,
    refetchOnWindowFocus: false,
    refetchInterval: (query) =>
      shouldPollApplication(query.state.data?.status, query.state.dataUpdateCount + query.state.errorUpdateCount - pollStart)
        ? 3000
        : false,
  });
}
export function useRetryApplication(id: string, vacancyId: string) {
  const client = useQueryClient();
  const refresh = useRefreshJobs();
  return useMutation({
    mutationFn: () => unwrap(api.POST("/api/v1/applications/{id}/retry", { params: { path: { id } } })),
    onSuccess: ({ application }) => {
      client.setQueryData(jobsKeys.application(id), application);
      client.setQueryData(applicationsKeys.one(id), application);
      void client.invalidateQueries({ queryKey: applicationsKeys.list });
      void client.invalidateQueries({ queryKey: jobsKeys.vacancy(vacancyId) });
      void refresh();
    },
  });
}
export function useWithdrawApplication(id: string) {
  const client = useQueryClient();
  const refresh = useRefreshJobs();
  return useMutation({
    mutationFn: () => unwrap(api.POST("/api/v1/applications/{id}/status", { params: { path: { id } }, body: { status: "withdrawn" } })),
    onSuccess: async ({ application }) => {
      client.setQueryData(jobsKeys.application(id), application);
      client.setQueryData(applicationsKeys.one(id), application);
      void client.invalidateQueries({ queryKey: applicationsKeys.list });
      await refresh();
    },
  });
}
export function useAddVacancy() {
  const refresh = useRefreshJobs();
  return useMutation({
    mutationFn: (body: { text: string } | { url: string }) => unwrap(api.POST("/api/v1/vacancies/manual", { body })),
    onSuccess: refresh,
  });
}

/** Reports a vacancy (EMPLOYER_ADMIN_PLAN.md M4). Admins see the reason and details, never who sent them. */
export function useReportVacancy(vacancyId: string) {
  return useMutation({
    mutationFn: (body: { reason: ReportReason; details?: string }) =>
      unwrap(api.POST("/api/v1/vacancies/{id}/report", { params: { path: { id: vacancyId } }, body })),
  });
}

export const REPORT_REASONS = ["asks_for_money", "fake_or_misleading", "closed", "duplicate", "offensive", "other"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];
