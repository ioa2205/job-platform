import { haptic } from "@/features/telegram/haptics";
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, unwrap } from "@/api/client";
import { isApiError } from "@/api/errors";
import type { Application, ApplicationStatus, Materials } from "@/api/types";
import { profileKeys } from "@/features/onboarding/queries";

export const applicationsKeys = {
  all: ["applications"] as const,
  list: ["applications", "list"] as const,
  one: (id: string) => ["applications", id] as const,
  followUp: (id: string) => ["applications", id, "follow-up"] as const,
  offers: ["offers"] as const,
};

export const applicationOptions = (id: string) =>
  queryOptions({
    queryKey: applicationsKeys.one(id),
    queryFn: async () => (await unwrap(api.GET("/api/v1/applications/{id}", { params: { path: { id } } }))).application,
    refetchInterval: (query) =>
      ["preparing", "approved", "sending"].includes(query.state.data?.status ?? "") ||
      (query.state.data?.materials?.currentCv?.status === "preparing" &&
        Date.parse(query.state.data.materials.currentCv.requestedAt) > Date.now() - 15 * 60_000)
        ? 3000
        : false,
  });
export function useApplication(id: string) {
  return useQuery(applicationOptions(id));
}

export const applicationsListOptions = queryOptions({
  queryKey: applicationsKeys.list,
  queryFn: () => unwrap(api.GET("/api/v1/applications", { params: { query: { group: "all", limit: 100 } } })),
  refetchInterval: (query) =>
    query.state.data?.items.some((item) => ["preparing", "approved", "sending"].includes(item.status)) ? 10_000 : false,
});
export function useApplicationsList() {
  return useQuery(applicationsListOptions);
}

export const profileAnswersOptions = queryOptions({
  queryKey: ["profile", "answers"] as const,
  queryFn: () => unwrap(api.GET("/api/v1/profile/answers")),
});
export function useSaveProfileAnswer() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ key, question, answer }: { key: string; question: string; answer: string }) =>
      unwrap(api.PUT("/api/v1/profile/answers/{key}", { params: { path: { key } }, body: { question, answer } })),
    onSuccess: () => {
      haptic("success");
      return client.invalidateQueries({ queryKey: profileAnswersOptions.queryKey });
    },
    onError: () => haptic("error"),
  });
}

function useApplicationMutation<T>(id: string, mutationFn: (input: T) => Promise<{ application: Application }>, feedback = false) {
  const client = useQueryClient();
  return useMutation({
    mutationFn,
    onError: (error) => {
      // The CV or the employer's questions changed meanwhile: show the application as it is now.
      if (isApiError(error) && (error.code === "profile_changed" || error.code === "answers_missing"))
        void client.invalidateQueries({ queryKey: applicationsKeys.one(id) });
      if (feedback) haptic("error");
    },
    onSuccess: async ({ application }) => {
      if (feedback) haptic("success");
      client.setQueryData<Application>(applicationsKeys.one(id), (previous) =>
        previous
          ? {
              ...previous,
              ...application,
              automatic: previous.automatic,
              needsCandidate: previous.needsCandidate,
              changes: previous.changes,
            }
          : application,
      );
      await Promise.all([
        client.invalidateQueries({ queryKey: applicationsKeys.one(id) }),
        client.invalidateQueries({ queryKey: applicationsKeys.list }),
        client.invalidateQueries({ queryKey: profileKeys.today }),
      ]);
    },
  });
}

