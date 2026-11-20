import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { api, unwrap } from "@/api/client";
import type { paths } from "@/api/schema";

/**
 * The candidate's control over invitations from employers they applied to (HIRING_PLAN.md H10): the account setting
 * and "Don't invite me again (this company)" on an invitation.
 */
export type InvitationSettings = paths["/api/v1/invitations/settings"]["get"]["responses"][200]["content"]["application/json"];

const key = ["invitations", "settings"] as const;

export const invitationSettingsQueryOptions = queryOptions({
  queryKey: key,
  queryFn: (): Promise<InvitationSettings> => unwrap(api.GET("/api/v1/invitations/settings")),
});

function useStore() {
  const client = useQueryClient();
  return (data: InvitationSettings) => client.setQueryData(key, data);
}

export function useSetInvitationsAllowed() {
  const store = useStore();
  return useMutation({
    mutationFn: (allowed: boolean) => unwrap(api.PUT("/api/v1/invitations/settings", { body: { allowed } })),
    onSuccess: store,
  });
}

export function useStopCompany() {
  const store = useStore();
  return useMutation({
    mutationFn: (invitationId: string) => unwrap(api.POST("/api/v1/invitations/{id}/opt-out", { params: { path: { id: invitationId } } })),
    onSuccess: store,
  });
}

export function useAllowCompany() {
  const store = useStore();
  return useMutation({
    mutationFn: (companyId: string) => unwrap(api.DELETE("/api/v1/invitations/opt-outs/{companyId}", { params: { path: { companyId } } })),
    onSuccess: store,
  });
}
