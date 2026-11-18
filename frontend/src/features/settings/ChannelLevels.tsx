import { AlertDialog } from "radix-ui";
import { useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";
import type { AssistantChannel, AssistantLevel, AssistantView, Connections } from "@/api/types";
import { Button } from "@/components/Button";
import { Icon, type IconName } from "@/components/Icon";
import { useSaveAssistant } from "@/features/assistant/queries";
import { openGmailConsent } from "@/features/onboarding/connect";
import { GmailNote } from "@/features/telegram/GmailNote";
import { connectionsQueryOptions, useConnectGmail } from "@/features/onboarding/queries";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/errorMessage";
import { levelOptions } from "./levels";
import { config } from "@/lib/config";

const levelIds = [0, 1, 2, 3] as const;
const iconByChannel: Record<AssistantChannel["channel"], IconName> = {
  platform: "briefcase",
  email: "mail",
  hh: "briefcase",
  telegram: "telegram",
  form: "form",
  url: "external",
  phone: "phone",
};

export function ChannelLevels({ view }: { view: AssistantView }) {
  const { t } = useI18n();
  const connections = useQuery(connectionsQueryOptions);
  return (
    <section aria-label={t("settings.assistant.channel")}>
      <div className="mb-4 hidden grid-cols-[minmax(15rem,1.25fr)_minmax(0,4fr)] gap-5 px-6 lg:grid">
        <span className="self-end text-[0.9375rem] font-semibold text-ink-3">{t("settings.assistant.channel")}</span>
        <div className="grid grid-cols-4 gap-2 text-center">
          {levelIds.map((level) => (
            <div key={level}>
              <p className="font-semibold">{t(`settings.level.${level}`)}</p>
              <p className="mt-1 text-sm text-ink-3">{t(`settings.level.description.${level}`)}</p>
            </div>
          ))}
        </div>
      </div>
      <div className="space-y-3">
        {view.channels.map((channel) => (
          <ChannelRow key={channel.channel} channel={channel} view={view} connections={connections.data} />
        ))}
      </div>
    </section>
  );
}

function ChannelRow({ channel, view, connections }: { channel: AssistantChannel; view: AssistantView; connections?: Connections }) {
  const i18n = useI18n();
  const { t } = i18n;
  const save = useSaveAssistant();
  const connect = useConnectGmail();
  const [confirm, setConfirm] = useState(false);
  const id = useId();
  const options = levelOptions(channel, view);
  const name = t(`settings.channelName.${channel.channel}`, { app: config.appName });
  const gmail = connections?.items.find((item) => item.provider === "google" && item.status === "active");
  const channelReason = (code: string | null) =>
    code
      ? (i18n.tCode("settings.lock", code, { required: view.autopilot.required }) ?? t("settings.lock.unavailable"))
      : t("settings.lock.unavailable");
  const reasonFor = (reason: string | null) =>
    reason === "autopilot" ? t("settings.lock.autopilot", { required: view.autopilot.required }) : channelReason(reason);
  const choose = (level: AssistantLevel) => {
    if (level === 3) {
      setConfirm(true);
      return;
    }
    save.mutate(
      { levels: { [channel.channel]: level } },
      { onSuccess: () => announce(t("settings.assistant.savedLevel", { channel: name, level: t(`settings.level.${level}`) })) },
    );
  };
  const startGmail = () =>
    connect.mutate(undefined, {
      onSuccess: ({ url }) => {
        openGmailConsent(url, "/settings/assistant");
      },
    });
  const rules = view.autopilot.rules;
  const salary = rules.salaryMin === null ? t("settings.assistant.salarySearch") : i18n.formatNumber(rules.salaryMin);
  return (
    <div className="rounded-card bg-surface px-5 py-5 sm:px-6">
      {channel.channel === "email" && !gmail && <GmailNote />}
      <div className="grid gap-4 lg:grid-cols-[minmax(15rem,1.25fr)_minmax(0,4fr)] lg:items-center lg:gap-5">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-tile bg-canvas">
            <Icon name={iconByChannel[channel.channel]} size={20} />
          </span>
          <div className="min-w-0">
            <p className="font-semibold">{name}</p>
            {channel.channel === "email" ? (
              gmail ? (
                <p className="mt-0.5 text-sm text-ink-3">
                  <span className="mr-1.5 inline-block size-1.5 rounded-full bg-lime-deep" />
                  {t("settings.assistant.gmailConnected")}
                </p>
              ) : (
                <button
                  type="button"
                  disabled={connect.isPending}
                  onClick={startGmail}
                  className="mt-0.5 cursor-pointer text-left text-sm text-apricot-deep underline-offset-2 hover:underline"
                >
                  {t("settings.assistant.gmailConnect")}
                </button>
              )
            ) : (
              <p className="mt-0.5 text-sm text-ink-3">{t(`settings.channelLine.${channel.channel}`, { app: config.appName })}</p>
            )}
          </div>
        </div>
        <fieldset disabled={save.isPending} aria-busy={save.isPending} className="min-w-0">
          <legend className="sr-only">{name}</legend>
          <div className="grid gap-2 lg:grid-cols-4 lg:gap-0 lg:rounded-full lg:bg-lime-soft lg:p-1">
            {options.map((option) => {
              const locked = option.level > channel.max || (option.level === 3 && !view.autopilot.unlocked);
              const reasonId = `${id}-${option.level}-reason`;
              return (
                <label
                  key={option.level}
                  className={cn(
                    "flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-full px-4 py-2 text-sm transition-colors has-[:focus-visible]:shadow-[0_0_0_3px_var(--d09-lime)] lg:justify-center lg:px-2",
                    option.level === channel.chosen
                      ? "bg-ink font-semibold text-white"
                      : locked
                        ? "cursor-not-allowed bg-canvas text-ink-3 lg:bg-transparent"
                        : "bg-lime-soft hover:bg-lime lg:bg-transparent",
                  )}
                >
                  <input
                    type="radio"
                    name={`${id}-levels`}
                    value={option.level}
                    checked={channel.chosen === option.level}
                    disabled={locked || save.isPending}
                    onChange={() => choose(option.level)}
                    aria-label={t(`settings.level.${option.level}`)}
                    aria-describedby={locked ? reasonId : undefined}
                    className="sr-only"
                  />
                  <span className="min-w-0 flex-1 lg:hidden">
                    <span className="block font-semibold">{t(`settings.level.${option.level}`)}</span>
                    <span className="block text-xs opacity-80">{t(`settings.level.description.${option.level}`)}</span>
                    {locked && (
                      <span id={reasonId} className="mt-1 block text-xs opacity-80">
                        {reasonFor(option.reason)}
                      </span>
                    )}
                  </span>
                  <span className="hidden lg:inline">
                    {option.level === channel.chosen ? (
                      <span className="inline-flex items-center gap-1">
                        {t(`settings.level.${option.level}`)}
                        {locked && <Icon name="lock" size={12} />}
                      </span>
                    ) : locked ? (
                      <span className="inline-flex items-center gap-1">
                        <Icon name="lock" size={12} />
                        {option.level === 3 && channel.channel !== "email" ? "" : reasonFor(option.reason)}
                      </span>
                    ) : (
                      <span
                        aria-hidden="true"
                        className={cn("inline-block size-2 rounded-full", option.level < channel.chosen ? "bg-lime-deep" : "bg-ink/20")}
                      />
                    )}
                  </span>
                  <span
                    aria-hidden="true"
                    className={cn("size-5 shrink-0 rounded-full lg:hidden", option.level === channel.chosen ? "bg-lime" : "bg-surface")}
                  >
                    {option.level === channel.chosen && <Icon name="check" size={20} className="text-ink" />}
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
      </div>
      {channel.effective < channel.chosen && (
        <p className="mt-3 text-sm text-apricot-ink lg:pl-[calc(25%+1rem)]">
          {t("settings.assistant.running", { level: t(`settings.level.${channel.effective}`), reason: channelReason(channel.lock) })}
        </p>
      )}
      {(save.error || connect.error) && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {errorMessage(i18n, save.error ?? connect.error)}
        </p>
      )}
      <AlertDialog.Root open={confirm} onOpenChange={setConfirm}>
        <AlertDialog.Portal>
          <AlertDialog.Overlay className="fixed inset-0 z-40 bg-ink/60" />
          <AlertDialog.Content className="fixed top-1/2 left-1/2 z-50 w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 rounded-card bg-surface p-7 shadow-menu">
            <AlertDialog.Title className="text-xl font-semibold">
              {t("settings.assistant.autopilotTitle", { channel: name })}
            </AlertDialog.Title>
            <AlertDialog.Description className="mt-3 leading-relaxed text-ink-2">
              {t("settings.assistant.autopilotBody", {
                score: rules.minScore,
                salary,
                unknown: rules.allowUnknownSalary ? t("settings.assistant.unknownAllowed") : t("settings.assistant.unknownBlocked"),
                limit: view.limits.dailyLimit,
                minutes: view.limits.undoMinutes,
              })}
            </AlertDialog.Description>
            <div className="mt-7 flex flex-wrap justify-end gap-2">
              <AlertDialog.Cancel asChild>
                <Button variant="secondary">{t("settings.assistant.cancel")}</Button>
              </AlertDialog.Cancel>
              <Button
                busy={save.isPending}
                onClick={() =>
                  save.mutate(
                    { levels: { [channel.channel]: 3 } },
                    {
                      onSuccess: () => {
                        setConfirm(false);
                        announce(t("settings.assistant.savedLevel", { channel: name, level: t("settings.level.3") }));
                      },
                      onError: () => setConfirm(false),
                    },
                  )
                }
              >
                {t("settings.assistant.autopilotAction")}
              </Button>
            </div>
          </AlertDialog.Content>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </div>
  );
}
