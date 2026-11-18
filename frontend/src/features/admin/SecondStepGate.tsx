import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { api, unwrap } from "@/api/client";
import { isApiError } from "@/api/errors";
import { Button } from "@/components/Button";
import { Wordmark } from "@/components/Wordmark";
import { CodeInput, FieldError, QrCode, fieldClass } from "@/features/auth/parts";
import { useSignOut } from "@/features/session/queries";
import { useI18n } from "@/i18n";
import { errorMessage } from "@/lib/errorMessage";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

const secondStepKey = ["auth", "second-step"] as const;
const APPS = "Google Authenticator, Microsoft Authenticator, 1Password";
const RESET_COMMAND = "pnpm admin:second-step-reset you@example.com";

/**
 * The admin console opens only after the second step (LAUNCH_PLAN.md L3): an authenticator app set up once, then a
 * code once per session. The API enforces it on every admin endpoint; this screen is the way through.
 */
export function SecondStepGate({ children }: { children: ReactNode }) {
  const status = useQuery({ queryKey: secondStepKey, queryFn: () => unwrap(api.GET("/api/v1/auth/second-step")), staleTime: 0 });
  if (!status.data) {
    // Only a failed first load is an error page; a failed background refresh keeps the last answer.
    if (status.error) throw status.error;
    return null;
  }
  const { required, enabled, verified } = status.data;
  if (!required || (enabled && verified)) return <>{children}</>;
  return (
    <main className="min-h-dvh bg-canvas px-4 py-10 sm:px-8">
      <div className="mx-auto max-w-[34rem]">
        <Wordmark className="text-2xl" />
        <div className="mt-12">{enabled ? <Verify /> : <Setup recentSignIn={status.data.recentSignIn} />}</div>
      </div>
    </main>
  );
}

function useDescribeError() {
  const i18n = useI18n();
  return (error: unknown) => (isApiError(error) ? i18n.tCode("admin", `ss_error_${error.code}`) : null) ?? errorMessage(i18n, error);
}

function Heading({ title, lead }: { title: string; lead?: string }) {
  return (
    <>
      <h1 className="font-display text-display-sm font-medium break-words hyphens-auto sm:text-display-md">{title}</h1>
      {lead && <p className="mt-4 text-lg leading-relaxed text-ink-2">{lead}</p>}
    </>
  );
}

/** Setup needs a sign-in from the last 15 minutes; sign out and come back to the console. */
function SignInAgain({ lead }: { lead: string }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const signOut = useSignOut();
  return (
    <>
      <Heading title={t("admin.ssSetupTitle")} lead={lead} />
      <Button
        size="lg"
        className="mt-8 w-full"
        busy={signOut.isPending}
        onClick={() => signOut.mutate(undefined, { onSettled: () => void navigate({ to: "/login", search: { next: "/admin" } }) })}
      >
        {t("admin.ssSignInAgain")}
      </Button>
    </>
  );
}

function Setup({ recentSignIn }: { recentSignIn: boolean }) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const describe = useDescribeError();
  const begin = useMutation({ mutationFn: () => unwrap(api.POST("/api/v1/auth/second-step/setup")) });
  const enable = useMutation({ mutationFn: (code: string) => unwrap(api.POST("/api/v1/auth/second-step/enable", { body: { code } })) });
  const [code, setCode] = useState("");
  const [copied, setCopied] = useState(false);
  const errorId = useId();
  useDocumentTitle(t("admin.ssSetupTitle"));

  const tooOld = [begin.error, enable.error].some((error) => isApiError(error) && error.code === "sign_in_again");
  if (!enable.data && (!recentSignIn || tooOld)) {
    return <SignInAgain lead={tooOld ? t("admin.ss_error_sign_in_again") : t("admin.ssSignInAgainLead")} />;
  }

  if (enable.data) {
    const codes = enable.data.backupCodes;
    return (
      <>
        <Heading title={t("admin.ssBackupTitle")} lead={t("admin.ssBackupLead")} />
        <ul className="font-mono mt-8 grid grid-cols-2 gap-x-6 gap-y-2 rounded-panel bg-surface p-5 text-lg tracking-wider" dir="ltr">
          {codes.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
        <div className="mt-6 flex flex-wrap gap-3">
          <Button
            variant="secondary"
            onClick={() =>
              void navigator.clipboard.writeText(codes.join("\n")).then(
                () => setCopied(true),
                () => setCopied(false),
              )
            }
          >
            {copied ? t("admin.ssCopied") : t("admin.ssCopy")}
          </Button>
          <Button onClick={() => void queryClient.invalidateQueries({ queryKey: secondStepKey })}>{t("admin.ssSaved")}</Button>
        </div>
      </>
    );
  }

  if (!begin.data) {
    return (
      <>
        <Heading title={t("admin.ssSetupTitle")} lead={t("admin.ssSetupLead", { apps: APPS })} />
        {begin.error && (
          <div className="mt-6">
            <FieldError id={errorId}>{describe(begin.error)}</FieldError>
          </div>
        )}
        <Button size="lg" className="mt-8 w-full" busy={begin.isPending} onClick={() => begin.mutate()}>
          {t("admin.ssStart")}
        </Button>
      </>
    );
  }

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (code.length === 6) enable.mutate(code, { onError: () => setCode("") });
  };

  return (
    <>
      <Heading title={t("admin.ssScanTitle")} />
      <div className="mt-8 flex flex-col items-start gap-6 sm:flex-row">
        <div className="shrink-0 rounded-panel bg-white p-4">
          <QrCode value={begin.data.uri} label={t("admin.ssQr")} className="w-44" />
        </div>
        <div className="min-w-0">
          <p className="leading-relaxed text-ink-2">{t("admin.ssScanLead")}</p>
          <p className="font-mono mt-3 text-base tracking-wide text-ink select-all" dir="ltr">
            {begin.data.secret.replace(/(.{4})/g, "$1 ").trim()}
          </p>
        </div>
      </div>
      <form onSubmit={submit} className="mt-8 flex flex-col gap-4">
        <CodeInput
          value={code}
          onChange={(next) => {
            setCode(next);
            enable.reset();
          }}
          label={t("admin.ssCodeLabel")}
          invalid={Boolean(enable.error)}
          describedBy={enable.error ? errorId : undefined}
          disabled={enable.isPending}
        />
        {enable.error && <FieldError id={errorId}>{describe(enable.error)}</FieldError>}
        <Button type="submit" size="lg" className="w-full" busy={enable.isPending}>
          {t("admin.ssConfirm")}
        </Button>
      </form>
    </>
  );
}

