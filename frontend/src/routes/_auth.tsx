import { createFileRoute, Outlet, redirect, useMatches } from "@tanstack/react-router";
import { AuthLayout } from "@/features/auth/AuthLayout";
import { employerHomeFor, homeFor, isEmployerPath, isSafeNext, peekNext } from "@/features/auth/session";
import { authConfigQueryOptions, meQueryOptions } from "@/features/session/queries";

/** Sign-up and sign-in. Already signed in? Go straight to the app (setup first). */
export const Route = createFileRoute("/_auth")({
  beforeLoad: async ({ context, location }) => {
    const me = await context.queryClient.ensureQueryData(meQueryOptions);
    if (!me) return;
    // Someone already signed in who opens the employer door goes to hiring, not to job search, and to the hiring page
    // the link names (an invite) when it names one.
    if (!location.pathname.startsWith("/employers/")) throw redirect({ to: homeFor(me) });
    const next = (location.search as { next?: unknown }).next;
    if (isSafeNext(next) && isEmployerPath(next)) throw redirect({ href: next });
    throw redirect({ to: employerHomeFor(me) });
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
