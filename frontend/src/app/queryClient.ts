import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { isApiError } from "@/api/errors";
import { sessionKeys } from "@/features/session/queries";

/**
 * One QueryClient per app. Client errors (4xx) are not retried: the same request would fail again.
 * A 401 anywhere means the session ended (expired, revoked from another device, signed out elsewhere);
 * clearing "me" sends the signed-in layout back to sign-in.
 */
export function createQueryClient(): QueryClient {
  const onError = (error: unknown) => {
    if (isApiError(error) && error.status === 401) client.setQueryData(sessionKeys.me, null);
  };

  const client: QueryClient = new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        retry: (failureCount, error) => !(isApiError(error) && error.isClientError) && failureCount < 2,
      },
      mutations: { retry: false },
    },
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
  });
  return client;
}
