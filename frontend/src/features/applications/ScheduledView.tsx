import type { Application } from "@/api/types";
import { Button } from "@/components/Button";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { formatTime } from "@/lib/dates";
import { errorMessage } from "@/lib/errorMessage";
import { useNow } from "@/lib/useNow";
import { MessageCard } from "./MessageCard";
import { useUndoApplication } from "./queries";

export function ScheduledView({ application, company }: { application: Application; company: string | null }) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const undo = useUndoApplication(application.id);
  const now = useNow(1000);
  const remaining = Math.max(0, Math.ceil(((application.sendAt ? Date.parse(application.sendAt) : 0) - now) / 1000));
  const canUndo = application.status === "approved" && remaining > 0;
  const countdown = `${String(Math.floor(remaining / 60)).padStart(2, "0")}:${String(remaining % 60).padStart(2, "0")}`;
  return (
    <div className="space-y-8">
      <header>
        <h1 className="font-display text-display-md font-medium lg:text-display-lg">
          {company ? t("applications.sendingTo", { company }) : t("applications.sendingPlain")}
        </h1>
      </header>
      <section className="rounded-card bg-lime-soft p-7 sm:p-10">
        <p className="text-xl font-semibold">
          {canUndo && application.sendAt
            ? t("applications.sendAt", { time: formatTime(application.sendAt, locale) })
            : t("applications.sendingNow")}
        </p>
        {canUndo && (
          <>
            <p aria-live="off" className="mt-5 font-display text-display-md tabular-nums">
              {countdown}
            </p>
            <p className="sr-only" aria-live="polite">
              {t("applications.sendAt", { time: formatTime(application.sendAt!, locale) })}
            </p>
            <Button
              variant="secondary"
              className="mt-6"
              busy={undo.isPending}
              onClick={() => undo.mutate(undefined, { onSuccess: () => announce(t("applications.undone")) })}
            >
              {t("applications.undo")}
            </Button>
          </>
        )}
        {undo.error && (
          <p role="alert" className="mt-3 text-sm text-danger">
            {errorMessage(i18n, undo.error)}
          </p>
        )}
      </section>
      <MessageCard application={application} readOnly />
    </div>
  );
}
