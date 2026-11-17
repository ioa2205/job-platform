import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { isApiError } from "@/api/errors";
import { Button } from "@/components/Button";
import { buttonClass } from "@/components/buttonStyles";
import { Icon } from "@/components/Icon";
import { Skeleton } from "@/components/States";
import { AuthHeading, BackLink, QrCode, SupportLink } from "@/features/auth/parts";
import { pollTelegram, useTelegramStart } from "@/features/auth/queries";
import { useFinishSignIn } from "@/features/auth/session";
import { rich, useI18n } from "@/i18n";
import { cn } from "@/lib/cn";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

export const Route = createFileRoute("/_auth/login_/telegram")({
  staticData: { authPanel: "signup", authFoot: "help" },
  component: ConfirmInTelegram,
});

const POLL_MS = 2000;

/**
 * "Confirm in Telegram" (D09 A02): the API gives a one-time bot link; a phone scans it as a QR code,
 * or this device opens it. The page asks every 2 seconds until the person taps Start and confirms in
 * the bot, the request is declined, or it expires (5 minutes).
 */
function ConfirmInTelegram() {
  const { t } = useI18n();
  const start = useTelegramStart();
  const { mutate: begin } = start;
  const finish = useFinishSignIn();
  const [outcome, setOutcome] = useState<"waiting" | "expired" | "declined" | "suspended">("waiting");
  const request = start.data;
  const began = useRef(false);
  useDocumentTitle(t("auth.telegram.title"));

  // One request per visit (StrictMode runs effects twice in development).
  useEffect(() => {
    if (began.current) return;
    began.current = true;
    begin();
  }, [begin]);

  useEffect(() => {
    if (!request || outcome !== "waiting") return;
    const expiresAt = Date.parse(request.expiresAt);
    let stopped = false;
    let inFlight = false;
    let timer = 0;

    const check = async () => {
      if (stopped || inFlight) return;
      if (Date.now() > expiresAt) return setOutcome("expired");
      inFlight = true;
      try {
        const result = await pollTelegram({ requestId: request.requestId, pollToken: request.pollToken });
        if (stopped) return;
        if ("user" in result) return finish(result.user);
      } catch (error) {
        if (stopped) return;
        if (isApiError(error) && error.code === "denied") return setOutcome("declined");
        if (isApiError(error) && error.code === "account_suspended") return setOutcome("suspended");
        if (isApiError(error) && (error.code === "expired" || error.code === "invalid")) return setOutcome("expired");
        // A dropped connection or a server hiccup: keep waiting.
      } finally {
        inFlight = false;
      }
      timer = window.setTimeout(() => void check(), POLL_MS);
    };

    timer = window.setTimeout(() => void check(), POLL_MS);
    // Coming back from the Telegram app: check at once instead of waiting for the next tick.
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      window.clearTimeout(timer);
      void check();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [request, outcome, finish]);

  const restart = () => {
    setOutcome("waiting");
    begin();
  };

  const over = outcome !== "waiting";
  const steps = [t("auth.telegram.step1"), t("auth.telegram.step2"), t("auth.telegram.step3")];

  return (
    <>
      <BackLink fallback="/signup" />
      <AuthHeading
        title={t("auth.telegram.title")}
        lead={
          <>
            <span className="hidden sm:inline">{t("auth.telegram.lead")}</span>
            <span className="sm:hidden">{t("auth.telegram.leadPhone")}</span>
          </>
        }
      />

      {start.isError ? (
        <div role="alert" className="mt-10 flex flex-col items-start gap-4 rounded-panel bg-apricot-soft p-5 text-apricot-ink">
          <p>{t("auth.telegram.unavailable")}</p>
          <Button variant="secondary" onClick={restart} busy={start.isPending}>
            <Icon name="refresh" />
            {t("states.retry")}
          </Button>
        </div>
      ) : (
        <>
          <div className="mt-10 hidden items-center gap-8 sm:flex">
            <div className="relative w-52 shrink-0 rounded-card bg-surface p-4 shadow-soft">
              {request && !start.isPending ? (
                <QrCode
                  value={request.url}
                  label={t("auth.telegram.qr")}
                  className={cn("transition-[opacity,filter] duration-500", over && "opacity-15 blur-[2px]")}
                />
              ) : (
                <Skeleton className="aspect-square rounded-tile" />
              )}
            </div>
            <ol className="flex flex-col gap-3 text-[0.9375rem] text-ink-2">
              {steps.map((step, index) => (
                <li key={index} className="flex items-baseline gap-3">
                  <span
                    aria-hidden="true"
                    className="flex size-6 shrink-0 items-center justify-center rounded-full bg-surface text-xs font-semibold text-ink"
                  >
                    {index + 1}
                  </span>
                  <span>{rich(step, { b: (chunk) => <b className="font-semibold text-ink">{chunk}</b> })}</span>
                </li>
              ))}
            </ol>
          </div>

          {outcome === "suspended" ? (
            <div role="alert" className="mt-8 flex animate-fade-in flex-col items-start gap-3 rounded-panel bg-danger-soft p-5">
              <p className="text-ink">{t("errors.account_suspended")}</p>
              <SupportLink />
            </div>
          ) : over ? (
            <div role="alert" className="mt-8 flex animate-fade-in flex-col items-start gap-4">
              <p className="text-ink-2">{t(outcome === "declined" ? "auth.telegram.declined" : "auth.telegram.expired")}</p>
              <Button onClick={restart} busy={start.isPending}>
                <Icon name="refresh" />
                {t("auth.telegram.newCode")}
              </Button>
            </div>
          ) : (
            <>
              <a
                href={request?.url}
                target="_blank"
                rel="noopener noreferrer"
                aria-disabled={!request}
                className={cn(buttonClass({ size: "lg" }), "mt-10 w-full sm:hidden", !request && "pointer-events-none opacity-50")}
              >
                <Icon name="telegram" size={18} strokeWidth={1.7} className="text-lime" />
                {t("auth.telegram.open")}
              </a>
              <a
                href={request?.url}
                target="_blank"
                rel="noopener noreferrer"
                aria-disabled={!request}
                className={cn(
                  "group mt-8 hidden min-h-11 items-center gap-2 font-semibold text-ink hover:text-link-hover sm:inline-flex",
                  !request && "pointer-events-none opacity-50",
                )}
              >
                {t("auth.telegram.openHere")}
                <Icon name="arrowRight" className="transition-transform duration-300 ease-settle group-hover:translate-x-1" />
              </a>
              <p role="status" className="mt-6 flex items-center gap-2.5 text-sm text-ink-3">
                <span aria-hidden="true" className="size-2 shrink-0 animate-breathe rounded-full bg-lime-deep" />
                {t("auth.telegram.waiting")}
              </p>
            </>
          )}
        </>
      )}
    </>
  );
}
