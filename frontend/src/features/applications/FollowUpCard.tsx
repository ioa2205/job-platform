import { useState } from "react";
import { isApiError } from "@/api/errors";
import type { Application, FollowUp } from "@/api/types";
import { Button } from "@/components/Button";
import { QueryState } from "@/components/States";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { formatDay } from "@/lib/dates";
import { errorMessage } from "@/lib/errorMessage";
import { useNow } from "@/lib/useNow";
import { nextFollowUpDate } from "./status";
import { useFollowUp, useMarkFollowUpSent, useSaveFollowUp, useSendFollowUp } from "./queries";

export function FollowUpCard({ application }: { application: Application }) {
  const { t, locale } = useI18n();
  const [open, setOpen] = useState(false);
  const now = useNow(60_000);
  const submitted = application.submittedAt;
  if (!submitted || !["submitted", "viewed", "no_response"].includes(application.status)) return null;
  const days = Math.max(0, Math.floor((now - Date.parse(submitted)) / 86_400_000));
  if (days < 7 && application.status !== "no_response")
    return <p className="text-sm text-ink-3">{t("applications.follow.later", { day: formatDay(nextFollowUpDate(submitted), locale) })}</p>;
  return (
    <section className="rounded-card bg-apricot-soft p-6 sm:p-8">
      <h2 className="text-lg font-semibold">{t("applications.follow.noReply", { days })}</h2>
      {!open ? (
        <Button variant="secondary" className="mt-4" onClick={() => setOpen(true)}>
          {t("applications.follow.write")}
        </Button>
      ) : (
        <FollowUpBody id={application.id} />
      )}
    </section>
  );
}

function FollowUpBody({ id }: { id: string }) {
  const query = useFollowUp(id, true);
  return <QueryState query={query}>{(view) => <FollowUpEditor key={id} id={id} view={view} />}</QueryState>;
}

function FollowUpEditor({ id, view }: { id: string; view: FollowUp }) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const [subject, setSubject] = useState(view.draft.subject ?? "");
  const [body, setBody] = useState(view.draft.body);
  const [copyMode, setCopyMode] = useState(!view.canSendFromMailbox);
  const save = useSaveFollowUp(id);
  const send = useSendFollowUp(id);
  const markSent = useMarkFollowUpSent(id);
  if (view.sentAt) return <p className="mt-3 font-semibold">{t("applications.follow.sent", { day: formatDay(view.sentAt, locale) })}</p>;
  const draft = { subject: subject.trim() || null, body: body.trim() };
  const copy = async () => {
    await navigator.clipboard.writeText([draft.subject, draft.body].filter(Boolean).join("\n\n"));
    announce(t("applications.copied"));
  };
  return (
    <div className="mt-5 space-y-3">
      {view.draft.subject !== null && (
        <label className="block text-sm font-semibold">
          {t("applications.subject")}
          <input
            className="mt-1 block w-full rounded-panel bg-surface px-4 py-3 font-normal"
            value={subject}
            maxLength={300}
            onChange={(event) => setSubject(event.target.value)}
          />
        </label>
      )}
      <label className="block text-sm font-semibold">
        {t("applications.follow.open")}
        <textarea
          className="mt-1 block min-h-36 w-full rounded-panel bg-surface p-4 font-normal"
          value={body}
          maxLength={5000}
          onChange={(event) => setBody(event.target.value)}
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          disabled={!draft.body}
          busy={save.isPending}
          onClick={() => save.mutate(draft, { onSuccess: () => announce(t("applications.follow.saved")) })}
        >
          {t("applications.save")}
        </Button>
        {copyMode ? (
          <>
            <Button variant="secondary" onClick={() => void copy()}>
              {t("applications.follow.copy")}
            </Button>
            <Button
              disabled={!draft.body}
              busy={markSent.isPending}
              onClick={() => markSent.mutate(undefined, { onSuccess: () => announce(t("applications.follow.sentNow")) })}
            >
              {t("applications.follow.sentIt")}
            </Button>
          </>
        ) : (
          <Button
            disabled={!draft.body || save.isPending}
            busy={send.isPending}
            onClick={() => {
              save.mutate(draft, {
                onSuccess: () =>
                  send.mutate(undefined, {
                    onSuccess: () => announce(t("applications.follow.sentNow")),
                    onError: (error) => {
                      if (isApiError(error) && ["send_yourself", "send_failed"].includes(error.code)) setCopyMode(true);
                    },
                  }),
              });
            }}
          >
            {t("applications.follow.sendGmail")}
          </Button>
        )}
      </div>
      {(save.error || send.error || markSent.error) && (
        <p role="alert" className="text-sm text-danger">
          {errorMessage(i18n, save.error ?? send.error ?? markSent.error)}
        </p>
      )}
    </div>
  );
}
