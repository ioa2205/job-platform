import { createFileRoute, Navigate, Outlet, redirect, useMatches } from "@tanstack/react-router";
import { OnboardingLayout } from "@/features/onboarding/OnboardingLayout";
import { useLocaleSync } from "@/features/session/locale";
import { meQueryOptions, useMe } from "@/features/session/queries";

/** Setup after sign-up (D09 O01–O06). Signed-in only; the steps can be left and resumed any time. */
export const Route = createFileRoute("/onboarding")({
  beforeLoad: async ({ context, location }) => {
    const me = await context.queryClient.ensureQueryData(meQueryOptions);
    if (!me) throw redirect({ to: "/login", search: { next: location.href } });
  },
  component: Setup,
});

function Setup() {
  const me = useMe().data;
  const step = useMatches({ select: (matches) => matches.at(-1)?.staticData.setupStep });
  useLocaleSync(me);
  if (!me) return <Navigate to="/login" />;
  return (
    <OnboardingLayout step={step ?? 1}>
      <Outlet />
    </OnboardingLayout>
  );
}
