import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { useState } from "react";
import { buttonClass } from "@/components/buttonStyles";
import { Icon } from "@/components/Icon";
import { AuthHeading, MethodButtons, PhoneForm } from "@/features/auth/parts";
import { isSafeNext, rememberEmployerNext } from "@/features/auth/session";
import { authConfigQueryOptions } from "@/features/session/queries";
import { rich, useI18n } from "@/i18n";
import { cn } from "@/lib/cn";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

/**
 * The employer door (LAUNCH_PLAN.md L4, F3): the same sign-up methods with employer words, Google and email first,
 * and the way on to creating a company kept (`next`, by default `/employer/start`).
 */
export const Route = createFileRoute("/_auth/employers/signup")({
  validateSearch: (search: Record<string, unknown>): { next?: string } => (isSafeNext(search.next) ? { next: search.next } : {}),
  beforeLoad: async ({ context, search }) => {
    const settings = await context.queryClient.ensureQueryData(authConfigQueryOptions).catch(() => null);
    if (!settings?.employerEnabled) throw redirect({ to: "/signup", replace: true });
    rememberEmployerNext(search.next, "/employer/start");
  },
  staticData: { authPanel: "signup", authFoot: "consent", authAudience: "employer" },
  component: EmployerSignUp,
});

function EmployerSignUp() {
  const { t } = useI18n();
  const [phoneOpen, setPhoneOpen] = useState(false);
  useDocumentTitle(t("employer.doors.auth.signupTitle"));
  const link = "font-semibold text-ink hover:text-link-hover";

  return (
    <>
      <AuthHeading title={t("employer.doors.auth.signupTitle")} lead={t("employer.doors.auth.signupLead")} />
      <div className="mt-10">
        <MethodButtons
          mode="signup"
          audience="employer"
          phone={
            phoneOpen ? (
              <div className="mt-3 animate-fade-in">
                <PhoneForm label={t("auth.phone.label")} focusOnMount />
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setPhoneOpen(true)}
                className={cn(buttonClass({ variant: "secondary", size: "lg" }), "w-full")}
              >
                <Icon name="phone" size={18} />
                {t("auth.signup.phone")}
              </button>
            )
          }
        />
      </div>
      <p className="mt-5 text-[0.9375rem] leading-relaxed text-ink-3">{t("employer.doors.auth.signupHint")}</p>
      <div className="mt-12 space-y-2 text-ink-2">
        <p>
          {rich(t("employer.doors.auth.haveAccount"), {
            link: (chunk) => (
              <Link to="/employers/login" className={link}>
                {chunk}
              </Link>
            ),
          })}
        </p>
        <p>
          {rich(t("employer.doors.auth.seekerSignup"), {
            link: (chunk) => (
              <Link to="/signup" className={link}>
                {chunk}
              </Link>
            ),
          })}
        </p>
      </div>
    </>
  );
}
