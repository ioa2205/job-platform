import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, unwrap } from "@/api/client";
import type { AssistantLevel, CvDocument, Fact, FactKind, Preferences, Profile, User } from "@/api/types";
import { assistantKeys } from "@/features/assistant/queries";
import { sessionKeys } from "@/features/session/queries";
import { shrinkImage } from "@/lib/shrinkImage";

export const profileKeys = {
  profile: ["profile"] as const,
  document: (id: string) => ["profile", "document", id] as const,
  connections: ["connections"] as const,
  today: ["today"] as const,
};

export const profileQueryOptions = queryOptions({
  queryKey: profileKeys.profile,
  queryFn: () => unwrap(api.GET("/api/v1/profile")),
});

export function useProfile() {
  return useQuery(profileQueryOptions);
}

/** The newest CV the person gave (file or answers), if any. */
export function latestDocument(profile: Profile): CvDocument | undefined {
  return profile.documents.reduce<CvDocument | undefined>(
    (latest, doc) => (!latest || doc.createdAt > latest.createdAt ? doc : latest),
    undefined,
  );
}

export const isReading = (doc: CvDocument) => doc.status === "uploaded" || doc.status === "processing";

/** Follows one CV while the assistant reads it (every 2 seconds until it is read or fails). */
export function useDocument(id: string | undefined) {
  return useQuery({
    queryKey: profileKeys.document(id ?? ""),
    queryFn: async () => (await unwrap(api.GET("/api/v1/profile/documents/{id}", { params: { path: { id: id! } } }))).document,
    enabled: !!id,
    refetchInterval: (query) => (query.state.data && !isReading(query.state.data) ? false : 2000),
  });
}

/** The server moves onboarding forward on its own (CV read → "facts", preferences saved → "done"); keep "me" in step. */
function useRefreshMe() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: sessionKeys.me });
}

export function useUploadCv() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (original: File) => {
      const file = await shrinkImage(original);
      const form = new FormData();
      form.append("file", file, file.name);
      // openapi-fetch leaves FormData alone, so the browser sets the multipart boundary.
      return (await unwrap(api.POST("/api/v1/profile/cv", { body: form as never, bodySerializer: (body) => body as unknown as FormData })))
        .document;
    },
    onSuccess: (doc) => queryClient.setQueryData(profileKeys.document(doc.id), doc),
  });
}

export function useSendCvText() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (text: string) => (await unwrap(api.POST("/api/v1/profile/cv-text", { body: { text } }))).document,
    // The CV step picks up the newest document from the profile, so refresh it before moving there.
    onSuccess: (doc) => {
      queryClient.setQueryData(profileKeys.document(doc.id), doc);
      return queryClient.invalidateQueries({ queryKey: profileKeys.profile });
    },
  });
}

function patchFacts(queryClient: ReturnType<typeof useQueryClient>, update: (facts: Fact[]) => Fact[]) {
  queryClient.setQueryData<Profile>(profileKeys.profile, (profile) => (profile ? { ...profile, facts: update(profile.facts) } : profile));
}

function refreshFactDependents(queryClient: ReturnType<typeof useQueryClient>) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: ["applications"] }),
    queryClient.invalidateQueries({ queryKey: ["profile", "review"] }),
    queryClient.invalidateQueries({ queryKey: ["profile", "cv-preview"] }),
    queryClient.invalidateQueries({ queryKey: ["insights", "skill-gaps"] }),
    queryClient.invalidateQueries({ queryKey: profileKeys.today }),
    queryClient.invalidateQueries({ queryKey: ["feed"] }),
  ]);
}

export function useAddFact() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: { kind: FactKind; text: string; data?: Record<string, unknown> }) =>
      (await unwrap(api.POST("/api/v1/profile/facts", { body }))).fact,
    onSuccess: (fact) => {
      patchFacts(queryClient, (facts) => [...facts, fact]);
      return refreshFactDependents(queryClient);
    },
  });
}

export function useEditFact() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...body }: { id: string; text?: string; data?: Record<string, unknown>; status?: "confirmed" | "rejected" }) =>
      (await unwrap(api.PATCH("/api/v1/profile/facts/{id}", { params: { path: { id } }, body }))).fact,
    onSuccess: (fact) => {
      patchFacts(queryClient, (facts) => facts.map((item) => (item.id === fact.id ? fact : item)));
      return refreshFactDependents(queryClient);
    },
  });
}

export function useConfirmFacts() {
  const refreshMe = useRefreshMe();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (ids?: string[]) => unwrap(api.POST("/api/v1/profile/facts/confirm", { body: ids ? { ids } : {} })),
    onSuccess: async () => {
      await Promise.all([
        refreshMe(),
        queryClient.invalidateQueries({ queryKey: profileKeys.profile }),
        refreshFactDependents(queryClient),
      ]);
    },
  });
}

export function useSavePreferences() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: Preferences) => unwrap(api.PUT("/api/v1/profile/preferences", { body })),
    onSuccess: ({ preferences, onboardingStep }) => {
      queryClient.setQueryData<Profile>(profileKeys.profile, (profile) => (profile ? { ...profile, preferences } : profile));
      queryClient.setQueryData<User | null>(sessionKeys.me, (user) =>
        user ? { ...user, onboardingStep: onboardingStep as User["onboardingStep"] } : user,
      );
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: profileKeys.today }),
        queryClient.invalidateQueries({ queryKey: ["feed"] }),
      ]);
    },
  });
}

/** One starting level for every channel, capped at what each channel supports. */
export function useSetStartingLevel() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ level, channels }: { level: AssistantLevel; channels: { channel: string; max: AssistantLevel }[] }) =>
      unwrap(
        api.PUT("/api/v1/assistant", {
          body: { levels: Object.fromEntries(channels.map(({ channel, max }) => [channel, Math.min(level, max) as AssistantLevel])) },
        }),
      ),
    onSuccess: (view) => queryClient.setQueryData(assistantKeys.view, view),
  });
}

export const connectionsQueryOptions = queryOptions({
  queryKey: profileKeys.connections,
  queryFn: () => unwrap(api.GET("/api/v1/connections")),
});

export function useConnectGmail() {
  return useMutation({ mutationFn: () => unwrap(api.POST("/api/v1/connections/google/start")) });
}

/**
 * The day at a glance. Right after setup the first matching run is still going, so `waitForFirstRun`
 * refreshes every 5 seconds (for up to 2 minutes) until the first vacancies show up.
 */
export function useToday({ waitForFirstRun = false } = {}) {
  return useQuery({
    queryKey: profileKeys.today,
    queryFn: () => unwrap(api.GET("/api/v1/today")),
    refetchInterval: (query) =>
      waitForFirstRun && query.state.dataUpdateCount < 24 && (query.state.data?.overnight.newVacancies ?? 0) === 0 ? 5000 : false,
  });
}
