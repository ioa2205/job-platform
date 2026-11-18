import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { User } from "@/api/types";
import { isApiError } from "@/api/errors";
import { Button } from "@/components/Button";
import { localeInfo, rich, toApiLocale, useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { useNow } from "@/lib/useNow";
import { AuthError, AuthHeading, BackLink, CodeInput, FieldError, fieldClass } from "./parts";
import { useEmailCodeStart, useEmailReset, useEmailSignUp } from "./queries";
import { useFinishSignIn } from "./session";

type Purpose = "signup" | "reset";
type Unlinked = Array<"telegram" | "phone" | "google">;

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/** Email-code errors in email words ("check the email", not "check the SMS"); anything else as usual. */
function EmailError({ id, error }: { id: string; error: unknown }) {
  const { tCode } = useI18n();
  const own = isApiError(error) ? tCode("emailAuth.errors", error.code) : null;
  return own ? <FieldError id={id}>{own}</FieldError> : <AuthError id={id} error={error} />;
}

function Field({ label, hint, children, id }: { label: string; hint?: string; children: ReactNode; id: string }) {
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-[0.9375rem] font-medium text-ink-2">
        {label}
      </label>
      {children}
      {hint && <p className="text-sm leading-snug text-ink-3">{hint}</p>}
    </div>
  );
}

/**
 * Two steps with a code sent by email (LAUNCH_PLAN.md L3): the address, then the code with a password (and a name
 * when signing up). `signup` creates the account; `reset` sets a new password and signs in.
 */
