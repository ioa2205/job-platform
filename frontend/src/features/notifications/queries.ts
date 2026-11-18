import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, unwrap } from "@/api/client";

/**
 * Two inboxes over one API (EMPLOYER_ADMIN_PLAN.md 4.5): job search ("candidate", the default) and the hiring workspace
 * ("employer", the employer_* kinds). Each has its own list and unread count.
 */
export type Audience = "candidate" | "employer";

export const notificationKeys = {
  all: ["notifications"] as const,
  list: (audience: Audience = "candidate") => ["notifications", audience, "list"] as const,
  count: (audience: Audience = "candidate") => ["notifications", audience, "count"] as const,
};

export function useNotifications(audience: Audience = "candidate") {
  return useInfiniteQuery({
    queryKey: notificationKeys.list(audience),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET("/api/v1/notifications", { params: { query: { limit: 20, audience, ...(pageParam ? { before: pageParam } : {}) } } }),
      ),
    getNextPageParam: (last) => (last.items.length === 20 ? last.items.at(-1)?.createdAt : undefined),
  });
}

export function useUnreadCount(audience: Audience = "candidate") {
  return useQuery({
    queryKey: notificationKeys.count(audience),
    queryFn: () => unwrap(api.GET("/api/v1/notifications", { params: { query: { limit: 1, audience } } })),
    select: (view) => view.unread,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
}

export function useMarkRead(audience: Audience = "candidate") {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: { ids: string[] } | { all: true }) =>
      unwrap(api.POST("/api/v1/notifications/read", { body: "all" in body ? { all: true, audience } : body })),
    onSuccess: () => void client.invalidateQueries({ queryKey: notificationKeys.all }),
  });
}
