import { isMiniApp } from "@/features/telegram/webApp";
import { createFileRoute, Link } from "@tanstack/react-router";
import { AuthHeading, MethodButtons, PhoneForm } from "@/features/auth/parts";
import { forgetEmployerNext, isSafeNext, rememberNext } from "@/features/auth/session";
import { rich, useI18n } from "@/i18n";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

export const Route = createFileRoute("/_auth/login")({
  // ?next=/jobs/12 — where to return after signing in (same-app paths only).
  validateSearch: (search: Record<string, unknown>): { next?: string } => (isSafeNext(search.next) ? { next: search.next } : {}),
  beforeLoad: ({ search }) => (search.next ? rememberNext(search.next) : forgetEmployerNext()),
  staticData: { authPanel: "login", authFoot: "help", authAudience: "candidate" },
  component: LogIn,
});

function LogIn() {
  const { t } = useI18n();
  useDocumentTitle(t("auth.login.title"));
  return (
    <>
      <AuthHeading title={t("auth.login.title")} lead={t("auth.login.lead")} />
      {isMiniApp() && (
        <p role="status" className="mt-6 rounded-panel bg-apricot-soft p-4 text-apricot-ink">
          {t("telegram.signInFailed")}
        </p>
      )}
      <div className="mt-10">
        <MethodButtons
          mode="login"
          phone={
            <div className="mt-5">
              <PhoneForm label={t("auth.login.orPhone")} />
            </div>
          }
        />
      </div>
      <p className="mt-12 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-ink-2">
        <Link to="/login/help" className="inline-flex min-h-11 items-center font-semibold text-ink hover:text-link-hover">
          {t("auth.login.cantGetIn")}
        </Link>
        <span>
          {rich(t("auth.login.newHere"), {
            link: (chunk) => (
              <Link to="/signup" className="font-semibold text-ink hover:text-link-hover">
                {chunk}
              </Link>
            ),
          })}
        </span>
      </p>
    </>
  );
}
