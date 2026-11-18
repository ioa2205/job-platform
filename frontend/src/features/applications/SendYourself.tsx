import { GmailNote } from "@/features/telegram/GmailNote";
import { DownloadLink } from "@/features/telegram/DownloadLink";
import { useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import type { Application } from "@/api/types";
import { Button } from "@/components/Button";
import { buttonClass } from "@/components/buttonStyles";
import { useConnectGmail } from "@/features/onboarding/queries";
import { openGmailConsent } from "@/features/onboarding/connect";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { errorMessage } from "@/lib/errorMessage";
import { cvHref } from "./links";
import { config } from "@/lib/config";

export function SendYourself({
  application,
  busy,
  onSent,
  hideActionOnPhone = false,
}: {
  application: Application;
  busy: boolean;
  onSent: () => void;
  hideActionOnPhone?: boolean;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const connect = useConnectGmail();
  const [copyFailed, setCopyFailed] = useState(false);
  const bodyRef = useRef<HTMLParagraphElement>(null);
  const message = application.materials?.message;
  const link = application.instructions.link;
  const actionHref =
    application.channel === "email"
      ? `mailto:${encodeURIComponent(application.instructions.target)}?subject=${encodeURIComponent(message?.subject ?? "")}`
      : application.channel === "phone"
        ? `tel:${application.instructions.target.replace(/[^+\d]/g, "")}`
        : link && /^https?:\/\//i.test(link)
          ? link
          : null;
  const actionLabel =
    application.channel === "telegram"
      ? t("applications.openChat")
      : application.channel === "phone"
        ? t("applications.call")
        : application.channel === "email"
          ? t("applications.writeEmail")
          : t("applications.openLink");
  const copy = async () => {
    if (!message) return;
    try {
      await navigator.clipboard.writeText([message.subject, message.body].filter(Boolean).join("\n\n"));
      setCopyFailed(false);
      announce(t("applications.copied"));
    } catch {
      setCopyFailed(true);
      const paragraph = bodyRef.current;
      if (paragraph) {
        const range = document.createRange();
        range.selectNodeContents(paragraph);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
      }
    }
  };
  return (
    <div className="space-y-4">
      <h3 className="text-lg font-semibold">{t("applications.sendYourself")}</h3>
      <p className="text-[0.9375rem] text-ink-2">
        {(application.automatic?.reason ? i18n.tCode("applications.lock", application.automatic.reason) : null) ??
          t("applications.lock.fallback")}
      </p>
      {application.automatic?.reason === "level" && (
        <Link to="/settings/assistant" className="inline-flex min-h-11 items-center font-semibold text-ink underline">
          {t("applications.lock.changeLevel")}
        </Link>
      )}
      {application.automatic?.reason === "connect_mailbox" && <GmailNote />}
      {application.automatic?.reason === "connect_mailbox" && (
        <Button
          variant="secondary"
          busy={connect.isPending}
          onClick={() =>
            connect.mutate(undefined, {
              onSuccess: ({ url }) => {
                openGmailConsent(url, location.pathname + location.search);
              },
            })
          }
        >
          {t("applications.connectGmail")}
        </Button>
      )}
      <p className="text-[0.9375rem] leading-relaxed">
        {t(`applications.how.${application.channel}`, {
          target: application.instructions.target,
          subject: message?.subject ?? "",
          app: config.appName,
        })}
      </p>
      <p ref={bodyRef} className={copyFailed ? "rounded-panel bg-apricot-soft p-3 text-sm" : "sr-only"}>
        {message?.subject && `${message.subject}\n\n`}
        {message?.body}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => void copy()}>
          {t("applications.copyMessage")}
        </Button>
        <DownloadLink
          href={cvHref(application.id)}
          target="_blank"
          rel="noopener noreferrer"
          className={buttonClass({ variant: "secondary" })}
        >
          {t("applications.downloadCv")}
        </DownloadLink>
        {actionHref && (
          <a
            href={actionHref}
            target={application.channel === "phone" || application.channel === "email" ? undefined : "_blank"}
            rel="noopener noreferrer"
            className={buttonClass({ variant: "secondary" })}
          >
            {actionLabel}
          </a>
        )}
      </div>
      <div className={hideActionOnPhone ? "hidden lg:block" : undefined}>
        <Button size="xl" className="w-full" busy={busy} onClick={onSent}>
          {t("applications.sentIt")}
        </Button>
      </div>
      {connect.error && (
        <p role="alert" className="text-sm text-danger">
          {errorMessage(i18n, connect.error)}
        </p>
      )}
    </div>
  );
}
