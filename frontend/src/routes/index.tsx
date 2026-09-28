import { createFileRoute, redirect } from "@tanstack/react-router";
import { Landing } from "@/features/landing/Landing";
import { authConfigQueryOptions, meQueryOptions } from "@/features/session/queries";

/** Public home. Signed-in people go straight to Today; if the API can't be reached, the page still shows. */
export const Route = createFileRoute("/")({
  beforeLoad: async ({ context }) => {
    const me = await context.queryClient.ensureQueryData(meQueryOptions).catch(() => null);
    if (me) throw redirect({ to: "/today" });
  },
  // The bot's username for "Start in Telegram"; the page renders without it (the button then leads to sign-up).
  loader: ({ context }) => void context.queryClient.prefetchQuery(authConfigQueryOptions),
  component: Landing,
});
