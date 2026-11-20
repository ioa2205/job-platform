import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { Button } from "@/components/Button";
import { Icon } from "@/components/Icon";
import { useAcceptInvite, useDeclineInvite, type CandidateInvite, type DeclineReason } from "@/features/employer/invites";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { cn } from "@/lib/cn";
import { formatDay, formatTime } from "@/lib/dates";
import { errorMessage } from "@/lib/errorMessage";

const REASONS: readonly DeclineReason[] = ["time", "not_interested"];

/**
 * An employer's interview invitation (EMPLOYER_ADMIN_PLAN.md M6): an apricot card while it waits for an answer, with
 * Accept and "I can't" (two reasons). After accepting, a link to the interview. Used on the application and on Today.
 */
export function InviteCard({
  invite,
  title,
  onAnswered,
}: {
  invite: CandidateInvite;
  /** The job, shown on Today where the card stands on its own. */
  title?: string;
  onAnswered?: (invite: CandidateInvite) => void;
}) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  // Runs inside the mutation, before the lists refresh: on Today the refreshed list drops the invitation and unmounts
  // this card, which would skip callbacks given to `mutate`.
  const answered = (answer: CandidateInvite) => {
    announce(t(answer.status === "accepted" ? "applications.invite.announceAccepted" : "applications.invite.announceDeclined"));
    onAnswered?.(answer);
  };
  const accept = useAcceptInvite(invite.applicationId, answered);
  const decline = useDeclineInvite(invite.applicationId, answered);
  const [choosing, setChoosing] = useState(false);
  const current = accept.data ?? decline.data ?? invite;
  // H7: up to three offered times; the candidate picks one. Times already passed can't be picked.
  const slots = current.slots ?? [];
  const several = current.status === "proposed" && slots.length > 1;
  const [picked, setPicked] = useState<number | null>(null);
  const when = t("applications.invite.when", {
    day: formatDay(current.startsAt, locale),
    time: formatTime(current.startsAt, locale),
    format: t(`interviews.format.${current.format}`),
  });
  const error = accept.error ?? decline.error;

  if (current.status === "accepted") {
    return (
      <section className="rounded-card bg-lime-soft p-6 sm:p-8">
        {title && <p className="text-sm text-lime-ink">{title}</p>}
        <p className="font-semibold text-lime-ink">{when}</p>
        <p className="mt-2 leading-relaxed text-ink">{t("applications.invite.accepted")}</p>
        {current.interviewId && (
          <Link
            to="/interviews/$interviewId"
            params={{ interviewId: current.interviewId }}
            className="mt-4 inline-flex min-h-11 items-center gap-2 font-semibold"
          >
            {t("applications.invite.openInterview")}
            <Icon name="arrowRight" size={18} aria-hidden="true" />
          </Link>
        )}
      </section>
    );
  }

  if (current.status !== "proposed") {
    const line =
      current.status === "declined"
        ? t("applications.invite.declined", { company: current.company })
        : current.status === "cancelled"
          ? t("applications.invite.cancelled", { company: current.company })
          : t("applications.invite.expired");
    return (
      <section className="rounded-card bg-surface p-6 sm:p-8">
        <p className="text-sm text-ink-3">{when}</p>
        <p className="mt-1 text-ink-2">{line}</p>
      </section>
    );
  }

  const onAccept = () => accept.mutate({ inviteId: current.id, slotIndex: several ? (picked ?? undefined) : undefined });
  const onDecline = (reason: DeclineReason) => decline.mutate({ inviteId: current.id, reason });

  return (
    <section className="rounded-card bg-apricot-soft p-6 sm:p-8">
      {title && <p className="text-sm wrap-break-word text-apricot-ink">{title}</p>}
      <h2 className="text-xl font-semibold wrap-break-word">{t("applications.invite.title", { company: current.company })}</h2>
      {several ? (
        <fieldset className="mt-3">
          <legend className="font-semibold">{t("applications.inviteSlots.pick")}</legend>
          <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            {slots.map((slot, index) => {
              const passed = Date.parse(slot.startsAt) <= Date.now();
              return (
                <button
                  key={slot.startsAt}
                  type="button"
                  aria-pressed={picked === index}
                  disabled={passed || accept.isPending}
                  onClick={() => setPicked(index)}
                  className={cn(
                    "inline-flex min-h-11 cursor-pointer items-center rounded-full px-4 text-left text-[0.9375rem] font-semibold transition-colors duration-200 disabled:cursor-not-allowed disabled:opacity-50",
                    picked === index ? "bg-ink text-white" : "bg-surface text-ink hover:bg-white",
                  )}
                >
                  {t("applications.invite.when", {
                    day: formatDay(slot.startsAt, locale),
                    time: formatTime(slot.startsAt, locale),
                    format: t(`interviews.format.${current.format}`),
                  })}
                </button>
              );
            })}
          </div>
        </fieldset>
      ) : (
        <p className="mt-2 font-semibold text-apricot-ink">{when}</p>
      )}
      {current.format === "in_person" && current.location && <p className="mt-1 wrap-break-word text-ink-2">{current.location}</p>}
      {current.note && (
        <p className="mt-3 leading-relaxed wrap-break-word whitespace-pre-line text-ink-2">
          <span className="font-semibold text-ink">{t("applications.invite.note")}: </span>
          {current.note}
        </p>
      )}
      {choosing ? (
        <div className="mt-5">
          <p className="font-semibold">{t("applications.invite.whyCant")}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {REASONS.map((reason) => (
              <Button
                key={reason}
                variant="secondary"
                busy={decline.isPending && decline.variables?.reason === reason}
                disabled={decline.isPending}
                onClick={() => onDecline(reason)}
              >
                {t(`applications.invite.reasons.${reason}`)}
              </Button>
            ))}
            <button type="button" onClick={() => setChoosing(false)} className="min-h-11 px-2 font-semibold text-ink-2 hover:text-ink">
              {t("applications.invite.back")}
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-5 flex flex-wrap gap-2">
          <Button busy={accept.isPending} disabled={decline.isPending || (several && picked === null)} onClick={onAccept}>
            {t("applications.invite.accept")}
          </Button>
          {several ? (
            // "None of these times" says the time does not suit them, in one tap.
            <Button
              variant="secondary"
              busy={decline.isPending}
              disabled={accept.isPending}
              onClick={() => onDecline("time")}
            >
              {t("applications.inviteSlots.none")}
            </Button>
          ) : null}
          <Button variant="secondary" disabled={accept.isPending} onClick={() => setChoosing(true)}>
            {t("applications.invite.cant")}
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {errorMessage(i18n, error)}
        </p>
      )}
    </section>
  );
}
