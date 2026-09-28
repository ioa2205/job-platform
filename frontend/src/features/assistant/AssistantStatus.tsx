import { useState } from "react";
import { Button } from "@/components/Button";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/errorMessage";
import { useMe } from "@/features/session/queries";
import { assistantMode, useAssistant, useSetPaused } from "./queries";

/**
 * The assistant's state and the one-tap Pause, in the top bar. Lime while it works, apricot while paused.
 * Pause stays usable even if the assistant's settings fail to load: the paused flag also comes with the user.
 * The status line grows with the screen: short word on phones, full status on laptops, plus what it may
 * do on its own (from the channel levels) on wide screens.
 */
export function AssistantStatus({ className }: { className?: string }) {
  const i18n = useI18n();
  const { t } = i18n;
  const me = useMe().data;
  const assistant = useAssistant();
  const setPaused = useSetPaused();
  const [failure, setFailure] = useState<string | null>(null);

  const paused = assistant.data?.paused ?? me?.paused ?? false;
  const mode = assistant.data ? assistantMode(assistant.data) : null;
  const status = paused ? t("assistant.paused") : t("assistant.working");
  const detail = mode ? t(`assistant.detail.${mode}`) : null;

  const toggle = () => {
    setFailure(null);
    setPaused.mutate(!paused, {
      onSuccess: (view) => announce(view.paused ? t("assistant.announcePaused") : t("assistant.announceResumed")),
      onError: (error) => {
        const message = `${t("assistant.changeFailed")} ${errorMessage(i18n, error)}`;
        setFailure(message);
        announce(message);
      },
    });
  };

  return (
    <div className={cn("relative min-w-0", className)}>
      <div
        role="group"
        aria-label={detail ? `${status} · ${detail}` : status}
        className={cn(
          "flex h-11 min-w-0 items-center gap-2.5 rounded-full pr-1.5 pl-3.5 transition-colors duration-300 lg:gap-3.5 lg:pr-2 lg:pl-4.5",
          paused ? "bg-apricot-soft" : "bg-lime-soft",
        )}
      >
        <span
          aria-hidden="true"
          className={cn("size-2 shrink-0 rounded-full", paused ? "bg-apricot-ink" : "animate-breathe bg-lime-deep")}
        />
        <span aria-hidden="true" className="min-w-0 truncate text-sm font-medium max-[22.5rem]:sr-only">
          <span className="lg:hidden">{paused ? t("assistant.pausedShort") : t("assistant.workingShort")}</span>
          <span className="hidden lg:inline">{status}</span>
          {detail ? (
            <span className={cn("hidden font-normal wide:inline", paused ? "text-apricot-ink" : "text-lime-ink")}> · {detail}</span>
          ) : null}
        </span>
        <Button variant="secondary" size="sm" className="hover:bg-white" busy={setPaused.isPending} onClick={toggle}>
          {paused ? t("assistant.resume") : t("assistant.pause")}
        </Button>
      </div>
      {failure ? (
        <p
          role="alert"
          className="absolute top-full right-0 z-20 mt-2 w-72 rounded-2xl bg-apricot-soft px-4 py-3 text-sm text-apricot-ink shadow-menu"
        >
          {failure}
        </p>
      ) : null}
    </div>
  );
}
