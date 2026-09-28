import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, unwrap } from "@/api/client";
import { isApiError } from "@/api/errors";
import type { User } from "@/api/types";

export const sessionKeys = {
  me: ["session", "me"] as const,
  authConfig: ["session", "auth-config"] as const,
};

/** The signed-in user, or null when there is no session. Never throws for "signed out". */
export const meQueryOptions = queryOptions({
  queryKey: sessionKeys.me,
  queryFn: async (): Promise<User | null> => {
    try {
      return (await unwrap(api.GET("/api/v1/auth/me"))).user;
    } catch (error) {
      if (isApiError(error) && error.status === 401) return null;
      throw error;
    }
  },
  staleTime: 5 * 60_000,
});

export function useMe() {
  return useQuery(meQueryOptions);
}

/** Which sign-in methods are switched on (Telegram, Google, phone). */
export const authConfigQueryOptions = queryOptions({
  queryKey: sessionKeys.authConfig,
  queryFn: () => unwrap(api.GET("/api/v1/auth/config")),
  staleTime: 10 * 60_000,
});

/**
 * Signs out on the server, then forgets everything cached for this person, so the next person
 * on a shared device sees nothing of theirs.
 */
export function useSignOut() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => unwrap(api.POST("/api/v1/auth/logout")),
    onSettled: () => {
      queryClient.clear();
      queryClient.setQueryData(sessionKeys.me, null);
    },
  });
}
