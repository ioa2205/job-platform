import { haptic } from "@/features/telegram/haptics";
import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { api, unwrap } from "@/api/client";
import { profileAnswersOptions } from "@/features/applications/queries";
import { profileKeys } from "@/features/onboarding/queries";

export const profileReviewOptions = queryOptions({
  queryKey: ["profile", "review"] as const,
  queryFn: () => unwrap(api.GET("/api/v1/profile/review")),
});
export const answersOptions = profileAnswersOptions;
export const skillGapsOptions = queryOptions({
  queryKey: ["insights", "skill-gaps"] as const,
  queryFn: () => unwrap(api.GET("/api/v1/insights/skill-gaps")),
});
export const weeklyReportOptions = queryOptions({
  queryKey: ["reports", "weekly"] as const,
  queryFn: () => unwrap(api.GET("/api/v1/reports/weekly")),
});

export function useSaveAnswer() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ key, question, answer }: { key: string; question?: string; answer: string }) =>
      unwrap(api.PUT("/api/v1/profile/answers/{key}", { params: { path: { key } }, body: { question, answer } })),
    onSuccess: () => {
      haptic("success");
      return client.invalidateQueries({ queryKey: answersOptions.queryKey });
    },
    onError: () => haptic("error"),
  });
}
export function useDeleteAnswer() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (key: string) => unwrap(api.DELETE("/api/v1/profile/answers/{key}", { params: { path: { key } } })),
    onSuccess: () => client.invalidateQueries({ queryKey: answersOptions.queryKey }),
  });
}
export function useRefreshReview() {
  const client = useQueryClient();
  return () =>
    Promise.all([
      client.invalidateQueries({ queryKey: profileReviewOptions.queryKey }),
      client.invalidateQueries({ queryKey: profileKeys.profile }),
    ]);
}
export const profileCvOptions = queryOptions({
  queryKey: ["profile", "cv-preview"] as const,
  queryFn: () => unwrap(api.GET("/api/v1/profile/cv-preview")),
});
