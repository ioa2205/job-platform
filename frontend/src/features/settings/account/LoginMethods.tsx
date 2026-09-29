import { isMiniApp } from "@/features/telegram/webApp";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import type { AuthConfig, User } from "@/api/types";
import { Button } from "@/components/Button";
import { CodeInput } from "@/features/auth/parts";
import { displayNumber, formatNational, fullNumber, nationalDigits } from "@/features/auth/phone";
import { googleStartUrl } from "@/features/auth/queries";
import { ConfirmAction } from "@/features/interviews/ConfirmAction";
import { meQueryOptions, sessionKeys } from "@/features/session/queries";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { errorMessage } from "@/lib/errorMessage";
import { useNow } from "@/lib/useNow";
import { accountApi } from "./queries";
import { Row, Section, dangerAction, inlineField, quietAction } from "./shared";

export function LoginMethods({ user, config }: { user: User; config: AuthConfig }) {
  const i18n = useI18n();
  const { t } = i18n;
  const client = useQueryClient();
  const [waiting, setWaiting] = useState(false);
  const [expiresAt, setExpiresAt] = useState(0);
  const link = useMutation({ mutationFn: accountApi.telegramLink });
  const startTelegram = () => {
    // Reserve the tab during the click; opening it after the API responds can be blocked as a popup.
    const tab = window.open("about:blank", "_blank");
    if (tab) tab.opener = null;
    link.mutate(undefined, {
      onSuccess: (result) => {
        setWaiting(true);
        setExpiresAt(Date.now() + Math.min(120, result.expiresInMinutes * 60) * 1000);
        if (tab && !tab.closed) tab.location.assign(result.url);
        else window.location.assign(result.url);
      },
      onError: () => tab?.close(),
    });
  };
  const poll = useQuery({ ...meQueryOptions, enabled: waiting, staleTime: 0, refetchInterval: waiting ? 3000 : false });
  useEffect(() => {
    if (!waiting || !poll.data?.telegram.linked) return;
    const id = window.setTimeout(() => {
      setWaiting(false);
      announce(t("settings.account.telegramDone"));
    }, 0);
    return () => window.clearTimeout(id);
  }, [waiting, poll.data?.telegram.linked, t]);
  useEffect(() => {
    if (!waiting) return;
    const id = window.setInterval(() => {
      if (Date.now() > expiresAt) setWaiting(false);
    }, 1000);
    return () => window.clearInterval(id);
  }, [waiting, expiresAt]);
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [phoneDigits, setPhoneDigits] = useState("");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [resendAt, setResendAt] = useState(0);
  const now = useNow(1000);
  const startPhone = useMutation({ mutationFn: accountApi.phoneStart });
  const verifyPhone = useMutation({
    mutationFn: accountApi.phoneVerify,
    onSuccess: ({ user: next }) => {
      client.setQueryData(sessionKeys.me, next);
      setPhoneOpen(false);
      setCode("");
      announce(t("settings.account.phoneDone"));
    },
  });
  const removePhone = useMutation({
    mutationFn: accountApi.phoneRemove,
    onSuccess: () => void client.invalidateQueries({ queryKey: sessionKeys.me }),
  });
  const removeGoogle = useMutation({
    mutationFn: accountApi.googleRemove,
    onSuccess: () => void client.invalidateQueries({ queryKey: sessionKeys.me }),
  });
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const savePassword = useMutation({
    mutationFn: accountApi.password,
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: sessionKeys.me });
      setPasswordOpen(false);
      setCurrent("");
      setNext("");
      announce(t("settings.account.passwordDone"));
    },
  });
  const start = (event: FormEvent) => {
    event.preventDefault();
    if (phoneDigits.length !== 9) return;
    const value = fullNumber(phoneDigits);
    startPhone.mutate(value, {
      onSuccess: (result) => {
        setPhone(value);
        setResendAt(Date.now() + result.resendAfterSeconds * 1000);
        setCode("");
      },
    });
  };
  return (
    <Section title={t("settings.account.login")}>
      {config.telegramEnabled && !isMiniApp() && (
        <Row
          title={
            user.telegram.linked
              ? t("settings.account.telegramLinked", { username: user.telegram.username ?? "" })
              : t("settings.account.telegram")
          }
          detail={user.telegram.linked ? t("settings.account.telegramConnected") : t("settings.account.telegramHelp")}
          action={
            !user.telegram.linked && (
              <button type="button" className={quietAction} disabled={link.isPending || waiting} onClick={startTelegram}>
                {waiting ? t("settings.account.telegramWaiting") : t("settings.account.connect")}
              </button>
            )
          }
        />
      )}
      {link.error && (
        <p role="alert" className="text-sm text-danger">
          {errorMessage(i18n, link.error)}
        </p>
      )}
      {(config.phoneEnabled || user.phone) && (
        <>
          <Row
            title={user.phone ? t("settings.account.phoneLinked", { phone: displayNumber(user.phone) }) : t("settings.account.phone")}
            detail={user.phone ? t("settings.account.phoneHelp") : undefined}
            action={
              <span className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPhoneOpen((value) => !value);
                    setPhoneDigits(nationalDigits(user.phone ?? ""));
                    setPhone("");
                  }}
                  className={quietAction}
                >
                  {user.phone ? t("settings.account.change") : t("settings.account.phoneAdd")}
                </button>
                {user.phone && (
                  <ConfirmAction
                    trigger={
                      <button type="button" className={dangerAction}>
                        {t("settings.account.remove")}
                      </button>
                    }
                    title={t("settings.account.phoneRemoveTitle")}
                    body={t("settings.account.phoneRemoveBody")}
                    action={t("settings.account.remove")}
                    busy={removePhone.isPending}
                    onConfirm={() => removePhone.mutate()}
                  />
                )}
              </span>
            }
          />
          {phoneOpen && (
            <div className="rounded-panel bg-canvas p-4">
              <form onSubmit={start} className="flex flex-wrap items-end gap-3">
                <label className="flex-1 text-sm font-semibold">
                  {t("settings.account.phoneNumber")}
                  <span className="mt-1 flex h-11 items-center rounded-full bg-surface px-4">
                    +998{" "}
                    <input
                      type="tel"
                      inputMode="tel"
                      value={formatNational(phoneDigits)}
                      onChange={(event) => setPhoneDigits(nationalDigits(event.target.value))}
                      className="min-w-0 flex-1 bg-transparent pl-2 outline-none"
                    />
                  </span>
                </label>
                <Button type="submit" disabled={phoneDigits.length !== 9 || (!!phone && now < resendAt)} busy={startPhone.isPending}>
                  {phone ? t("settings.account.resend") : t("settings.account.sendCode")}
                </Button>
              </form>
              {phone && now < resendAt && (
                <p className="mt-2 text-sm text-ink-3">{t("settings.account.resendIn", { seconds: Math.ceil((resendAt - now) / 1000) })}</p>
              )}
              {phone && (
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    verifyPhone.mutate({ phone, code });
                  }}
                  className="mt-4 space-y-3"
                >
                  <CodeInput value={code} onChange={setCode} label={t("settings.account.code")} disabled={verifyPhone.isPending} />
                  <Button type="submit" disabled={code.length !== 6} busy={verifyPhone.isPending}>
                    {t("settings.account.verify")}
                  </Button>
                </form>
              )}
              {(startPhone.error || verifyPhone.error) && (
                <p role="alert" className="mt-2 text-sm text-danger">
                  {errorMessage(i18n, startPhone.error ?? verifyPhone.error)}
                </p>
              )}
            </div>
          )}
          {removePhone.error && (
            <p role="alert" className="text-sm text-danger">
              {errorMessage(i18n, removePhone.error)}
            </p>
          )}
        </>
      )}
      {(config.googleEnabled || user.google.linked) && (
        <>
          <Row
            title={t("settings.account.google")}
            detail={user.google.linked ? t("settings.account.googleHelp") : undefined}
            action={
              user.google.linked ? (
                <ConfirmAction
                  trigger={
                    <button type="button" className={dangerAction}>
                      {t("settings.account.unlink")}
                    </button>
                  }
                  title={t("settings.account.googleUnlinkTitle")}
                  body={t("settings.account.googleUnlinkBody")}
                  action={t("settings.account.unlink")}
                  busy={removeGoogle.isPending}
                  onConfirm={() => removeGoogle.mutate()}
                />
              ) : (
                <a className={quietAction} href={`${googleStartUrl}?intent=link`}>
                  {t("settings.account.googleLink")}
                </a>
              )
            }
          />
          {removeGoogle.error && (
            <p role="alert" className="text-sm text-danger">
              {errorMessage(i18n, removeGoogle.error)}
            </p>
          )}
        </>
      )}
      {user.email && (
        <>
          <Row
            title={t("settings.account.email", { email: user.email })}
            action={
              <button type="button" onClick={() => setPasswordOpen((value) => !value)} className={quietAction}>
                {user.hasPassword ? t("settings.account.passwordChange") : t("settings.account.passwordSet")}
              </button>
            }
          />
          {passwordOpen && (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                savePassword.mutate({ ...(user.hasPassword ? { current } : {}), next });
              }}
              className="space-y-3 rounded-panel bg-canvas p-4"
            >
              {user.hasPassword && (
                <label className="block text-sm font-semibold">
                  {t("settings.account.currentPassword")}
                  <input
                    type="password"
                    autoComplete="current-password"
                    value={current}
                    onChange={(event) => setCurrent(event.target.value)}
                    className={`${inlineField} mt-1 w-full bg-surface`}
                  />
                </label>
              )}
              <label className="block text-sm font-semibold">
                {t("settings.account.newPassword")}
                <input
                  type="password"
                  autoComplete="new-password"
                  value={next}
                  onChange={(event) => setNext(event.target.value)}
                  className={`${inlineField} mt-1 w-full bg-surface`}
                />
              </label>
              <p className="text-sm text-ink-3">{t("settings.account.passwordHint")}</p>
              <Button type="submit" busy={savePassword.isPending} disabled={!next}>
                {t("settings.account.save")}
              </Button>
              {savePassword.error && (
                <p role="alert" className="text-sm text-danger">
                  {errorMessage(i18n, savePassword.error)}
                </p>
              )}
            </form>
          )}
        </>
      )}
    </Section>
  );
}
