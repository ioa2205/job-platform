import { useRouter, useRouterState } from "@tanstack/react-router";
import { useEffect } from "react";
import { cleanJobSearch, hasActiveJobSearch, readLastJobSearch, validateOptionalJobSearch } from "../jobs/search";
import { parentTab, showBackButton } from "./back";
import { webApp } from "./webApp";

export function useBackButton() {
  const router = useRouter();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  useEffect(() => {
    const app = webApp();
    const back = app?.BackButton;
    if (!app?.isVersionAtLeast("6.1") || !back) return;
    if (!showBackButton(pathname)) {
      back.hide();
      return;
    }
    const onBack = () => {
      // TanStack's index counts app entries, unlike history.length (which includes outside sites).
      if ((router.history.location.state.__TSR_index ?? 0) > 0) router.history.back();
      else if (pathname.startsWith("/jobs/")) {
        const rawSearch = router.state.location.search as Record<string, unknown>;
        const search = hasActiveJobSearch(rawSearch) ? cleanJobSearch(validateOptionalJobSearch(rawSearch)) : readLastJobSearch();
        void router.navigate({ to: "/jobs", search, replace: true });
      } else void router.navigate({ to: parentTab(pathname), replace: true });
    };
    back.show();
    back.onClick(onBack);
    return () => {
      back.offClick(onBack);
      back.hide();
    };
  }, [pathname, router]);
}
