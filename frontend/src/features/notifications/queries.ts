import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, unwrap } from "@/api/client";

export const notificationKeys = { list: ["notifications", "list"] as const, count: ["notifications", "count"] as const };

export function useNotifications() {
  return useInfiniteQuery({
    queryKey: notificationKeys.list,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      unwrap(api.GET("/api/v1/notifications", { params: { query: { limit: 20, ...(pageParam ? { before: pageParam } : {}) } } })),
    getNextPageParam: (last) => (last.items.length === 20 ? last.items.at(-1)?.createdAt : undefined),
  });
}

export function useUnreadCount() {
  return useQuery({
    queryKey: notificationKeys.count,
    queryFn: () => unwrap(api.GET("/api/v1/notifications", { params: { query: { limit: 1 } } })),
    select: (view) => view.unread,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
}

export function useMarkRead() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: { ids: string[] } | { all: true }) => unwrap(api.POST("/api/v1/notifications/read", { body })),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: notificationKeys.list });
      void client.invalidateQueries({ queryKey: notificationKeys.count });
    },
  });
}
