import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, unwrap } from "@/api/client";
import type { AssistantView, User } from "@/api/types";
import { sessionKeys } from "@/features/session/queries";
import { profileKeys } from "@/features/onboarding/queries";

export const assistantKeys = {
  view: ["assistant"] as const,
};

export const assistantQueryOptions = queryOptions({
  queryKey: assistantKeys.view,
  queryFn: () => unwrap(api.GET("/api/v1/assistant")),
});

export function useAssistant() {
  return useQuery(assistantQueryOptions);
}

/** Safety settings appear only after PUT returns the server's new view. */
type AssistantUpdate = {
  levels?: Record<string, 0 | 1 | 2 | 3>;
  autopilot?: { minScore?: number; salaryMin?: number | null; allowUnknownSalary?: boolean };
  dailyLimit?: number;
  undoMinutes?: number;
  repeatEmployerDays?: number;
  testMode?: boolean;
};

export function useSaveAssistant() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: AssistantUpdate) => unwrap(api.PUT("/api/v1/assistant", { body })),
    onSuccess: (view) => {
      queryClient.setQueryData(assistantKeys.view, view);
      void queryClient.invalidateQueries({ queryKey: profileKeys.today });
      void queryClient.invalidateQueries({ queryKey: ["daily-plan"] });
    },
  });
}

/**
 * What the assistant does right now, for the top bar. Pause and test mode come first; otherwise the
 * highest level any channel actually runs at (0 Suggest, 1 Prepare, 2 Send on approval, 3 Autopilot).
 */
export type AssistantMode = "paused" | "test" | "suggest" | "prepare" | "approve" | "autopilot";

const modeByLevel = ["suggest", "prepare", "approve", "autopilot"] as const;

export function assistantMode(view: Pick<AssistantView, "paused" | "testMode" | "channels">): AssistantMode {
  if (view.paused) return "paused";
  if (view.testMode) return "test";
  const highest = Math.max(0, ...view.channels.map((channel) => channel.effective));
  return modeByLevel[highest] ?? "suggest";
}

/**
 * Pause or resume everything. Not optimistic on purpose: this is a safety control, so the interface
 * shows "paused" only after the server has confirmed it.
 */
export function useSetPaused() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (paused: boolean) => unwrap(api.POST("/api/v1/assistant/pause", { body: { paused } })),
    onSuccess: (view) => {
      queryClient.setQueryData(assistantKeys.view, view);
      queryClient.setQueryData<User | null>(sessionKeys.me, (user) => (user ? { ...user, paused: view.paused } : user));
      void queryClient.invalidateQueries({ queryKey: profileKeys.today });
    },
  });
}
