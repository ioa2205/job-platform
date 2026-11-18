import type { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "@/routeTree.gen";

export interface RouterContext {
  queryClient: QueryClient;
}

export function createAppRouter(queryClient: QueryClient) {
  return createRouter({
    routeTree,
    context: { queryClient },
    defaultPreload: "intent",
    // TanStack Query owns caching; the router always asks it.
    defaultPreloadStaleTime: 0,
    scrollRestoration: true,
  });
}

/** Which night panel and footnote a sign-in page shows (see features/auth/AuthLayout). */
export type AuthPanel = "signup" | "login" | "help";
export type AuthFoot = "consent" | "help" | "never";
/** Who a sign-in page speaks to; pages without one follow where the person is headed (`next`). */
export type AuthAudience = "candidate" | "employer";

/** Which onboarding step a page is (1–5), or "done" for the last screen (see features/onboarding). */
export type SetupStep = 1 | 2 | 3 | 4 | 5 | "done";

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
  interface StaticDataRouteOption {
    authPanel?: AuthPanel;
    authFoot?: AuthFoot;
    authAudience?: AuthAudience;
    setupStep?: SetupStep;
  }
}
