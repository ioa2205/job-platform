import { createFileRoute, Outlet, redirect, useMatches } from "@tanstack/react-router";
import { AuthLayout } from "@/features/auth/AuthLayout";
import { homeFor } from "@/features/auth/session";
import { authConfigQueryOptions, meQueryOptions } from "@/features/session/queries";

/** Sign-up and sign-in. Already signed in? Go straight to the app (setup first). */
export const Route = createFileRoute("/_auth")({
  beforeLoad: async ({ context }) => {
    const me = await context.queryClient.ensureQueryData(meQueryOptions);
    if (me) throw redirect({ to: homeFor(me) });
  },
  // Which methods are on decides what each page offers.
  loader: ({ context }) => context.queryClient.ensureQueryData(authConfigQueryOptions),
  component: AuthFrame,
});

function AuthFrame() {
  const page = useMatches({ select: (matches) => matches.at(-1)?.staticData });
  return (
    <AuthLayout panel={page?.authPanel ?? "login"} foot={page?.authFoot ?? "help"}>
      <Outlet />
    </AuthLayout>
  );
}
