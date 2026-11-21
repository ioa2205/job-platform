import type { IconName } from "@/components/Icon";
import type { CompanyRole } from "./types";

/**
 * The hiring workspace's places (EMPLOYER_ADMIN_PLAN.md section 6, Interviews from HIRING_PLAN.md H7): Overview,
 * Vacancies, Applicants, Interviews, Company. The same list drives the desktop sidebar and the phone tab bar.
 */
export const employerNavItems = [
  { to: "/employer", label: "employer.nav.overview", icon: "today" },
  { to: "/employer/vacancies", label: "employer.nav.vacancies", icon: "jobs" },
  { to: "/employer/applicants", label: "employer.nav.applicants", icon: "applications" },
  { to: "/employer/interviews", label: "employer.nav.interviews", icon: "interviews" },
  { to: "/employer/company", label: "employer.nav.company", icon: "briefcase" },
] as const satisfies readonly { to: string; label: `employer.nav.${string}`; icon: IconName }[];

/** H12: interviewers see only Applicants (theirs) and Interviews; everyone else sees every place. */
export function navItemsFor(role: CompanyRole | undefined) {
  return role === "interviewer"
    ? employerNavItems.filter((item) => item.to === "/employer/applicants" || item.to === "/employer/interviews")
    : employerNavItems;
}
