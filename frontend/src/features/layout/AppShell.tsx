import { useBackButton } from "@/features/telegram/useBackButton";
import { useRouterState } from "@tanstack/react-router";
import { useEffect, useRef, type ReactNode } from "react";
import type { User } from "@/api/types";
import { SetupBanner } from "@/features/onboarding/SetupBanner";
import { useLocaleSync } from "@/features/session/locale";
import { useI18n } from "@/i18n";
import { LiveRegion, OfflineBanner } from "./Status";
import { pageGutter, TabBar, TopBar } from "./TopBar";

/** The signed-in frame: skip link, top bar, offline banner, the page, and the phone tab bar. */
export function AppShell({ user, children }: { user: User; children: ReactNode }) {
  const { t } = useI18n();
  const main = useRef<HTMLElement>(null);
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const firstRender = useRef(true);
  useBackButton();

  useLocaleSync(user);

  // After navigating, move focus to the new page so keyboard and screen-reader users start at its top.
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    main.current?.focus({ preventScroll: true });
  }, [pathname]);

  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#main"
        className="fixed top-3 left-3 z-50 -translate-y-24 rounded-full bg-ink px-5 py-3 font-semibold text-white transition-transform focus-visible:translate-y-0"
      >
        {t("a11y.skipToContent")}
      </a>
      <TopBar user={user} />
      <OfflineBanner />
      <main
        id="main"
        ref={main}
        tabIndex={-1}
        className={`mx-auto w-full max-w-[90rem] min-w-0 flex-1 pt-4 pb-[calc(8rem+var(--safe-bottom))] outline-none lg:pt-8 lg:pb-16 ${pageGutter}`}
      >
        {user.onboardingStep !== "done" && <SetupBanner />}
        {children}
      </main>
      <TabBar />
      <LiveRegion />
    </div>
  );
}
