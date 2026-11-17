import type { IconName } from "@/components/Icon";

/**
 * The hiring workspace's places. EMPLOYER_ADMIN_PLAN.md section 6 names four (Overview, Vacancies, Applicants,
 * Company); Applicants arrives with applications (M5), so until then there are three.
 */
export const employerNavItems = [
  { to: "/employer", label: "employer.nav.overview", icon: "today" },
  { to: "/employer/vacancies", label: "employer.nav.vacancies", icon: "jobs" },
  { to: "/employer/company", label: "employer.nav.company", icon: "briefcase" },
] as const satisfies readonly { to: string; label: `employer.nav.${string}`; icon: IconName }[];
