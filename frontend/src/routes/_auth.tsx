import { createFileRoute, Outlet, redirect, useMatches } from "@tanstack/react-router";
import { AuthLayout } from "@/features/auth/AuthLayout";
import { employerHomeFor, homeFor, isEmployerPath, peekNext } from "@/features/auth/session";
import { authConfigQueryOptions, meQueryOptions } from "@/features/session/queries";

/** Sign-up and sign-in. Already signed in? Go straight to the app (setup first). */
export const Route = createFileRoute("/_auth")({
  beforeLoad: async ({ context, location }) => {
    const me = await context.queryClient.ensureQueryData(meQueryOptions);
    // Someone already signed in who opens the employer door goes to hiring, not to job search.
    if (me) throw redirect({ to: location.pathname.startsWith("/employers/") ? employerHomeFor(me) : homeFor(me) });
  },
  // Which methods are on decides what each page offers.
  loader: ({ context }) => context.queryClient.ensureQueryData(authConfigQueryOptions),
  component: AuthFrame,
});

function AuthFrame() {
  const page = useMatches({ select: (matches) => matches.at(-1)?.staticData });
  // Steps shared by both doors (email, Telegram, codes) speak to whoever is headed to hiring.
  const audience = page?.authAudience ?? (isEmployerPath(peekNext()) ? "employer" : "candidate");
  return (
    <AuthLayout panel={page?.authPanel ?? "login"} foot={page?.authFoot ?? "help"} audience={audience}>
      <Outlet />
    </AuthLayout>
  );
}