function Verify() {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const describe = useDescribeError();
  const verify = useMutation({ mutationFn: (code: string) => unwrap(api.POST("/api/v1/auth/second-step/verify", { body: { code } })) });
  const [backup, setBackup] = useState(false);
  const [code, setCode] = useState("");
  const [left, setLeft] = useState<number | null>(null);
  const backupInput = useRef<HTMLInputElement>(null);
  const errorId = useId();
  const backupId = useId();
  useDocumentTitle(t("admin.ssVerifyTitle"));

  useEffect(() => {
    if (backup) backupInput.current?.focus();
  }, [backup]);

  const send = (value: string) =>
    verify.mutate(value, {
      onSuccess: ({ backupCodesLeft }) => {
        if (backupCodesLeft !== null) setLeft(backupCodesLeft);
        else void queryClient.invalidateQueries({ queryKey: secondStepKey });
      },
      onError: () => setCode(""),
    });

  if (left !== null) {
    return (
      <>
        <p role="status" className="rounded-panel bg-apricot-soft px-5 py-4 leading-relaxed text-apricot-ink">
          {t("admin.ssBackupLeft", { count: left })}
        </p>
        <Button size="lg" className="mt-6 w-full" onClick={() => void queryClient.invalidateQueries({ queryKey: secondStepKey })}>
          {t("admin.ssContinue")}
        </Button>
      </>
    );
  }

  return (
    <>
      <Heading title={t("admin.ssVerifyTitle")} lead={t("admin.ssVerifyLead")} />
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (backup ? code.trim() : code.length === 6) send(code.trim());
        }}
        className="mt-8 flex flex-col gap-4"
      >
        {backup ? (
          <div className="flex flex-col gap-2">
            <label htmlFor={backupId} className="text-[0.9375rem] font-medium text-ink-2">
              {t("admin.ssBackupLabel")}
            </label>
            <input
              ref={backupInput}
              id={backupId}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              maxLength={20}
              value={code}
              onChange={(event) => {
                setCode(event.target.value);
                verify.reset();
              }}
              aria-invalid={verify.error ? true : undefined}
              aria-describedby={verify.error ? errorId : undefined}
              className={`${fieldClass} font-mono tracking-wider`}
            />
          </div>
        ) : (
          <CodeInput
            value={code}
            onChange={(next) => {
              setCode(next);
              verify.reset();
              if (next.length === 6) send(next);
            }}
            label={t("admin.ssCodeLabel")}
            invalid={Boolean(verify.error)}
            describedBy={verify.error ? errorId : undefined}
            disabled={verify.isPending}
          />
        )}
        {verify.error && (
          <FieldError id={errorId}>
            {backup && isApiError(verify.error) && verify.error.code === "invalid_code" ? t("admin.ssBackupWrong") : describe(verify.error)}
          </FieldError>
        )}
        <Button type="submit" size="lg" className="w-full" busy={verify.isPending}>
          {t("admin.ssContinue")}
        </Button>
      </form>
      <button
        type="button"
        onClick={() => {
          setBackup(!backup);
          setCode("");
          verify.reset();
        }}
        className="mt-6 inline-flex min-h-11 cursor-pointer items-center font-semibold text-ink hover:text-link-hover"
      >
        {backup ? t("admin.ssUseApp") : t("admin.ssUseBackup")}
      </button>
      <div className="mt-6 text-sm leading-relaxed text-ink-3">
        <p>{t("admin.ssLost")}</p>
        <code className="font-mono mt-2 block text-xs break-all text-ink-2 sm:text-sm" dir="ltr">
          {RESET_COMMAND}
        </code>
      </div>
    </>
  );
}
