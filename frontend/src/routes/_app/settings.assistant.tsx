import { SettingsNav } from "@/features/settings/SettingsNav";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Button } from "@/components/Button";
import { Icon } from "@/components/Icon";
import { QueryState, Skeleton } from "@/components/States";
import { useAssistant, useSetPaused } from "@/features/assistant/queries";
import { useProfile } from "@/features/onboarding/queries";
import { AutopilotBand } from "@/features/settings/AutopilotBand";
import { ChannelLevels } from "@/features/settings/ChannelLevels";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { errorMessage } from "@/lib/errorMessage";
import { useDocumentTitle } from "@/lib/useDocumentTitle";
import { useQuery } from "@tanstack/react-query";
import { authConfigQueryOptions } from "@/features/session/queries";

export const Route = createFileRoute("/_app/settings/assistant")({ component: Page });

function Page() {
  const i18n = useI18n();
  const { t } = i18n;
  const assistant = useAssistant();
  const profile = useProfile();
  const auth = useQuery(authConfigQueryOptions);
  const pause = useSetPaused();
  const [failure, setFailure] = useState<string | null>(null);
  useDocumentTitle(t("settings.assistant.title"));
  return (
    <div className="pt-4">
      <SettingsNav />
      <QueryState query={assistant} loading={<Skeleton className="h-96" />}>
        {(view) => (
          <>
            <header className="flex flex-col justify-between gap-6 lg:flex-row lg:items-start">
              <div className="max-w-3xl">
                <h1 className="font-display text-display-md font-medium lg:text-display-lg">{t("settings.assistant.title")}</h1>
                <p className="mt-4 text-lg leading-relaxed text-ink-2">{t("settings.assistant.lead")}</p>
              </div>
              <div className="shrink-0">
                <Button
                  size="xl"
                  busy={pause.isPending}
                  onClick={() => {
                    setFailure(null);
                    pause.mutate(!view.paused, {
                      onSuccess: (data) => announce(data.paused ? t("assistant.announcePaused") : t("assistant.announceResumed")),
                      onError: (error) => setFailure(errorMessage(i18n, error)),
                    });
                  }}
                >
                  <Icon name={view.paused ? "check" : "pause"} className="text-lime" />
                  {view.paused ? t("settings.assistant.resume") : t("settings.assistant.pause")}
                </Button>
                {auth.data?.botUsername && (
                  <p className="mt-2 text-center text-sm text-ink-3">{t("settings.assistant.botPause", { bot: auth.data.botUsername })}</p>
                )}
              </div>
            </header>
            {failure && (
              <p role="alert" className="mt-4 text-sm text-danger">
                {failure}
              </p>
            )}
            {view.paused && (
              <p className="mt-6 rounded-panel bg-apricot-soft px-5 py-4 text-apricot-ink">{t("settings.assistant.paused")}</p>
            )}
            {view.testMode && (
              <p className="mt-4 rounded-panel bg-apricot-soft px-5 py-4 text-apricot-ink">
                {t("settings.assistant.testOn")}{" "}
                <a href="#test-mode" className="font-semibold underline">
                  {t("settings.assistant.seeSwitch")}
                </a>
              </p>
            )}
            <div className="mt-12">
              <ChannelLevels view={view} />
            </div>
            <QueryState query={profile} loading={<Skeleton className="mt-12 h-64" />}>
              {(data) => (
                <AutopilotBand
                  key={`${view.autopilot.rules.minScore}-${view.autopilot.rules.salaryMin}-${view.autopilot.rules.allowUnknownSalary}`}
                  view={view}
                  preferences={data.preferences}
                />
              )}
            </QueryState>
          </>
        )}
      </QueryState>
    </div>
  );
}
