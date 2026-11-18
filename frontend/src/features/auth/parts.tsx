import { useQuery } from "@tanstack/react-query";
import { Link, useCanGoBack, useNavigate, useRouter } from "@tanstack/react-router";
import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { encode } from "uqr";
import { Button } from "@/components/Button";
import { buttonClass } from "@/components/buttonStyles";
import { GoogleMark } from "@/components/GoogleMark";
import { Icon } from "@/components/Icon";
import { Wordmark } from "@/components/Wordmark";
import { authConfigQueryOptions } from "@/features/session/queries";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/cn";
import { supportLink } from "@/lib/config";
import { errorMessage } from "@/lib/errorMessage";
import { formatNational, fullNumber, nationalDigits, pendingPhone } from "./phone";
import { googleStartUrl, usePhoneStart } from "./queries";
import { isEmployerPath, peekNext } from "./session";
import { isSuspended } from "./suspended";

export function AuthHeading({ title, lead }: { title: string; lead?: ReactNode }) {
  return (
    <>
      <h1 className="font-display text-display-md font-medium sm:text-display-lg xl:text-display-xl">{title}</h1>
      {lead && <p className="mt-4 text-lg leading-relaxed text-ink-2">{lead}</p>}
    </>
  );
}

/** "← Back": to the previous step when there is one, otherwise to `fallback`. */
export function BackLink({ fallback = "/login", label }: { fallback?: "/login" | "/signup"; label?: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const canGoBack = useCanGoBack();
  const navigate = useNavigate();
  // Without history, someone headed to hiring goes back to the employer door they came through.
  const to = isEmployerPath(peekNext()) ? (fallback === "/signup" ? "/employers/signup" : "/employers/login") : fallback;
  return (
    <button
      type="button"
      onClick={() => (canGoBack ? router.history.back() : void navigate({ to }))}
      className="group mb-8 inline-flex min-h-11 cursor-pointer items-center gap-2 text-[0.9375rem] font-semibold text-ink-2 hover:text-ink"
    >
      <Icon name="arrowLeft" className="transition-transform duration-300 ease-settle group-hover:-translate-x-1" />
      {label ?? t("auth.back")}
    </button>
  );
}

/** A form error, announced when it appears. */
export function FieldError({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} role="alert" className="flex animate-fade-in items-start gap-2 text-sm leading-snug font-medium text-danger">
      <span aria-hidden="true" className="mt-1.5 size-1.5 shrink-0 rounded-full bg-danger" />
      {children}
    </p>
  );
}

export function SupportLink() {
  const { t } = useI18n();
  return (
    <a href={supportLink} target="_blank" rel="noopener noreferrer" className="font-semibold whitespace-nowrap text-ink underline">
      {t("auth.suspendedSupport")}
    </a>
  );
}

/** A sign-in error in the candidate's language; a suspended account also gets the way to support. */
export function AuthError({ id, error }: { id: string; error: unknown }) {
  const i18n = useI18n();
  return (
    <FieldError id={id}>
      <span>
        {errorMessage(i18n, error)}
        {isSuspended(error) && (
          <>
            {" "}
            <SupportLink />
          </>
        )}
      </span>
    </FieldError>
  );
}

/** Pill-shaped text field on the canvas; a lime ring shows focus. */
export const fieldClass =
  "h-[3.375rem] w-full rounded-full bg-surface px-5 text-base font-medium text-ink outline-none transition-shadow placeholder:font-normal placeholder:text-ink-4 focus-visible:shadow-[0_0_0_3px_var(--d09-lime)] aria-invalid:shadow-[0_0_0_2px_var(--d09-danger)]";

/** Uzbek mobile number and "Send code". On success the number waits in memory for the code step. */
export function PhoneForm({ label, focusOnMount = false }: { label: string; focusOnMount?: boolean }) {
  const i18n = useI18n();
  const { t } = i18n;
  const navigate = useNavigate();
  const start = usePhoneStart();
  const [digits, setDigits] = useState(() => nationalDigits(pendingPhone.get()?.phone ?? ""));
  const [invalid, setInvalid] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const errorId = useId();

  useEffect(() => {
    if (focusOnMount) input.current?.focus();
  }, [focusOnMount]);

  const message = invalid ? t("auth.phone.invalid") : start.error ? errorMessage(i18n, start.error) : null;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (digits.length !== 9) {
      setInvalid(true);
      input.current?.focus();
      return;
    }
    const phone = fullNumber(digits);
    start.mutate(phone, {
      onSuccess: ({ resendAfterSeconds }) => {
        pendingPhone.set(phone, resendAfterSeconds);
        void navigate({ to: "/login/code" });
      },
    });
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-3">
      <label htmlFor={inputId} className="text-[0.9375rem] font-medium text-ink-2">
        {label}
      </label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <div
          className={cn(
            "flex h-[3.375rem] min-w-0 flex-1 items-center rounded-full bg-surface pl-5 transition-shadow focus-within:shadow-[0_0_0_3px_var(--d09-lime)]",
            message && "shadow-[0_0_0_2px_var(--d09-danger)]",
          )}
        >
          <span aria-hidden="true" className="font-medium text-ink-3">
            {t("auth.phone.countryCode")}
          </span>
          <input
            ref={input}
            id={inputId}
            type="tel"
            inputMode="numeric"
            autoComplete="tel-national"
            placeholder={t("auth.phone.placeholder")}
            value={formatNational(digits)}
            onChange={(event) => {
              setDigits(nationalDigits(event.target.value));
              setInvalid(false);
              start.reset();
            }}
            aria-invalid={message ? true : undefined}
            aria-describedby={message ? errorId : undefined}
            className="h-full min-w-0 flex-1 rounded-r-full bg-transparent pr-5 pl-2 text-base font-medium tracking-wide text-ink outline-none placeholder:font-normal placeholder:text-ink-4"
          />
        </div>
        <Button type="submit" size="lg" busy={start.isPending}>
          {t("auth.phone.sendCode")}
        </Button>
      </div>
      {message && <FieldError id={errorId}>{message}</FieldError>}
    </form>
  );
}

