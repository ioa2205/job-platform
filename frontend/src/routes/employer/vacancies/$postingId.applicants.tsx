import { createFileRoute, redirect } from "@tanstack/react-router";
import { listSearch, type ListState } from "@/features/employer/submissions";

/** The vacancy's applicants moved to the vacancy page (HIRING_PLAN.md H1); old links keep their filter. */
export const Route = createFileRoute("/employer/vacancies/$postingId/applicants")({
  validateSearch: (search: Record<string, unknown>): Partial<ListState> => listSearch(search),
  beforeLoad: ({ params, search }) => {
    throw redirect({ to: "/employer/vacancies/$postingId", params, search, replace: true });
  },
});
