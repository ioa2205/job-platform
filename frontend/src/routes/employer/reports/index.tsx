import { createFileRoute, redirect } from "@tanstack/react-router";

/** /employer/reports opens the newest weekly report (HIRING_PLAN.md H8). */
export const Route = createFileRoute("/employer/reports/")({
  beforeLoad: () => {
    throw redirect({ to: "/employer/reports/$week", params: { week: "latest" }, replace: true });
  },
});
