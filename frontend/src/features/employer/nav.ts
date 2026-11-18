import type { IconName } from "@/components/Icon";

/** The hiring workspace's four places (EMPLOYER_ADMIN_PLAN.md section 6): Overview, Vacancies, Applicants, Company. */
export const employerNavItems = [
  { to: "/employer", label: "employer.nav.overview", icon: "today" },
  { to: "/employer/vacancies", label: "employer.nav.vacancies", icon: "jobs" },
  { to: "/employer/applicants", label: "employer.nav.applicants", icon: "applications" },
  { to: "/employer/company", label: "employer.nav.company", icon: "briefcase" },
] as const satisfies readonly { to: string; label: `employer.nav.${string}`; icon: IconName }[];
