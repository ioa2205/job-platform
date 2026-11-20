import { Link } from "@tanstack/react-router";
import { useId, useRef, useState } from "react";
import { Button } from "@/components/Button";
import { buttonClass } from "@/components/buttonStyles";
import { Icon } from "@/components/Icon";
import { CvDocument } from "@/features/applications/CvDocument";
import { DownloadLink } from "@/features/telegram/DownloadLink";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { cn } from "@/lib/cn";
import { formatDay, formatTime } from "@/lib/dates";
import { errorMessage } from "@/lib/errorMessage";
import { ApplicantReview } from "./ApplicantReview";
import { fieldClass } from "./CompanyForm";
import { InvitePanel } from "./InvitePanel";
import { MessagePanel } from "./MessagePanel";
import { RejectDialog } from "./RejectDialog";
import {
  asTailoredCv,
  contactLinks,
  cvPdfPath,
  isFinal,
  stageActions,
  stageTone,
  useChangeStage,
  useSaveNotes,
  type StageTarget,
  type Submission,
} from "./submissions";

const dotTone = { apricot: "bg-apricot", forest: "bg-ink", muted: "bg-ink-4" } as const;

/** What the CV mentions of the listed skills: shown until the assistant's checklist answer exists, or without AI. */
function Coverage({ submission }: { submission: Submission }) {
  const { t } = useI18n();
  const coverage = submission.coverage;
  const review = submission.review;
  if (!coverage || (review && (review.items.length > 0 || review.band === "check"))) return null;
  const group = (label: string, split: { mentioned: string[]; notMentioned: string[] }) => (
    <div>
      <h3 className="text-[0.9375rem] font-semibold text-ink-3">{label}</h3>
      {split.mentioned.length + split.notMentioned.length === 0 ? (
        <p className="mt-2 text-sm text-ink-3">{t("employer.applicants.detail.nothingListed")}</p>
      ) : (
        <ul className="mt-3 flex flex-wrap gap-2">
          {split.mentioned.map((name) => (
            <li key={`m-${name}`} className="inline-flex items-center gap-1.5 rounded-full bg-lime-soft px-3 py-1.5 text-sm text-lime-ink">
              <Icon name="check" size={14} aria-hidden="true" />
              <span className="sr-only">{t("employer.applicants.detail.mentioned")}: </span>
              {name}
            </li>
          ))}
          {split.notMentioned.map((name) => (
            <li key={`n-${name}`} className="inline-flex items-center rounded-full bg-canvas px-3 py-1.5 text-sm text-ink-3">
              <span className="sr-only">{t("employer.applicants.detail.notMentioned")}: </span>
              {name}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
  return (
    <section className="rounded-card bg-surface p-6">
      <h2 className="text-xl font-semibold">{t("employer.applicants.detail.mentions")}</h2>
      <div className="mt-4 space-y-5">
        {group(t("employer.applicants.detail.skills"), coverage.skills)}
        {group(t("employer.applicants.detail.languages"), coverage.languages)}
      </div>
      <p className="mt-5 text-sm leading-relaxed text-ink-3">{t("employer.applicants.detail.mentionsNote")}</p>
    </section>
  );
}

function Notes({ companyId, submission, readOnly }: { companyId: string; submission: Submission; readOnly: boolean }) {
  const i18n = useI18n();
  const { t } = i18n;
  const save = useSaveNotes(companyId, submission.id);
  const [value, setValue] = useState(submission.internalNotes ?? "");
  const id = useId();
  const dirty = value.trim() !== (submission.internalNotes ?? "");
  return (
    <section className="rounded-card bg-surface p-6">
      <label htmlFor={id} className="text-xl font-semibold">
        {t("employer.applicants.detail.notes")}
      </label>
      <p className="mt-1 text-sm text-ink-3">{t("employer.applicants.detail.notesHint")}</p>
      <textarea
        id={id}
        value={value}
        maxLength={2000}
        rows={4}
        readOnly={readOnly}
        onChange={(event) => setValue(event.target.value)}
        className={cn(fieldClass, "mt-4 min-h-28 py-3")}
      />
      {!readOnly && (
        <Button
          className="mt-3"
          variant="secondary"
          disabled={!dirty}
          busy={save.isPending}
          onClick={() => save.mutate(value, { onSuccess: () => announce(t("employer.applicants.detail.notesSaved")) })}
        >
          {t("employer.applicants.detail.saveNotes")}
        </Button>
      )}
      {save.error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {errorMessage(i18n, save.error)}
        </p>
      )}
    </section>
  );
}

/**
 * One applicant, like Review and send (D09-P03): the CV exactly as sent on the left; on the right the message, what the
 * CV mentions, how to reach them, where they stand, private notes and history.
 */
export function ApplicantView({ companyId, submission, suspended }: { companyId: string; submission: Submission; suspended: boolean }) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const change = useChangeStage(companyId);
  const [rejecting, setRejecting] = useState(false);
  const contacts = contactLinks(submission.contacts);
  const actions = suspended ? [] : stageActions(submission.stage);
  const move = (stage: StageTarget) => {
    if (stage === "rejected") {
      change.reset();
      setRejecting(true);
      return;
    }
    change.mutate(
      { submissionId: submission.id, stage },
      { onSuccess: () => announce(t("employer.applicants.detail.saved", { stage: t(`employer.applicants.stage.${stage}`) })) },
    );
  };
  const gone = !submission.cv;
  const cvRef = useRef<HTMLDivElement>(null);
  return (
    <div>
      <Link to="/employer/applicants" className="inline-flex min-h-11 items-center gap-2 font-semibold text-ink-2 hover:text-ink">
        <Icon name="arrowLeft" size={18} aria-hidden="true" />
        {t("employer.applicants.back")}
      </Link>
      <header className="mt-4">
        <p className="wrap-break-word text-ink-3">
          {submission.title} · {t("employer.applicants.applied", { day: formatDay(submission.deliveredAt, locale) })}
        </p>
        <h1 className="mt-2 font-display text-display-sm font-medium wrap-anywhere sm:text-display-md">
          {submission.fullName ?? t("employer.applicants.withdrawnName")}
        </h1>
        {submission.headline && <p className="mt-2 text-lg wrap-break-word text-ink-2">{submission.headline}</p>}
        <p className="mt-4 inline-flex items-center gap-2 font-semibold">
          <span aria-hidden="true" className={cn("size-2 rounded-full", dotTone[stageTone(submission.stage)])} />
          {t(`employer.applicants.stage.${submission.stage}`)}
          {submission.stage === "rejected" && submission.rejectionReason && (
            <span className="font-normal text-ink-2">· {t(`employer.applicants.detail.reasons.${submission.rejectionReason}`)}</span>
          )}
        </p>
      </header>

      {gone ? (
        <p className="mt-8 max-w-2xl rounded-card bg-surface p-6 leading-relaxed text-ink-2">
          {t(submission.stage === "withdrawn" ? "employer.applicants.detail.withdrawn" : "employer.applicants.detail.purged")}
        </p>
      ) : (
        <>
          <ApplicantReview companyId={companyId} submission={submission} readOnly={suspended} cvRoot={() => cvRef.current} />
          <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] lg:items-start lg:gap-10">
            <section aria-label={t("employer.applicants.detail.cv")} className="min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-xl font-semibold">{t("employer.applicants.detail.cv")}</h2>
                <DownloadLink href={cvPdfPath(companyId, submission.id)} className={buttonClass({ variant: "secondary" })}>
                  <Icon name="download" size={18} aria-hidden="true" />
                  {t("employer.applicants.detail.downloadCv")}
                </DownloadLink>
              </div>
              <div ref={cvRef} className="mt-4 overflow-x-auto rounded-card bg-surface p-3 sm:p-5">
                <CvDocument cv={asTailoredCv(submission.cv!)} language={submission.language ?? undefined} />
              </div>
            </section>
            <div className="min-w-0 space-y-5">
              {submission.message && (
                <section className="rounded-card bg-surface p-6">
                  <h2 className="text-xl font-semibold">{t("employer.applicants.detail.message")}</h2>
                  {submission.message.subject && <p className="mt-3 font-semibold wrap-break-word">{submission.message.subject}</p>}
                  <p className="mt-3 leading-relaxed wrap-break-word whitespace-pre-line">{submission.message.body}</p>
                </section>
              )}
              <Coverage submission={submission} />
              <section className="rounded-card bg-surface p-6">
                <h2 className="text-xl font-semibold">{t("employer.applicants.detail.contact")}</h2>
                {contacts.length ? (
                  <>
                    <div className="mt-4 flex flex-wrap gap-2">
                      {contacts.map((c) => (
                        <a
                          key={c.href}
                          href={c.href}
                          {...(c.kind === "telegram" ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                          className={cn(buttonClass({ variant: "secondary" }), "max-w-full bg-canvas")}
                        >
                          <Icon
                            name={c.kind === "call" ? "phone" : c.kind === "telegram" ? "telegram" : "mail"}
                            size={18}
                            aria-hidden="true"
                          />
                          <span className="truncate">
                            {c.kind === "call"
                              ? t("employer.applicants.detail.call", { value: c.value })
                              : t(`employer.applicants.detail.${c.kind}`)}
                          </span>
                        </a>
                      ))}
                    </div>
                    <p className="mt-3 text-sm text-ink-3">{t("employer.applicants.detail.contactHint")}</p>
                  </>
                ) : (
                  <p className="mt-3 text-ink-2">{t("employer.applicants.detail.noContacts")}</p>
                )}
              </section>
              {!suspended && <MessagePanel key={`message-${submission.id}`} companyId={companyId} submission={submission} />}
              <section className="rounded-card bg-surface p-6">
                <h2 className="text-xl font-semibold">{t("employer.applicants.detail.stage")}</h2>
                {actions.length ? (
                  <>
                    <div className="mt-4 flex flex-wrap gap-2">
                      {actions.map((stage) => (
                        <Button
                          key={stage}
                          variant={stage === "shortlisted" ? "primary" : "secondary"}
                          className={stage === "shortlisted" ? undefined : "bg-canvas"}
                          busy={change.isPending && change.variables?.stage === stage}
                          disabled={change.isPending}
                          onClick={() => move(stage)}
                        >
                          {t(`employer.applicants.detail.actions.${stage}`)}
                        </Button>
                      ))}
                    </div>
                    <p className="mt-3 text-sm text-ink-3">{t("employer.applicants.detail.told")}</p>
                  </>
                ) : (
                  isFinal(submission.stage) && <p className="mt-3 text-ink-2">{t("employer.applicants.detail.final")}</p>
                )}
                {change.error && !rejecting && (
                  <p role="alert" className="mt-3 text-sm text-danger">
                    {errorMessage(i18n, change.error)}
                  </p>
                )}
              </section>
              <InvitePanel key={`invite-${submission.id}`} companyId={companyId} submission={submission} readOnly={suspended} />
              <Notes key={submission.id} companyId={companyId} submission={submission} readOnly={suspended} />
              <section className="rounded-card bg-surface p-6">
                <h2 className="text-xl font-semibold">{t("employer.applicants.detail.history")}</h2>
                <ol className="mt-4 space-y-3">
                  {submission.history.map((h, index) => (
                    <li key={`${h.at}-${index}`} className="flex gap-3 text-[0.9375rem]">
                      <span aria-hidden="true" className={cn("mt-2 size-1.5 shrink-0 rounded-full", dotTone[stageTone(h.to)])} />
                      <span className="min-w-0">
                        <span className="font-semibold">
                          {h.from === null ? t("employer.applicants.detail.historyApplied") : t(`employer.applicants.stage.${h.to}`)}
                        </span>
                        {h.by && <span className="text-ink-2"> {t("employer.applicants.detail.historyBy", { name: h.by })}</span>}
                        <span className="block text-sm text-ink-3">
                          {formatDay(h.at, locale)} {formatTime(h.at, locale)}
                        </span>
                      </span>
                    </li>
                  ))}
                </ol>
              </section>
            </div>
          </div>
        </>
      )}
      <RejectDialog
        open={rejecting}
        onOpenChange={setRejecting}
        name={submission.fullName}
        busy={change.isPending}
        error={change.error}
        onConfirm={(reason) =>
          change.mutate(
            { submissionId: submission.id, stage: "rejected", rejectionReason: reason },
            {
              onSuccess: () => {
                setRejecting(false);
                announce(t("employer.applicants.detail.saved", { stage: t("employer.applicants.stage.rejected") }));
              },
            },
          )
        }
      />
    </div>
  );
}
