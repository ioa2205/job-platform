import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, unwrap } from "@/api/client";
import type { User } from "@/api/types";
import { authConfigQueryOptions, sessionKeys } from "@/features/session/queries";
import type { CompanyProfileInput, CompanyRole, Workspace } from "./types";

export const employerKeys = {
  all: ["employer"] as const,
  companies: ["employer", "companies"] as const,
  company: (id: string) => ["employer", "company", id] as const,
  members: (id: string) => ["employer", "members", id] as const,
  memberSettings: (id: string) => ["employer", "member-settings", id] as const,
};

/** Whether the hiring workspace is switched on (EMPLOYER_SIDE). False while unknown, so nothing flashes in. */
export function useEmployerEnabled(): boolean {
  return useQuery(authConfigQueryOptions).data?.employerEnabled === true;
}

/** Whether company vacancies have working public links (EMPLOYER_SIDE=on), not only the admins' preview. */
export function useEmployerPublic(): boolean {
  return useQuery(authConfigQueryOptions).data?.employerPublic === true;
}

export const companyQueryOptions = (id: string) =>
  queryOptions({
    queryKey: employerKeys.company(id),
    queryFn: async () => (await unwrap(api.GET("/api/v1/employer/companies/{companyId}", { params: { path: { companyId: id } } }))).company,
  });

export const membersQueryOptions = (id: string) =>
  queryOptions({
    queryKey: employerKeys.members(id),
    queryFn: async () =>
      (await unwrap(api.GET("/api/v1/employer/companies/{companyId}/members", { params: { path: { companyId: id } } }))).items,
  });

/** Memberships live on "me"; refresh it and every employer query after a change. */
function useRefresh() {
  const client = useQueryClient();
  return () =>
    Promise.all([client.invalidateQueries({ queryKey: sessionKeys.me }), client.invalidateQueries({ queryKey: employerKeys.all })]);
}

export function useCreateCompany() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (body: {
      name: string;
      kind: CompanyProfileInput["kind"];
      city?: string | null;
      about?: string | null;
      workingLanguage?: CompanyProfileInput["workingLanguage"];
    }) => (await unwrap(api.POST("/api/v1/employer/companies", { body }))).company,
    onSuccess: refresh,
  });
}

export function useUpdateCompany(id: string) {
  const client = useQueryClient();
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (body: Partial<CompanyProfileInput>) =>
      (await unwrap(api.PATCH("/api/v1/employer/companies/{companyId}", { params: { path: { companyId: id } }, body }))).company,
    onSuccess: async (company) => {
      client.setQueryData(employerKeys.company(id), company);
      await refresh();
    },
  });
}

export function useRequestVerification(id: string) {
  const client = useQueryClient();
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (body: { legalName: string; stir: string; proof: string }) =>
      (await unwrap(api.POST("/api/v1/employer/companies/{companyId}/verification", { params: { path: { companyId: id } }, body })))
        .company,
    onSuccess: async (company) => {
      client.setQueryData(employerKeys.company(id), company);
      await refresh();
    },
  });
}

export function useChangeRole(companyId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ userId, role }: { userId: string; role: CompanyRole }) =>
      (
        await unwrap(
          api.PATCH("/api/v1/employer/companies/{companyId}/members/{userId}", { params: { path: { companyId, userId } }, body: { role } }),
        )
      ).items,
    onSuccess: async (items) => {
      client.setQueryData(employerKeys.members(companyId), items);
      await client.invalidateQueries({ queryKey: sessionKeys.me });
    },
  });
}

export function useRemoveMember(companyId: string) {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (userId: string) =>
      unwrap(api.DELETE("/api/v1/employer/companies/{companyId}/members/{userId}", { params: { path: { companyId, userId } } })),
    onSuccess: refresh,
  });
}

export function useCreateInvite(companyId: string) {
  return useMutation({
    mutationFn: (role: CompanyRole) =>
      unwrap(api.POST("/api/v1/employer/companies/{companyId}/invites", { params: { path: { companyId } }, body: { role } })),
  });
}

export function useAcceptInvite() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (code: string) => (await unwrap(api.POST("/api/v1/employer/invites/accept", { body: { code } }))).company,
    onSuccess: refresh,
  });
}

/** Saves where the person lands after sign-in. The cached "me" follows only after the API confirms it. */
export function useSetWorkspace() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (workspace: Workspace) => (await unwrap(api.PUT("/api/v1/employer/workspace", { body: { workspace } }))).workspace,
    onSuccess: (workspace) => client.setQueryData<User | null>(sessionKeys.me, (me) => (me ? { ...me, homeWorkspace: workspace } : me)),
  });
}

export type MemberSettings = { notify: "instant" | "brief" | "off"; briefTime: string; briefDays: "weekdays" | "daily" };

/** What this member hears in Telegram about one company (HIRING_PLAN.md H5). */
export const memberSettingsQueryOptions = (companyId: string) =>
  queryOptions({
    queryKey: employerKeys.memberSettings(companyId),
    queryFn: async () =>
      (await unwrap(api.GET("/api/v1/employer/companies/{companyId}/me/notifications", { params: { path: { companyId } } }))).settings,
  });

export function useSaveMemberSettings(companyId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (body: MemberSettings) =>
      (await unwrap(api.PUT("/api/v1/employer/companies/{companyId}/me/notifications", { params: { path: { companyId } }, body })))
        .settings,
    onSuccess: (settings) => client.setQueryData(employerKeys.memberSettings(companyId), settings),
  });
}