export function usePatchApplication(id: string) {
  return useApplicationMutation(id, (body: { message?: Materials["message"]; cv?: Materials["cv"] }) =>
    unwrap(api.PATCH("/api/v1/applications/{id}", { params: { path: { id } }, body })),
  );
}
export function useApproveApplication(id: string) {
  return useApplicationMutation(id, () => unwrap(api.POST("/api/v1/applications/{id}/approve", { params: { path: { id } } })), true);
}
/** HIRING_PLAN.md H9: answers to the employer's questions; `save` also keeps an answer for next time. */
export function useAnswerQuestions(id: string) {
  const client = useQueryClient();
  const mutation = useApplicationMutation(id, (answers: { id: string; answer: string; save?: boolean }[]) =>
    unwrap(api.PUT("/api/v1/applications/{id}/answers", { params: { path: { id } }, body: { answers } })),
  );
  return {
    ...mutation,
    answer: (answers: { id: string; answer: string; save?: boolean }[], onDone?: () => void) =>
      mutation.mutate(answers, {
        onSuccess: () => {
          if (answers.some((a) => a.save)) void client.invalidateQueries({ queryKey: profileAnswersOptions.queryKey });
          onDone?.();
        },
      }),
  };
}
export function useUndoApplication(id: string) {
  return useApplicationMutation(id, () => unwrap(api.POST("/api/v1/applications/{id}/undo", { params: { path: { id } } })), true);
}
export function useRetryApplication(id: string) {
  return useApplicationMutation(id, () => unwrap(api.POST("/api/v1/applications/{id}/retry", { params: { path: { id } } })));
}
export function useRegenerateApplication(id: string) {
  return useApplicationMutation(id, (body: { language?: "auto" | "en" | "ru" | "uz" | "uz_cyrl" } | undefined) =>
    unwrap(api.POST("/api/v1/applications/{id}/regenerate", { params: { path: { id } }, body: body ?? {} })),
  );
}
export function useRefreshCurrentCv(id: string) {
  return useApplicationMutation(id, () => unwrap(api.POST("/api/v1/applications/{id}/refresh-cv", { params: { path: { id } } })));
}
export function useMarkSent(id: string) {
  return useApplicationMutation(id, () => unwrap(api.POST("/api/v1/applications/{id}/sent", { params: { path: { id } } })), true);
}
export function useSetApplicationStatus(id: string) {
  return useApplicationMutation(
    id,
    (status: Extract<ApplicationStatus, "responded" | "interview" | "offer" | "rejected" | "no_response" | "withdrawn">) =>
      unwrap(api.POST("/api/v1/applications/{id}/status", { params: { path: { id } }, body: { status } })),
  );
}
export const useWithdrawApplication = (id: string) => useSetApplicationStatus(id);

export const followUpOptions = (id: string) =>
  queryOptions({
    queryKey: applicationsKeys.followUp(id),
    queryFn: () => unwrap(api.GET("/api/v1/applications/{id}/follow-up", { params: { path: { id } } })),
  });
export function useFollowUp(id: string, open: boolean) {
  return useQuery({ ...followUpOptions(id), enabled: open });
}
export function useSaveFollowUp(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (draft: { subject: string | null; body: string }) =>
      unwrap(api.PUT("/api/v1/applications/{id}/follow-up", { params: { path: { id } }, body: draft })),
    onSuccess: (view) => client.setQueryData(applicationsKeys.followUp(id), view),
  });
}
export function useSendFollowUp(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => unwrap(api.POST("/api/v1/applications/{id}/follow-up/send", { params: { path: { id } } })),
    onSuccess: (view) => {
      haptic("success");
      client.setQueryData(applicationsKeys.followUp(id), view);
    },
    onError: () => haptic("error"),
  });
}
export function useMarkFollowUpSent(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => unwrap(api.POST("/api/v1/applications/{id}/follow-up/sent", { params: { path: { id } } })),
    onSuccess: (view) => {
      haptic("success");
      client.setQueryData(applicationsKeys.followUp(id), view);
    },
    onError: () => haptic("error"),
  });
}
export const offersOptions = queryOptions({ queryKey: applicationsKeys.offers, queryFn: () => unwrap(api.GET("/api/v1/offers")) });
export function useOffers() {
  return useQuery(offersOptions);
}
export type OfferInput = {
  salary: number | null;
  currency: "UZS" | "USD" | "EUR" | "RUB";
  period: "month" | "hour" | "day" | "week" | "year" | "project";
  gross: boolean | null;
  startDate: string | null;
  deadline: string | null;
  notes: string | null;
};
export function useSaveOffer(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: OfferInput) => unwrap(api.PUT("/api/v1/applications/{id}/offer", { params: { path: { id } }, body })),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: applicationsKeys.offers }),
        client.invalidateQueries({ queryKey: applicationsKeys.one(id) }),
        client.invalidateQueries({ queryKey: applicationsKeys.list }),
      ]);
    },
  });
}
