import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { buttonClass } from "@/components/buttonStyles";
import { LoadingState } from "@/components/States";
import { AuthLayout } from "@/features/auth/AuthLayout";
import { AuthHeading } from "@/features/auth/parts";
import { useFinishSignIn } from "@/features/auth/session";
import { meQueryOptions } from "@/features/session/queries";
import { useI18n } from "@/i18n";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

interface CallbackSearch {
  status: "ok" | "error";
  code?: string;
  intent?: string;
}

/** Where the API sends the browser back after Google: ?status=ok|error&code=…&intent=sign_in|link. */
export const Route = createFileRoute("/auth/callback")({
  validateSearch: (search: Record<string, unknown>): CallbackSearch => ({
    status: search.status === "ok" ? "ok" : "error",
    code: typeof search.code === "string" ? search.code : undefined,
    intent: typeof search.intent === "string" ? search.intent : undefined,
  }),
  component: GoogleCallback,
});

function GoogleCallback() {
  const i18n = useI18n();
  const { t } = i18n;
  const { status, code, intent } = Route.useSearch();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const finish = useFinishSignIn();
  const [failed, setFailed] = useState(status !== "ok");
  const started = useRef(false);
  useDocumentTitle(failed ? t("auth.google.failed") : t("auth.working"));

  useEffect(() => {
    if (status !== "ok" || started.current) return;
    started.current = true;
    queryClient
      .fetchQuery({ ...meQueryOptions, staleTime: 0 })
      .then((user) => {
        if (!user) return setFailed(true);
        // Linking Google from Settings returns here too; Settings arrives in build step 6.
        if (intent === "link") return void navigate({ to: "/today", replace: true });
        finish(user);
      })
      .catch(() => setFailed(true));
  }, [status, intent, queryClient, navigate, finish]);

  return (
    <AuthLayout panel="login" foot="help">
      {failed ? (
        <>
          <AuthHeading title={t("auth.google.failed")} lead={(code && i18n.tCode("errors", code)) || t("errors.unknown")} />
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
