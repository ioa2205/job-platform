import { useState } from "react";
import { Button } from "@/components/Button";
import { dayIso, offerPay, useAnswerOffer, type CandidateOffer, type OfferAnswer } from "@/features/employer/interviewing";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { cn } from "@/lib/cn";
import { formatDay } from "@/lib/dates";
import { errorMessage } from "@/lib/errorMessage";

const announced = { accept: "accepted", discuss: "discuss", decline: "declined" } as const satisfies Record<OfferAnswer, string>;

/**
 * An employer's job offer (HIRING_PLAN.md H7): the pay, start date, answer-by date and their note, with Accept, Let's
 * talk and Decline. Declining asks once, because it withdraws the application. Used on the application and on Today.
 */
export function EmployerOfferCard({
  offer,
  title,
  onAnswered,
}: {
  offer: CandidateOffer;
  /** The job, shown on Today where the card stands on its own. */
  title?: string;
  onAnswered?: (offer: CandidateOffer) => void;
}) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const [declining, setDeclining] = useState(false);
  // Runs inside the mutation, before the lists refresh: on Today the refreshed list may drop this card.
  const answer = useAnswerOffer(offer.applicationId, (answered) => onAnswered?.(answered));
  const current = answer.data ?? offer;
  const open = current.status === "sent" || current.status === "discuss";
  const send = (value: OfferAnswer) =>
    answer.mutate(
      { offerId: offer.id, answer: value },
      {
        onSuccess: () => {
          setDeclining(false);
          announce(t(`applications.employerOffer.announce.${announced[value]}`));
        },
      },
    );
  const company = current.company;

  return (
    <section
      aria-labelledby={`offer-${offer.id}`}
      className={cn("rounded-card p-6 sm:p-8", open ? "bg-apricot-soft" : current.status === "accepted" ? "bg-lime-soft" : "bg-surface")}
    >
      {title && <p className={cn("text-sm", open ? "text-apricot-ink" : "text-ink-3")}>{title}</p>}
      <h2 id={`offer-${offer.id}`} className="text-xl font-semibold wrap-break-word">
        {t("applications.employerOffer.title", { company })}
      </h2>
      <p className="mt-3 text-lg font-semibold wrap-break-word tabular-nums">{offerPay(current, i18n)}</p>
      <ul className="mt-2 space-y-1 text-[0.9375rem] text-ink-2">
        {current.startDate && <li>{t("applications.employerOffer.start", { day: formatDay(dayIso(current.startDate), locale) })}</li>}
        {open && (
          <li className="font-semibold text-apricot-ink">
            {t("applications.employerOffer.answerBy", { day: formatDay(dayIso(current.answerBy), locale) })}
          </li>
        )}
      </ul>
      {current.note && (
        <div className="mt-4 rounded-panel bg-surface/70 p-4">
          <p className="text-sm font-semibold text-ink-3">{t("applications.employerOffer.note")}</p>
          <p className="mt-1 wrap-break-word whitespace-pre-line">{current.note}</p>
        </div>
      )}
      {current.status !== "sent" && (
        <p className="mt-4 leading-relaxed" aria-live="polite">
          {t(`applications.employerOffer.status.${current.status}`, { company })}
        </p>
      )}
      {open &&
        (declining ? (
          <div className="mt-5 rounded-panel bg-surface p-4">
            <p className="font-semibold">{t("applications.employerOffer.declineWarn", { company })}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button busy={answer.isPending} onClick={() => send("decline")}>
                {t("applications.employerOffer.declineConfirm")}
              </Button>
              <Button variant="secondary" className="bg-canvas" disabled={answer.isPending} onClick={() => setDeclining(false)}>
                {t("applications.employerOffer.back")}
              </Button>
            </div>
          </div>
        ) : (
          <>
            <div className="mt-5 flex flex-wrap gap-2">
              <Button
                busy={answer.isPending && answer.variables?.answer === "accept"}
                disabled={answer.isPending}
                onClick={() => send("accept")}
              >
                {t("applications.employerOffer.accept")}
              </Button>
              {current.status === "sent" && (
                <Button
                  variant="secondary"
                  className="bg-surface"
                  busy={answer.isPending && answer.variables?.answer === "discuss"}
                  disabled={answer.isPending}
                  onClick={() => send("discuss")}
                >
                  {t("applications.employerOffer.discuss")}
                </Button>
              )}
              <Button variant="secondary" className="bg-surface" disabled={answer.isPending} onClick={() => setDeclining(true)}>
                {t("applications.employerOffer.decline")}
              </Button>
            </div>
            <p className="mt-3 text-sm text-ink-2">{t("applications.employerOffer.declineWarn", { company })}</p>
          </>
        ))}
      {answer.error && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {errorMessage(i18n, answer.error)}
        </p>
      )}
    </section>
  );
}
