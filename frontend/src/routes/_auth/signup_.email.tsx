import { createFileRoute, Navigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { EmailCodeFlow } from "@/features/auth/EmailCodeFlow";
import { authConfigQueryOptions } from "@/features/session/queries";
import { useI18n } from "@/i18n";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

export const Route = createFileRoute("/_auth/signup_/email")({
  staticData: { authPanel: "signup", authFoot: "consent" },
  component: EmailSignUp,
});

/** Sign-up with an email address confirmed by a code. Without email sending, the other ways are on /signup. */
function EmailSignUp() {
  const { t } = useI18n();
  const auth = useQuery(authConfigQueryOptions);
  useDocumentTitle(t("emailAuth.signup.title"));
  if (auth.data && !auth.data.emailEnabled) return <Navigate to="/signup" replace />;
  return <EmailCodeFlow purpose="signup" back="/signup" />;
}
