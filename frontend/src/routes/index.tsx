import { createFileRoute, redirect } from "@tanstack/react-router";
import { Wordmark } from "@/components/Wordmark";
import { meQueryOptions } from "@/features/session/queries";
import { LanguageMenu } from "@/features/layout/LanguageMenu";
import { useDocumentTitle } from "@/lib/useDocumentTitle";
import { useI18n } from "@/i18n";

/** Public entry. Signed-in people go straight to Today. The landing page and sign-in arrive in build step 2. */
export const Route = createFileRoute("/")({
  beforeLoad: async ({ context }) => {
    const me = await context.queryClient.ensureQueryData(meQueryOptions);
    if (me) throw redirect({ to: "/today" });
  },
  component: Welcome,
});

function Welcome() {
  const { t } = useI18n();
  useDocumentTitle();
  return (
    <main id="main" className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col justify-center gap-8 px-4 py-16 sm:px-6">
      <div className="flex items-center justify-between">
        <Wordmark className="text-[1.75rem]" />
        <LanguageMenu />
      </div>
      <p className="text-lg text-ink-2">{t("states.comingSoon")}</p>
    </main>
  );
}