/**
 * The six-digit code: one real input (so paste, SMS autofill and screen readers just work), drawn
 * as six boxes with a blinking caret in the next one.
 */
export function CodeInput({
  value,
  onChange,
  label,
  invalid,
  describedBy,
  disabled,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  invalid?: boolean;
  describedBy?: string;
  disabled?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!disabled) input.current?.focus();
  }, [disabled, invalid]);

  return (
    <div className="relative max-w-[26rem]">
      <input
        ref={input}
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]*"
        maxLength={6}
        value={value}
        disabled={disabled}
        aria-label={label}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        onChange={(event) => onChange(event.target.value.replace(/\D/g, "").slice(0, 6))}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        className="absolute inset-0 z-10 h-full w-full cursor-text opacity-0"
      />
      <div aria-hidden="true" className="grid grid-cols-6 gap-2 sm:gap-2.5">
        {Array.from({ length: 6 }, (_, index) => {
          const digit = value[index];
          const next = focused && !disabled && index === Math.min(value.length, 5) && value.length < 6;
          return (
            <span
              key={index}
              className={cn(
                "flex aspect-[4/5] items-center justify-center rounded-tile font-display text-[1.625rem] font-medium transition-[box-shadow,background-color] duration-200 sm:text-[1.875rem]",
                invalid ? "bg-danger-soft" : "bg-surface",
                next && "shadow-[0_0_0_3px_var(--d09-lime)]",
                disabled && "opacity-60",
              )}
            >
              {digit ? (
                <span key={digit + index} className="animate-pop">
                  {digit}
                </span>
              ) : next ? (
                <span className="h-7 w-0.5 animate-caret rounded-full bg-ink" />
              ) : null}
            </span>
          );
        })}
      </div>
    </div>
  );
}

/** A QR code drawn as one SVG path, with the wordmark in the middle (high error correction keeps it readable). */
export function QrCode({ value, label, className }: { value: string; label: string; className?: string }) {
  const { path, size } = useMemo(() => {
    const qr = encode(value, { ecc: "H", border: 0 });
    let d = "";
    qr.data.forEach((row, y) =>
      row.forEach((dark, x) => {
        if (dark) d += `M${x} ${y}h1v1h-1z`;
      }),
    );
    return { path: d, size: qr.size };
  }, [value]);

  return (
    <div className={cn("relative aspect-square", className)}>
      <svg role="img" aria-label={label} viewBox={`0 0 ${size} ${size}`} className="size-full" shapeRendering="crispEdges">
        <path d={path} fill="var(--d09-ink)" />
      </svg>
      <span
        aria-hidden="true"
        className="absolute top-1/2 left-1/2 flex size-[22%] -translate-1/2 items-center justify-center rounded-lg bg-surface"
      >
        <Wordmark className="text-[0.9375rem]" />
      </span>
    </div>
  );
}

/**
 * The sign-in methods the server has switched on (GET /auth/config), in D09 order: Telegram first
 * (where the morning shortlist arrives), then Google, email, then phone. Signing up with email needs email
 * sending (a code confirms the address); logging in with email and password always works.
 */
export function MethodButtons({
  mode,
  phone,
  audience = "candidate",
}: {
  mode: "signup" | "login";
  phone: ReactNode;
  /** Employers mostly work at a computer with a work Google account: Google and email come first for them. */
  audience?: "candidate" | "employer";
}) {
  const { t } = useI18n();
  const auth = useQuery(authConfigQueryOptions).data;
  if (!auth) return null;
  const email = mode === "login" || auth.emailEnabled;
  const none = !auth.telegramEnabled && !auth.googleEnabled && !auth.phoneEnabled && !email;
  if (none) return <p className="rounded-panel bg-apricot-soft px-5 py-4 text-apricot-ink">{t("auth.telegram.unavailable")}</p>;

  const employer = audience === "employer";
  const telegram = auth.telegramEnabled && (
    <Link
      key="telegram"
      to="/login/telegram"
      className={cn(buttonClass({ variant: employer ? "secondary" : "primary", size: "lg" }), "w-full")}
    >
      <Icon name="telegram" size={18} strokeWidth={1.7} className={employer ? undefined : "text-lime"} />
      {t(mode === "signup" ? "auth.signup.telegram" : "auth.login.telegram")}
    </Link>
  );
  const google = auth.googleEnabled && (
    <a
      key="google"
      href={googleStartUrl}
      className={cn(buttonClass({ variant: employer ? "primary" : "secondary", size: "lg" }), "w-full")}
    >
      <GoogleMark />
      {t(mode === "signup" ? "auth.signup.google" : "auth.login.google")}
    </a>
  );
  const mail = email && (
    <Link
      key="email"
      to={mode === "signup" ? "/signup/email" : "/login/email"}
      className={cn(buttonClass({ variant: "secondary", size: "lg" }), "w-full")}
    >
      <Icon name="mail" size={18} />
      {t(mode === "signup" ? "emailAuth.signupButton" : "emailAuth.loginButton")}
    </Link>
  );
  return (
    <div className="flex flex-col gap-3">
      {employer ? [google, mail, telegram] : [telegram, google, mail]}
      {auth.phoneEnabled && phone}
    </div>
  );
}
