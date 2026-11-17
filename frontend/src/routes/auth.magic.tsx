import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { buttonClass } from "@/components/buttonStyles";
import { LoadingState } from "@/components/States";
import { AuthLayout } from "@/features/auth/AuthLayout";
import { AuthHeading, SupportLink } from "@/features/auth/parts";
import { isSuspended } from "@/features/auth/suspended";
import { useMagicSignIn } from "@/features/auth/queries";
import { useFinishSignIn } from "@/features/auth/session";
import { useI18n } from "@/i18n";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

/** A one-time sign-in link sent by the bot (Can't get in? → email → forgot password): /auth/magic?code=… */
export const Route = createFileRoute("/auth/magic")({
  validateSearch: (search: Record<string, unknown>): { code?: string } => (typeof search.code === "string" ? { code: search.code } : {}),
  component: MagicLink,
});

function MagicLink() {
  const { t } = useI18n();
  const { code } = Route.useSearch();
  const navigate = useNavigate();
  const magic = useMagicSignIn();
  const { mutate } = magic;
  const finish = useFinishSignIn();
  const [hadCode] = useState(() => Boolean(code));
  const used = useRef(false);
  const failed = !hadCode || magic.isError;
  useDocumentTitle(failed ? t("auth.magic.failed") : t("auth.working"));

  useEffect(() => {
    if (used.current) return;
    used.current = true;
    // Take the code out of the address bar and history before using it.
    void navigate({ to: "/auth/magic", search: {}, replace: true });
    if (code) mutate(code, { onSuccess: ({ user }) => finish(user) });
  }, [code, mutate, navigate, finish]);

  return (
    <AuthLayout panel="login" foot="help">
      {failed ? (
        <>
          <AuthHeading
            title={t("auth.magic.failed")}
            lead={isSuspended(magic.error) ? t("errors.account_suspended") : t("auth.magic.failedBody")}
          />
          {isSuspended(magic.error) && (
            <p className="mt-4">
              <SupportLink />
            </p>
          )}
          <Link to="/login" className={`${buttonClass({ size: "lg" })} mt-10`}>
            {t("auth.google.backToLogin")}
          </Link>
        </>
      ) : (
        <>
          <AuthHeading title={t("auth.working")} />
          <LoadingState className="mt-10" lines={1} />
        </>
      )}
    </AuthLayout>
  );
}
