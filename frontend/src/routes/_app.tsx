import { createFileRoute, Navigate, Outlet, redirect } from "@tanstack/react-router";
import { AppShell } from "@/features/layout/AppShell";
import { meQueryOptions, useMe } from "@/features/session/queries";

/** Everything behind sign-in. A session that ends later (401 anywhere) clears "me" and lands here too. */
export const Route = createFileRoute("/_app")({
  beforeLoad: async ({ context }) => {
    const me = await context.queryClient.ensureQueryData(meQueryOptions);
    if (!me) throw redirect({ to: "/" });
  },
  component: SignedIn,
});

function SignedIn() {
  const me = useMe().data;
  if (!me) return <Navigate to="/" />;
  return (
    <AppShell user={me}>
      <Outlet />
    </AppShell>
  );
}
