import { createFileRoute, redirect } from "@tanstack/react-router";
import { takeConnectReturn } from "@/features/onboarding/connect";

/**
 * Where the API returns after Gmail consent (?connected=google or ?error=<code>). If setup started the
 * connection, go back there with the result. The full connections screen comes with Settings (step 6).
 */
export const Route = createFileRoute("/_app/settings/connections")({
  validateSearch: (search: Record<string, unknown>): { connected?: string; error?: string } => ({
    connected: typeof search.connected === "string" ? search.connected.slice(0, 20) : undefined,
    error: typeof search.error === "string" ? search.error.slice(0, 40) : undefined,
  }),
  beforeLoad: ({ search }) => {
    const back = takeConnectReturn();
    if (!back)
      throw redirect({
        to: "/settings/account",
        search: { connected: search.connected === "google" ? ("google" as const) : undefined, error: search.error },
        replace: true,
      });
    const result = new URLSearchParams();
    if (search.connected) result.set("connected", search.connected);
    if (search.error) result.set("error", search.error);
    throw redirect({ href: `${back}?${result}`, replace: true });
  },
});
