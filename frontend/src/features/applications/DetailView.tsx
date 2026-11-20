import { useState } from "react";
import { Link } from "@tanstack/react-router";
import type { Application } from "@/api/types";
import { Button } from "@/components/Button";
import { CompanyTile } from "@/components/CompanyTile";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { formatDay, formatTime } from "@/lib/dates";
import { errorMessage } from "@/lib/errorMessage";
import { FollowUpCard } from "./FollowUpCard";
import { EmployerOfferCard } from "./EmployerOfferCard";
import { InviteCard } from "./InviteCard";
import { MessageCard } from "./MessageCard";
import { OfferCard } from "./OfferCard";
import { useMarkSent, useRetryApplication, useSetApplicationStatus } from "./queries";
import { employerStatusLine } from "./status";
import { SendYourself } from "./SendYourself";
import { UpdatedCvCard } from "./UpdatedCvCard";
import { config } from "@/lib/config";

const manual = ["responded", "interview", "offer", "rejected", "no_response", "withdrawn"] as const;
export function DetailView({
  application,
  title,
  company,
  onAdvance,
}: {
  application: Application;
  title: string;
  company: string | null;
  onAdvance: (message: string) => void;
}) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const sent = useMarkSent(application.id);
  const retry = useRetryApplication(application.id);
  const status = useSetApplicationStatus(application.id);
  const [showManual, setShowManual] = useState(false);
  const [interviewNote, setInterviewNote] = useState(false);
  const evidence = application.evidence;
  const allowed = manual.filter((next) => application.allowedStatuses.includes(next));
  const onSent = () => sent.mutate(undefined, { onSuccess: () => onAdvance(t("applications.recordedSent")) });
  const employerLine = employerStatusLine(application.employer ?? null, i18n, company);
  // The platform delivers by itself; there is no path for sending it by hand.
  const canSendYourself = application.channel !== "platform";
  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <header>
        <div className="flex items-center gap-3">
          <CompanyTile company={company} title={title} />
          <p className="text-ink-3">
            {company && `${company} · `}
            {t(`channels.via.${application.channel}`, { app: config.appName })}
          </p>
        </div>
        <h1 className="mt-5 font-display text-display-sm font-medium sm:text-display-md">{title}</h1>
        <p className="mt-4 flex items-center gap-2 font-semibold">
          <span
            aria-hidden="true"
            className={`size-2 rounded-full ${application.status === "failed" ? "bg-danger" : application.status === "submission_unconfirmed" ? "bg-apricot" : "bg-lime-deep"}`}
          />
          {t(`applications.status.${application.status}`)}
        </p>
        {evidence && (
          <p className="mt-2 text-sm text-ink-3">
            {t("applications.evidenceAt", {
              text: i18n.tCode("applications.evidence", evidence.kind, { app: config.appName }) ?? t("applications.status.submitted"),
              when: `${formatDay(evidence.at, locale)} ${formatTime(evidence.at, locale)}`,
            })}
          </p>
        )}
        {application.origin === "autopilot" && <p className="mt-2 text-sm text-ink-3">{t("applications.sentByAutopilot")}</p>}
        {employerLine && (
          <p className="mt-3 inline-flex items-center gap-2 rounded-full bg-lime-soft px-3 py-1.5 text-sm font-semibold text-lime-ink">
            <span aria-hidden="true" className="size-1.5 rounded-full bg-lime-deep" />
            {employerLine}
          </p>
        )}
      </header>
      {application.employerOffer && <EmployerOfferCard key={application.employerOffer.id} offer={application.employerOffer} />}
      {application.invite && <InviteCard key={application.invite.id} invite={application.invite} />}
      {application.status === "submission_unconfirmed" && (
        <section className="rounded-card bg-apricot-soft p-6 sm:p-8">
          <h2 className="text-xl font-semibold">{t("applications.uncertainTitle")}</h2>
          <p className="mt-2 text-ink-2">{t("applications.uncertainBody")}</p>
          <div className="mt-5 flex flex-wrap gap-2">
            <Button busy={sent.isPending} onClick={onSent}>
              {t("applications.wasSent")}
            </Button>
            <Button variant="secondary" busy={retry.isPending} onClick={() => retry.mutate()}>
              {t("applications.sendAgain")}
            </Button>
          </div>
        </section>
      )}
      {application.status === "failed" && (
        <section className="rounded-card bg-apricot-soft p-6 sm:p-8">
          <h2 className="text-xl font-semibold">{t("applications.failedTitle")}</h2>
          <p className="mt-2 text-ink-2">
            {i18n.tCode("applications.failure", application.error ?? "") ?? t("applications.failure.fallback")}
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            <Button busy={retry.isPending} onClick={() => retry.mutate()}>
              {t("applications.tryAgain")}
            </Button>
            {canSendYourself && (
              <Button variant="secondary" onClick={() => setShowManual(true)}>
                {t("applications.sendYourself")}
              </Button>
            )}
          </div>
          {showManual && (
            <div className="mt-6">
              <SendYourself application={application} busy={sent.isPending} onSent={onSent} />
            </div>
          )}
        </section>
      )}
      {allowed.length > 0 && (
        <section className="rounded-card bg-surface p-6 sm:p-8">
          <h2 className="text-xl font-semibold">{t("applications.happened")}</h2>
          <div className="mt-5 flex flex-wrap gap-2">
            {allowed.map((next) => (
              <Button
                key={next}
                variant="secondary"
                className="bg-canvas"
                busy={status.isPending}
                onClick={() =>
                  status.mutate(next, {
                    onSuccess: () => {
                      announce(t("applications.statusSaved"));
                      if (next === "interview") setInterviewNote(true);
                    },
                  })
                }
              >
                {t(`applications.manual.${next}`)}
              </Button>
            ))}
          </div>
          {interviewNote && (
            <p className="mt-4 text-sm text-ink-3">
              {t("applications.interviewNote")}{" "}
              <Link to="/interviews/new" search={{ applicationId: application.id }} className="font-semibold underline">
                {t("interviews.addDate")}
              </Link>
            </p>
          )}
        </section>
      )}
      <FollowUpCard application={application} />
      {application.status === "offer" && <OfferCard id={application.id} />}
      {application.materials && !["failed", "submission_unconfirmed"].includes(application.status) && (
        <UpdatedCvCard application={application} />
      )}
      {application.materials && (
        <details className="rounded-card bg-surface p-6 sm:p-8">
          <summary className="cursor-pointer text-xl font-semibold">{t("applications.whatSent")}</summary>
          <div className="mt-6">
            <MessageCard application={application} readOnly />
          </div>
        </details>
      )}
      {(sent.error || retry.error || status.error) && (
        <p role="alert" className="text-sm text-danger">
          {errorMessage(i18n, sent.error ?? retry.error ?? status.error)}
        </p>
      )}
    </div>
  );
}
