import { createFileRoute, Link, Navigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { EmailCodeFlow } from "@/features/auth/EmailCodeFlow";
import { authConfigQueryOptions } from "@/features/session/queries";
import { useI18n } from "@/i18n";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

export const Route = createFileRoute("/_auth/login_/reset")({
  staticData: { authPanel: "login", authFoot: "help" },
  component: ResetPassword,
});

/** A forgotten password: a code to the account's email. Without email sending, the Telegram link is the way. */
function ResetPassword() {
  const { t } = useI18n();
  const auth = useQuery(authConfigQueryOptions);
  useDocumentTitle(t("emailAuth.reset.title"));
  if (auth.data && !auth.data.emailEnabled) return <Navigate to="/login/email" search={{ recover: "telegram" }} replace />;
  return (
    <EmailCodeFlow
      purpose="reset"
      back="/login"
      footer={
        auth.data?.telegramEnabled && (
          <Link
            to="/login/email"
            search={{ recover: "telegram" }}
            className="mt-6 inline-flex min-h-11 items-center font-semibold text-ink hover:text-link-hover"
          >
            {t("emailAuth.reset.telegram")}
          </Link>
        )
      }
    />
  );
}