export function EmailCodeFlow({ purpose, back, footer }: { purpose: Purpose; back: "/login" | "/signup"; footer?: ReactNode }) {
  const { t, locale } = useI18n();
  const start = useEmailCodeStart();
  const signUp = useEmailSignUp();
  const reset = useEmailReset();
  const finish = useFinishSignIn();
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [resendAt, setResendAt] = useState(0);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [codeMissing, setCodeMissing] = useState(false);
  const [done, setDone] = useState<{ user: User; unlinked: Unlinked } | null>(null);
  const ids = { email: useId(), name: useId(), password: useId(), error: useId() };
  const emailInput = useRef<HTMLInputElement>(null);
  const now = useNow(1000);
  const wait = Math.max(0, Math.ceil((resendAt - now) / 1000));
  const texts = purpose === "signup" ? "emailAuth.signup" : "emailAuth.reset";

  // The address field is the only thing on the first step: focus it (also after "Use another email").
  useEffect(() => {
    if (!sentTo) emailInput.current?.focus();
  }, [sentTo]);

  const send = (address: string, again = false) =>
    start.mutate(
      { email: address, purpose, locale: toApiLocale(locale) },
      {
        onSuccess: ({ resendAfterSeconds }) => {
          setSentTo(address);
          setResendAt(Date.now() + resendAfterSeconds * 1000);
          if (again) announce(t("emailAuth.sent"));
        },
      },
    );

  const askForCode = (event: FormEvent) => {
    event.preventDefault();
    send(email.trim());
  };

  // A wrong code is cleared, so the next one can be typed straight away (the boxes keep the error colour).
  const clearWrongCode = (error: unknown) => {
    if (isApiError(error) && error.code === "invalid_code") setCode("");
  };

  const confirm = (event: FormEvent) => {
    event.preventDefault();
    if (!sentTo) return;
    if (code.length !== 6) {
      setCodeMissing(true);
      return;
    }
    if (purpose === "signup") {
      signUp.mutate(
        { email: sentTo, code, password, displayName: name.trim() || undefined, locale: toApiLocale(locale) },
        { onSuccess: ({ user }) => finish(user), onError: clearWrongCode },
      );
    } else {
      reset.mutate(
        { email: sentTo, code, password },
        { onSuccess: ({ user, unlinked }) => (unlinked.length ? setDone({ user, unlinked }) : finish(user)), onError: clearWrongCode },
      );
    }
  };

  if (done) {
    const list = new Intl.ListFormat(localeInfo[locale].tag, { type: "conjunction" });
    return (
      <>
        <AuthHeading title={t("emailAuth.reset.unlinkedTitle")} />
        <p role="status" className="mt-8 rounded-panel bg-apricot-soft px-5 py-4 leading-relaxed text-apricot-ink">
          {t("emailAuth.reset.unlinkedBody", { methods: list.format(done.unlinked.map((m) => t(`emailAuth.methods.${m}`))) })}
        </p>
        <Button size="lg" className="mt-8 w-full" onClick={() => finish(done.user)}>
          {t("emailAuth.reset.continue")}
        </Button>
      </>
    );
  }

  if (!sentTo) {
    return (
      <>
        <BackLink fallback={back} />
        <AuthHeading title={t(`${texts}.title`)} lead={t(`${texts}.lead`)} />
        <form onSubmit={askForCode} className="mt-10 flex flex-col gap-5">
          <Field id={ids.email} label={t("emailAuth.email")}>
            <input
              id={ids.email}
              type="email"
              required
              autoComplete="email"
              ref={emailInput}
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
                start.reset();
              }}
              aria-invalid={start.error ? true : undefined}
              aria-describedby={start.error ? ids.error : undefined}
              className={fieldClass}
            />
          </Field>
          {start.error && <EmailError id={ids.error} error={start.error} />}
          <Button type="submit" size="lg" className="w-full" busy={start.isPending}>
            {t("emailAuth.sendCode")}
          </Button>
        </form>
        {footer}
      </>
    );
  }

  const finishing = purpose === "signup" ? signUp : reset;
  const error = finishing.error ?? start.error;
  const codeError = isApiError(finishing.error) && ["invalid_code", "too_many_attempts"].includes(finishing.error.code);

  return (
    <>
      <AuthHeading
        title={t(`${texts}.codeTitle`)}
        lead={rich(t("emailAuth.codeLead", { email: sentTo }), {
          b: (chunk) => (
            <b className="font-semibold break-all text-ink" dir="ltr">
              {chunk}
            </b>
          ),
        })}
      />
      <form onSubmit={confirm} className="mt-10 flex flex-col gap-5">
        {/* Lets password managers save the new password under this address. */}
        <input type="email" autoComplete="username" value={sentTo} readOnly hidden />
        <CodeInput
          value={code}
          onChange={(next) => {
            setCode(next);
            setCodeMissing(false);
            finishing.reset();
          }}
          label={t("emailAuth.codeLabel")}
          invalid={codeError || codeMissing}
          describedBy={error || codeMissing ? ids.error : undefined}
          disabled={finishing.isPending}
        />
        {purpose === "signup" && (
          <Field id={ids.name} label={t("emailAuth.signup.name")}>
            <input
              id={ids.name}
              type="text"
              autoComplete="name"
              maxLength={100}
              value={name}
              onChange={(event) => setName(event.target.value)}
              className={fieldClass}
            />
          </Field>
        )}
        <Field id={ids.password} label={t(`${texts}.password`)} hint={t("emailAuth.signup.passwordHint")}>
          <input
            id={ids.password}
            type="password"
            required
            minLength={10}
            maxLength={128}
            autoComplete="new-password"
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
              finishing.reset();
            }}
            aria-invalid={isApiError(finishing.error) && finishing.error.code === "weak_password" ? true : undefined}
            aria-describedby={error ? ids.error : undefined}
            className={fieldClass}
          />
        </Field>
        {codeMissing && !error && <FieldError id={ids.error}>{t("emailAuth.codeMissing")}</FieldError>}
        {error && <EmailError id={ids.error} error={error} />}
        <Button type="submit" size="lg" className="w-full" busy={finishing.isPending}>
          {t(`${texts}.submit`)}
        </Button>
      </form>
      <div className="mt-6 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-[0.9375rem]">
        {wait > 0 ? (
          <span className="text-ink-3 tabular-nums">{t("emailAuth.resendIn", { time: clock(wait) })}</span>
        ) : (
          <Button variant="quiet" size="md" className="-ml-5" onClick={() => send(sentTo, true)} busy={start.isPending}>
            {t("emailAuth.resend")}
          </Button>
        )}
        <button
          type="button"
          onClick={() => {
            setSentTo(null);
            setCode("");
            finishing.reset();
            start.reset();
          }}
          className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-ink hover:text-link-hover"
        >
          {t("emailAuth.otherEmail")}
        </button>
      </div>
      <p className="mt-8 text-sm leading-relaxed text-ink-3">{t("emailAuth.spam")}</p>
    </>
  );
}
