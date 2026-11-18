import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { AuthHeading, MethodButtons, PhoneForm } from "@/features/auth/parts";
import { isSafeNext, rememberEmployerNext } from "@/features/auth/session";
import { authConfigQueryOptions } from "@/features/session/queries";
import { rich, useI18n } from "@/i18n";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

/**
 * Employer log-in (LAUNCH_PLAN.md L4): lands in the hiring workspace (`next`, by default `/employer`, which sends someone
 * without a company on to creating one).
 */
export const Route = createFileRoute("/_auth/employers/login")({
  validateSearch: (search: Record<string, unknown>): { next?: string } => (isSafeNext(search.next) ? { next: search.next } : {}),
  beforeLoad: async ({ context, search }) => {
    const settings = await context.queryClient.ensureQueryData(authConfigQueryOptions).catch(() => null);
    if (!settings?.employerEnabled) throw redirect({ to: "/login", replace: true });
    rememberEmployerNext(search.next, "/employer");
  },
  staticData: { authPanel: "login", authFoot: "help", authAudience: "employer" },
  component: EmployerLogIn,
});

function EmployerLogIn() {
  const { t } = useI18n();
  useDocumentTitle(t("employer.doors.auth.loginTitle"));
  const link = "font-semibold text-ink hover:text-link-hover";
  return (
    <>
      <AuthHeading title={t("employer.doors.auth.loginTitle")} lead={t("employer.doors.auth.loginLead")} />
      <div className="mt-10">
        <MethodButtons
          mode="login"
          audience="employer"
          phone={
            <div className="mt-5">
              <PhoneForm label={t("auth.login.orPhone")} />
            </div>
          }
        />
      </div>
      <div className="mt-12 space-y-2 text-ink-2">
        <p>
          <Link to="/login/help" className="inline-flex min-h-11 items-center font-semibold text-ink hover:text-link-hover">
            {t("auth.login.cantGetIn")}
          </Link>
        </p>
        <p>
          {rich(t("employer.doors.auth.newHere"), {
            link: (chunk) => (
              <Link to="/employers/signup" className={link}>
                {chunk}
              </Link>
            ),
          })}
        </p>
        <p>
          {rich(t("employer.doors.auth.seekerLogin"), {
            link: (chunk) => (
              <Link to="/login" className={link}>
                {chunk}
              </Link>
            ),
          })}
        </p>
      </div>
    </>
  );
}
