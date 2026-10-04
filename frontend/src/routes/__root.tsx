import { createRootRouteWithContext, Link, Outlet, useRouter, type ErrorComponentProps } from "@tanstack/react-router";
import type { RouterContext } from "@/app/router";
import { buttonClass } from "@/components/buttonStyles";
import { ErrorState } from "@/components/States";
import { Wordmark } from "@/components/Wordmark";
import { useI18n } from "@/i18n";
import { useDocumentTitle } from "@/lib/useDocumentTitle";
import { TrafficTracker } from "@/features/admin/TrafficTracker";

export const Route = createRootRouteWithContext<RouterContext>()({
  component: () => (
    <>
      <TrafficTracker />
      <Outlet />
    </>
  ),
  notFoundComponent: NotFound,
  errorComponent: RootError,
});

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <main id="main" className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col justify-center gap-8 px-4 py-16 sm:px-6">
      <Wordmark className="text-[1.75rem]" />
      {children}
    </main>
  );
}

function NotFound() {
  const { t } = useI18n();
  useDocumentTitle(t("states.notFoundTitle"));
  return (
    <Frame>
      <div className="flex flex-col gap-4">
        <h1 className="font-display text-display-md font-medium">{t("states.notFoundTitle")}</h1>
        <p className="text-lg text-ink-2">{t("states.notFoundBody")}</p>
      </div>
      <Link to="/today" className={buttonClass({ size: "lg" }) + " self-start"}>
        {t("states.goToday")}
      </Link>
    </Frame>
  );
}

function RootError({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  const { t } = useI18n();
  useDocumentTitle(t("states.errorTitle"));
  return (
    <Frame>
      <ErrorState
        error={error}
        onRetry={() => {
          reset();
          void router.invalidate();
        }}
      />
    </Frame>
  );
}
