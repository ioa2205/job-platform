import { haptic } from "@/features/telegram/haptics";
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, unwrap } from "@/api/client";
import type { Interview } from "@/api/types";
import { applicationsKeys } from "@/features/applications/queries";
import { profileKeys } from "@/features/onboarding/queries";

export const interviewKeys = {
  all: ["interviews"] as const,
  list: (when: "upcoming" | "past" | "all") => ["interviews", "list", when] as const,
  one: (id: string) => ["interviews", id] as const,
};
export const interviewsOptions = (when: "upcoming" | "past" | "all") =>
  queryOptions({
    queryKey: interviewKeys.list(when),
    queryFn: () => unwrap(api.GET("/api/v1/interviews", { params: { query: { when } } })),
  });
export const interviewOptions = (id: string) =>
  queryOptions({
    queryKey: interviewKeys.one(id),
    queryFn: async () => (await unwrap(api.GET("/api/v1/interviews/{id}", { params: { path: { id } } }))).interview,
  });
export const useInterviews = (when: "upcoming" | "past" | "all") => useQuery(interviewsOptions(when));
export const useInterview = (id: string) => useQuery(interviewOptions(id));

export type InterviewInput = {
  title?: string;
  company?: string | null;
  startsAt: string;
  durationMinutes: number;
  format: Interview["format"];
  location?: string | null;
  meetingUrl?: string | null;
  contactName?: string | null;
  notes?: string | null;
  applicationId?: string | null;
};
function useRefresh() {
  const client = useQueryClient();
  return async (interview?: Interview) => {
    if (interview) client.setQueryData(interviewKeys.one(interview.id), interview);
    await Promise.all([
      client.invalidateQueries({ queryKey: interviewKeys.all }),
      client.invalidateQueries({ queryKey: applicationsKeys.all }),
      client.invalidateQueries({ queryKey: profileKeys.today }),
    ]);
  };
}
export function useCreateInterview() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (body: InterviewInput) => unwrap(api.POST("/api/v1/interviews", { body })),
    onSuccess: ({ interview }) => refresh(interview),
  });
}
export function useUpdateInterview(id: string) {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (body: Partial<Omit<InterviewInput, "applicationId">> & { status?: Interview["status"]; outcome?: Interview["outcome"] }) =>
      unwrap(api.PATCH("/api/v1/interviews/{id}", { params: { path: { id } }, body })),
    onSuccess: ({ interview }) => refresh(interview),
  });
}
export function useRemoveInterview(id: string) {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: () => unwrap(api.DELETE("/api/v1/interviews/{id}", { params: { path: { id } } })),
    onSuccess: () => refresh(),
  });
}
export function usePrepareInterview(id: string) {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: () => unwrap(api.POST("/api/v1/interviews/{id}/prep", { params: { path: { id } } })),
    onSuccess: ({ interview }) => refresh(interview),
  });
}
export function usePracticeInterview(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: { questionId: string; answer: string }) =>
      unwrap(api.POST("/api/v1/interviews/{id}/practice", { params: { path: { id } }, body })),
    onError: () => haptic("error"),
    onSuccess: (result, body) => {
      haptic("success");
      const patch = (item: Interview): Interview =>
        item.id === id && item.prep
          ? {
              ...item,
              prep: {
                ...item.prep,
                questions: item.prep.questions.map((question) =>
                  question.id === body.questionId
                    ? {
                        ...question,
                        practice: [
                          ...question.practice,
                          { answer: body.answer, feedback: result.feedback, at: new Date().toISOString() },
                        ].slice(-3),
                      }
                    : question,
                ),
              },
            }
          : item;
      client.setQueryData<Interview>(interviewKeys.one(id), (item) => (item ? patch(item) : item));
      client.setQueriesData<{ items: Interview[] }>({ queryKey: ["interviews", "list"] }, (view) =>
        view ? { ...view, items: view.items.map(patch) } : view,
      );
      return Promise.all([
        client.invalidateQueries({ queryKey: interviewKeys.one(id) }),
        client.invalidateQueries({ queryKey: interviewKeys.all }),
      ]);
    },
  });
}
