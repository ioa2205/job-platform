import { createFileRoute } from "@tanstack/react-router";
import { useId, useState, type FormEvent } from "react";
import { Button } from "@/components/Button";
import { AuthHeading, BackLink, FieldError, fieldClass } from "@/features/auth/parts";
import { useEmailLogin, useRecover } from "@/features/auth/queries";
import { useFinishSignIn } from "@/features/auth/session";
import { useI18n } from "@/i18n";
import { errorMessage } from "@/lib/errorMessage";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

export const Route = createFileRoute("/_auth/login_/email")({
  staticData: { authPanel: "login", authFoot: "help" },
  component: EmailLogIn,
});

/**
 * Email and password, for accounts created that way (the sign-up screens don't offer it). A forgotten
 * password is handled by a one-time link sent to the Telegram account linked to the email.
 */
function EmailLogIn() {
  const i18n = useI18n();
  const { t } = i18n;
  const login = useEmailLogin();
  const recover = useRecover();
  const finish = useFinishSignIn();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [forgot, setForgot] = useState(false);
  const emailId = useId();
  const passwordId = useId();
  const errorId = useId();
  useDocumentTitle(t("auth.email.title"));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (forgot) recover.mutate(email.trim());
    else login.mutate({ email: email.trim(), password }, { onSuccess: ({ user }) => finish(user) });
  };

  const error = forgot ? recover.error : login.error;

  return (
    <>
      <BackLink />
      <AuthHeading title={t("auth.email.title")} lead={forgot ? t("auth.email.recoverLead") : t("auth.email.lead")} />
      <form onSubmit={submit} className="mt-10 flex flex-col gap-5">
        <div className="flex flex-col gap-2">
          <label htmlFor={emailId} className="text-[0.9375rem] font-medium text-ink-2">
            {t("auth.email.email")}
          </label>
          <input
            id={emailId}
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            aria-describedby={error ? errorId : undefined}
            className={fieldClass}
          />
        </div>
        {!forgot && (
          <div className="flex flex-col gap-2">
            <label htmlFor={passwordId} className="text-[0.9375rem] font-medium text-ink-2">
              {t("auth.email.password")}
            </label>
            <input
              id={passwordId}
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              aria-invalid={login.error ? true : undefined}
              aria-describedby={error ? errorId : undefined}
              className={fieldClass}
            />
          </div>
        )}
        {error && <FieldError id={errorId}>{errorMessage(i18n, error)}</FieldError>}
        {forgot && recover.isSuccess ? (
          <p role="status" className="animate-fade-in rounded-panel bg-lime-soft px-5 py-4 text-lime-ink">
            {t("auth.email.recoverSent")}
          </p>
        ) : (
          <Button type="submit" size="lg" className="w-full" busy={forgot ? recover.isPending : login.isPending}>
            {forgot ? t("auth.email.recoverSend") : t("auth.email.submit")}
          </Button>
        )}
      </form>
      {!forgot && (
        <button
          type="button"
          onClick={() => setForgot(true)}
          className="mt-6 inline-flex min-h-11 cursor-pointer items-center font-semibold text-ink hover:text-link-hover"
        >
          {t("auth.email.forgot")}
        </button>
      )}
    </>
  );
}
