import { GmailNote } from "@/features/telegram/GmailNote";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import type { AssistantLevel, AssistantView } from "@/api/types";
import { Button } from "@/components/Button";
import { Icon } from "@/components/Icon";
import { Skeleton, QueryState } from "@/components/States";
import { useAssistant } from "@/features/assistant/queries";
import { FieldError } from "@/features/auth/parts";
import { openGmailConsent } from "@/features/onboarding/connect";
import { StepFooter, StepHeading, StepPage } from "@/features/onboarding/OnboardingLayout";
import { BackStep, NextButton } from "@/features/onboarding/parts";
import { connectionsQueryOptions, useConnectGmail, useSetStartingLevel } from "@/features/onboarding/queries";
import { rich, useI18n } from "@/i18n";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/errorMessage";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

interface Search {
  connected?: "google";
  error?: string;
}

export const Route = createFileRoute("/onboarding/assistant")({
  staticData: { setupStep: 5 },
  // Set when returning from Google's Gmail consent (see features/onboarding/connect.ts).
  validateSearch: (search: Record<string, unknown>): Search => ({
    connected: search.connected === "google" ? "google" : undefined,
    error: typeof search.error === "string" ? search.error.slice(0, 40) : undefined,
  }),
  component: AssistantStep,
});

/** Step 5 (D09 O05): one starting level for every channel, and optionally Gmail for email applications. */
function AssistantStep() {
  const { t } = useI18n();
  const assistant = useAssistant();
  useDocumentTitle(t("onboarding.level.eyebrow"));

  return (
    <StepPage>
      <StepHeading eyebrow={t("onboarding.level.eyebrow")} title={t("onboarding.level.title")} lead={t("onboarding.level.lead")} />
      <QueryState query={assistant} loading={<Skeleton className="mt-10 h-96 rounded-card" />}>
        {(view) => <Levels view={view} />}
      </QueryState>
    </StepPage>
  );
}

const LEVELS = [
  { level: 0, key: "suggest" },
  { level: 1, key: "prepare" },
  { level: 2, key: "approve" },
] as const;

function Levels({ view }: { view: AssistantView }) {
  const i18n = useI18n();
  const { t } = i18n;
  const navigate = useNavigate();
  const setLevel = useSetStartingLevel();
  // Start from what the account has (Send on approval unless changed), never above it.
  const [level, setLevelChoice] = useState<AssistantLevel>(
    () => Math.min(2, Math.max(0, ...view.channels.map((c) => c.chosen))) as AssistantLevel,
  );

  const finish = () => setLevel.mutate({ level, channels: view.channels }, { onSuccess: () => void navigate({ to: "/onboarding/done" }) });

  return (
    <>
      <fieldset className="mt-10 flex flex-col gap-3">
        <legend className="sr-only">{t("onboarding.level.group")}</legend>
        {LEVELS.map(({ level: value, key }) => {
          const chosen = value === level;
          return (
            <label
              key={key}
              className={cn(
                "flex cursor-pointer items-center gap-5 rounded-panel px-6 py-5 transition-colors duration-300 has-[:focus-visible]:shadow-[0_0_0_3px_var(--d09-lime)] sm:px-8",
                chosen ? "bg-ink text-white" : "bg-surface text-ink hover:bg-lime-soft",
              )}
            >
              <input type="radio" name="level" checked={chosen} onChange={() => setLevelChoice(value)} className="sr-only" />
              <span
                aria-hidden="true"
                className={cn(
                  "flex size-6 shrink-0 items-center justify-center rounded-full transition-colors",
                  chosen ? "bg-lime" : "shadow-[inset_0_0_0_2px_var(--d09-ink-4)]",
                )}
              >
                {chosen && <span className="size-2 animate-pop rounded-full bg-ink" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[1.0625rem] font-semibold">{t(`onboarding.level.${key}`)}</span>
                <span className={cn("mt-0.5 block text-[0.9375rem]", chosen ? "text-on-night-2" : "text-ink-3")}>
                  {t(`onboarding.level.${key}Body`)}
                </span>
              </span>
              {value === 2 && (
                <span className={cn("hidden text-sm font-semibold sm:block", chosen ? "text-lime" : "text-lime-deep")}>
                  {t("onboarding.level.recommended")}
                </span>
              )}
            </label>
          );
        })}
      </fieldset>
      <p className="mt-5 flex items-center gap-4 px-6 text-[0.9375rem] text-ink-3 sm:px-8">
        <Icon name="lock" size={18} className="shrink-0 text-ink-2" />
        <span>
          {rich(t("onboarding.level.autopilot", { count: view.autopilot.required }), {
            b: (chunk) => <b className="font-semibold text-ink-2">{chunk}</b>,
          })}
        </span>
      </p>
      <GmailCard />
      {setLevel.isError && (
        <div className="mt-4">
          <FieldError id="level-error">{errorMessage(i18n, setLevel.error)}</FieldError>
        </div>
      )}
      <StepFooter back={<BackStep to="/onboarding/preferences" />}>
        <NextButton busy={setLevel.isPending} onClick={finish}>
          {t("onboarding.level.finish")}
        </NextButton>
      </StepFooter>
    </>
  );
}

/** Optional: send email applications from the candidate's own Gmail (send permission only). */
function GmailCard() {
  const i18n = useI18n();
  const { t } = i18n;
  const search = Route.useSearch();
  const connections = useQuery(connectionsQueryOptions);
  const connect = useConnectGmail();
  const gmail = connections.data?.items.find((item) => item.provider === "google" && item.status === "active");

  // Hidden when Gmail sending isn't set up on the server, or while unknown.
  if (!connections.data?.available.google && !gmail) return null;

  const start = () =>
    connect.mutate(undefined, {
      onSuccess: ({ url }) => {
        openGmailConsent(url, "/onboarding/assistant");
      },
    });

  const failed = search.error ? (i18n.tCode("errors", search.error) ?? t("onboarding.level.gmailFailed")) : null;

  return (
    <div className="mt-8 flex flex-col gap-4 rounded-card bg-surface p-6 sm:flex-row sm:items-center sm:gap-5 sm:p-7">
      <span aria-hidden="true" className="flex size-12 shrink-0 items-center justify-center rounded-tile bg-canvas text-ink">
        <Icon name="mail" size={18} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[1.0625rem] font-semibold text-ink">{t("onboarding.level.gmailTitle")}</p>
        <p
          role={search.connected || failed ? "status" : undefined}
          className={cn("mt-0.5 text-[0.9375rem]", failed ? "text-danger" : "text-ink-3")}
        >
          {gmail ? t("onboarding.level.gmailConnected", { email: gmail.email }) : (failed ?? t("onboarding.level.gmailBody"))}
        </p>
        {!gmail && <GmailNote />}
        {connect.isError && <p className="mt-1 text-sm text-danger">{errorMessage(i18n, connect.error)}</p>}
      </div>
      {gmail ? (
        <span className="flex items-center gap-2 text-[0.9375rem] font-semibold text-lime-deep">
          <Icon name="check" strokeWidth={2.4} />
          {t("onboarding.level.gmailDone")}
        </span>
      ) : (
        <Button variant="secondary" className="bg-canvas hover:bg-lime-soft" busy={connect.isPending} onClick={start}>
          {t("onboarding.level.gmailConnect")}
        </Button>
      )}
    </div>
  );
}
