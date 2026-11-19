import { queryOptions, useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { api, unwrap } from "@/api/client";
import type { paths } from "@/api/schema";

type Base = "/api/v1/employer/companies/{companyId}/postings/{postingId}";
export type PostingPage = paths[Base]["get"]["responses"][200]["content"]["application/json"];
export type Posting = PostingPage["posting"];
/** How a posting is doing (HIRING_PLAN.md H1); null numbers are ones the data cannot support yet. */
export type PostingCounts = PostingPage["counts"];
export type SeriesDay = PostingPage["series"][number];
export type PostingRow = Posting & { counts: PostingCounts };
export type PostingStatus = Posting["status"];
export type PostingContent = Posting["content"];
/** What the client sends: the API writes `requirements` itself from the must-haves and nice-to-haves. */
export type PostingInput = NonNullable<paths[Base]["patch"]["requestBody"]>["content"]["application/json"]["content"];
export type ClosedReason = "filled" | "cancelled" | "other";
export type PublishOutcome = "published" | "pending_review";

export const postingKeys = {
  all: (companyId: string) => ["employer", "postings", companyId] as const,
  one: (companyId: string, postingId: string) => ["employer", "postings", companyId, postingId] as const,
  page: (companyId: string, postingId: string) => ["employer", "postings", companyId, postingId, "page"] as const,
};

export const postingsQueryOptions = (companyId: string) =>
  queryOptions({
    queryKey: postingKeys.all(companyId),
    queryFn: async (): Promise<PostingRow[]> =>
      (await unwrap(api.GET("/api/v1/employer/companies/{companyId}/postings", { params: { path: { companyId } } }))).items,
  });

/** The vacancy page: the posting, its counts and the last 30 days. */
export const postingPageQueryOptions = (companyId: string, postingId: string) =>
  queryOptions({
    queryKey: postingKeys.page(companyId, postingId),
    queryFn: (): Promise<PostingPage> =>
      unwrap(api.GET("/api/v1/employer/companies/{companyId}/postings/{postingId}", { params: { path: { companyId, postingId } } })),
  });

export const postingQueryOptions = (companyId: string, postingId: string) =>
  queryOptions({
    queryKey: postingKeys.one(companyId, postingId),
    queryFn: async () =>
      (await unwrap(api.GET("/api/v1/employer/companies/{companyId}/postings/{postingId}", { params: { path: { companyId, postingId } } })))
        .posting,
  });

/** Keeps the list, the posting's own cache and its vacancy page in step after any change. */
export async function storePosting(client: QueryClient, companyId: string, posting: Posting) {
  client.setQueryData(postingKeys.one(companyId, posting.id), posting);
  client.setQueryData(postingKeys.page(companyId, posting.id), (old: PostingPage | undefined) => (old ? { ...old, posting } : old));
  await Promise.all([
    client.invalidateQueries({ queryKey: postingKeys.all(companyId), exact: true }),
    client.invalidateQueries({ queryKey: postingKeys.page(companyId, posting.id) }),
  ]);
}

function useStore(companyId: string) {
  const client = useQueryClient();
  return (posting: Posting) => storePosting(client, companyId, posting);
}

export function useParsePost(companyId: string) {
  return useMutation({
    mutationFn: (text: string) =>
      unwrap(api.POST("/api/v1/employer/companies/{companyId}/postings/parse", { params: { path: { companyId } }, body: { text } })),
  });
}

export function useCreatePosting(companyId: string) {
  const store = useStore(companyId);
  return useMutation({
    mutationFn: async (body: { content: PostingInput; sourceText?: string | null }) =>
      (await unwrap(api.POST("/api/v1/employer/companies/{companyId}/postings", { params: { path: { companyId } }, body }))).posting,
    onSuccess: store,
  });
}

export function useSavePosting(companyId: string, postingId: string) {
  const store = useStore(companyId);
  return useMutation({
    mutationFn: async (content: PostingInput) =>
      (
        await unwrap(
          api.PATCH("/api/v1/employer/companies/{companyId}/postings/{postingId}", {
            params: { path: { companyId, postingId } },
            body: { content },
          }),
        )
      ).posting,
    onSuccess: store,
  });
}

export function usePublishPosting(companyId: string, postingId: string) {
  const store = useStore(companyId);
  return useMutation({
    mutationFn: async (action: "publish" | "resume") => {
      const options = { params: { path: { companyId, postingId } } };
      return unwrap(
        action === "publish"
          ? api.POST("/api/v1/employer/companies/{companyId}/postings/{postingId}/publish", options)
          : api.POST("/api/v1/employer/companies/{companyId}/postings/{postingId}/resume", options),
      );
    },
    onSuccess: (result) => store(result.posting),
  });
}

export function usePostingAction(companyId: string) {
  const store = useStore(companyId);
  return useMutation({
    mutationFn: async ({
      postingId,
      action,
      reason,
    }: {
      postingId: string;
      action: "pause" | "extend" | "close";
      reason?: ClosedReason;
    }) => {
      const params = { path: { companyId, postingId } };
      const result =
        action === "pause"
          ? await unwrap(api.POST("/api/v1/employer/companies/{companyId}/postings/{postingId}/pause", { params }))
          : action === "extend"
            ? await unwrap(api.POST("/api/v1/employer/companies/{companyId}/postings/{postingId}/extend", { params }))
            : await unwrap(
                api.POST("/api/v1/employer/companies/{companyId}/postings/{postingId}/close", { params, body: { reason: reason! } }),
              );
      return result.posting;
    },
    onSuccess: store,
  });
}

export function useDeleteDraft(companyId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (postingId: string) =>
      unwrap(api.DELETE("/api/v1/employer/companies/{companyId}/postings/{postingId}", { params: { path: { companyId, postingId } } })),
    onSuccess: () => client.invalidateQueries({ queryKey: postingKeys.all(companyId) }),
  });
}

/** One item per line, blank lines dropped; the API takes up to 20 items. */
export const linesToList = (text: string) =>
  text
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);

/** Comma-separated words, as typed in the skills and languages fields. */
export const commasToList = (text: string) =>
  text
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
