import { createFileRoute, Link, Navigate } from "@tanstack/react-router";
import { useId, useState } from "react";
import { Button } from "@/components/Button";
import { AuthHeading, BackLink, CodeInput, FieldError } from "@/features/auth/parts";
import { displayNumber, pendingPhone } from "@/features/auth/phone";
import { usePhoneStart, usePhoneVerify } from "@/features/auth/queries";
import { useFinishSignIn } from "@/features/auth/session";
import { announce } from "@/lib/announce";
import { errorMessage } from "@/lib/errorMessage";
import { rich, toApiLocale, useI18n } from "@/i18n";
import { useDocumentTitle } from "@/lib/useDocumentTitle";
import { useNow } from "@/lib/useNow";

export const Route = createFileRoute("/_auth/login_/code")({
  staticData: { authPanel: "login", authFoot: "help" },
  component: EnterCode,
});

/** Without a number waiting for its code (for example after a reload) this step starts over. */
function EnterCode() {
  const pending = pendingPhone.get();
  if (!pending) return <Navigate to="/login" replace />;
  return <CodeStep phone={pending.phone} firstResendAt={pending.resendAt} />;
}

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

function CodeStep({ phone, firstResendAt }: { phone: string; firstResendAt: number }) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const verify = usePhoneVerify();
  const resend = usePhoneStart();
  const finish = useFinishSignIn();
  const [code, setCode] = useState("");
  const [resendAt, setResendAt] = useState(firstResendAt);
  const errorId = useId();
  const now = useNow(1000);
  const wait = Math.max(0, Math.ceil((resendAt - now) / 1000));
  useDocumentTitle(t("auth.code.title"));

  const change = (next: string) => {
    setCode(next);
    verify.reset();
    if (next.length < 6) return;
    verify.mutate(
      { phone, code: next, locale: toApiLocale(locale) },
      {
        onSuccess: ({ user }) => {
          pendingPhone.clear();
          finish(user);
        },
        onError: () => setCode(""),
      },
    );
  };

  const sendAgain = () =>
    resend.mutate(phone, {
      onSuccess: ({ resendAfterSeconds }) => {
        pendingPhone.set(phone, resendAfterSeconds);
        setResendAt(Date.now() + resendAfterSeconds * 1000);
        announce(t("auth.code.sent"));
      },
    });

  const error = verify.error ?? resend.error;

  return (
    <>
      <BackLink />
      <AuthHeading
        title={t("auth.code.title")}
        lead={rich(t("auth.code.lead", { phone: displayNumber(phone) }), {
          b: (chunk) => (
            <b className="font-semibold whitespace-nowrap text-ink" dir="ltr">
              {chunk}
            </b>
          ),
        })}
      />
      <div className="mt-10 flex flex-col gap-4">
        <CodeInput
          value={code}
          onChange={change}
          label={t("auth.code.label")}
          invalid={Boolean(verify.error)}
          describedBy={error ? errorId : undefined}
          disabled={verify.isPending}
        />
        {error && <FieldError id={errorId}>{errorMessage(i18n, error)}</FieldError>}
      </div>
      <div className="mt-6 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-[0.9375rem]">
        {wait > 0 ? (
          <span className="text-ink-3 tabular-nums">{t("auth.code.resendIn", { time: clock(wait) })}</span>
        ) : (
          <Button variant="quiet" size="md" className="-ml-5" onClick={sendAgain} busy={resend.isPending}>
            {t("auth.code.resend")}
          </Button>
        )}
        <Link to="/login" className="inline-flex min-h-11 items-center font-semibold text-ink hover:text-link-hover">
          {t("auth.code.wrongNumber")}
        </Link>
      </div>
      <p className="mt-8 text-sm text-ink-3">{verify.isPending ? t("auth.working") : t("auth.code.auto")}</p>
    </>
  );
}
