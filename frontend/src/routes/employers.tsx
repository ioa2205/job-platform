import { createFileRoute, redirect } from "@tanstack/react-router";
import { EmployersLanding } from "@/features/employer/EmployersLanding";
import { authConfigQueryOptions } from "@/features/session/queries";

/** Public page for employers. Unreachable while the employer side is off. */
export const Route = createFileRoute("/employers")({
  beforeLoad: async ({ context }) => {
    const settings = await context.queryClient.ensureQueryData(authConfigQueryOptions).catch(() => null);
    if (!settings?.employerEnabled) throw redirect({ to: "/", replace: true });
  },
  component: EmployersLanding,
});
