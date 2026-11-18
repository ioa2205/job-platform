import { createFileRoute, Navigate, Outlet, redirect } from "@tanstack/react-router";
import { EmployerShell } from "@/features/employer/EmployerShell";
import { useWorkspace } from "@/features/employer/workspace";
import { authConfigQueryOptions, meQueryOptions } from "@/features/session/queries";

/** Pages that work before the person belongs to a company. */
const WITHOUT_COMPANY = new Set(["/employer/start", "/employer/join"]);

/**
 * The hiring workspace (EMPLOYER_ADMIN_PLAN.md → M1). Unreachable while the employer side is off; signed-in
 * only; without a company everything leads to creating one (or joining through an invite link).
 */
export const Route = createFileRoute("/employer")({
  beforeLoad: async ({ context, location }) => {
    const settings = await context.queryClient.ensureQueryData(authConfigQueryOptions).catch(() => null);
    if (!settings?.employerEnabled) throw redirect({ to: "/", replace: true });
    const me = await context.queryClient.ensureQueryData(meQueryOptions);
    if (!me) throw redirect({ to: "/employers/login", search: { next: location.href } });
    const path = location.pathname.replace(/\/$/, "");
    if (!me.companies.length && !WITHOUT_COMPANY.has(path)) throw redirect({ to: "/employer/start", replace: true });
  },
  component: Hiring,
});

function Hiring() {
  const { me, companies, selected } = useWorkspace();
  if (!me) return <Navigate to="/employers/login" />;
  return (
    <EmployerShell user={me} companies={companies} selected={selected}>
      <Outlet />
    </EmployerShell>
  );
}
