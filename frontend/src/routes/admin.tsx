import { createFileRoute, Navigate, redirect } from "@tanstack/react-router";
import { AdminDashboard } from "@/features/admin/AdminDashboard";
import { meQueryOptions, useMe } from "@/features/session/queries";

export const Route = createFileRoute("/admin")({
  beforeLoad: async ({ context, location }) => {
    const me = await context.queryClient.fetchQuery({ ...meQueryOptions, staleTime: 0 });
    if (!me) throw redirect({ to: "/login", search: { next: location.href } });
    if (me.role !== "admin") throw redirect({ to: "/today" });
  },
  component: AdminRoute,
});

function AdminRoute() {
  const me = useMe().data;
  if (!me) return <Navigate to="/login" search={{ next: "/admin" }} />;
  if (me.role !== "admin") return <Navigate to="/today" />;
  return <AdminDashboard user={me} />;
}
