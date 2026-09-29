import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { api, unwrap } from "@/api/client";
import { profileKeys } from "@/features/onboarding/queries";
import { sessionKeys } from "@/features/session/queries";

export const sessionsOptions = queryOptions({
  queryKey: ["session", "sessions"] as const,
  queryFn: () => unwrap(api.GET("/api/v1/auth/me/sessions")),
});

export function useAccountAction<T>(fn: (input: T) => Promise<unknown>, refresh: "me" | "sessions" | "connections" = "me") {
  const client = useQueryClient();
  const key = refresh === "me" ? sessionKeys.me : refresh === "sessions" ? sessionsOptions.queryKey : profileKeys.connections;
  return useMutation({ mutationFn: fn, onSuccess: () => client.invalidateQueries({ queryKey: key }) });
}

export const accountApi = {
  telegramLink: () => unwrap(api.POST("/api/v1/auth/me/telegram-link")),
  phoneStart: (phone: string) => unwrap(api.POST("/api/v1/auth/me/phone/start", { body: { phone } })),
  phoneVerify: (body: { phone: string; code: string }) => unwrap(api.POST("/api/v1/auth/me/phone/verify", { body })),
  phoneRemove: () => unwrap(api.DELETE("/api/v1/auth/me/phone")),
  googleRemove: () => unwrap(api.DELETE("/api/v1/auth/me/google")),
  password: (body: { current?: string; next: string }) => unwrap(api.POST("/api/v1/auth/me/password", { body })),
  logoutSession: (id: string) => unwrap(api.DELETE("/api/v1/auth/me/sessions/{id}", { params: { path: { id } } })),
  logoutOthers: () => unwrap(api.POST("/api/v1/auth/me/sessions/revoke-others")),
  gmailRemove: () => unwrap(api.DELETE("/api/v1/connections/{provider}", { params: { path: { provider: "google" } } })),
  deleteAccount: (password?: string) =>
    unwrap(api.DELETE("/api/v1/auth/me", { body: { confirm: "DELETE", ...(password ? { password } : {}) } })),
};
