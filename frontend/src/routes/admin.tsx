import { createFileRoute, Navigate, redirect } from "@tanstack/react-router";
import { AdminDashboard } from "@/features/admin/AdminDashboard";
import { parseAdminSearch } from "@/features/admin/search";
import { SecondStepGate } from "@/features/admin/SecondStepGate";
import { meQueryOptions, useMe } from "@/features/session/queries";

export const Route = createFileRoute("/admin")({
  validateSearch: parseAdminSearch,
  beforeLoad: async ({ context, location }) => {
    const me = await context.queryClient.fetchQuery({ ...meQueryOptions, staleTime: 0 });
    if (!me) throw redirect({ to: "/login", search: { next: location.href } });
    if (me.role !== "admin") throw redirect({ to: "/today" });
  },
  component: AdminRoute,
});

function AdminRoute() {
  const me = useMe().data;
  const search = Route.useSearch();
  const navigate = Route.useNavigate();

  if (!me) return <Navigate to="/login" search={{ next: "/admin" }} />;
  if (me.role !== "admin") return <Navigate to="/today" />;
  return (
    <SecondStepGate>
      <AdminDashboard
        user={me}
        search={search}
        onSearchChange={(patch) =>
          void navigate({
            search: (prev) => ({ ...prev, ...patch }),
            replace: false,
          })
        }
      />
    </SecondStepGate>
  );
}
