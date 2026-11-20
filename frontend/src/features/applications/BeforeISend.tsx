import { useQuery } from "@tanstack/react-query";
import { AlertDialog, Dialog } from "radix-ui";
import { useState } from "react";
import { isApiError } from "@/api/errors";
import type { Application } from "@/api/types";
import { Button } from "@/components/Button";
import { Icon } from "@/components/Icon";
import { useAssistant, useSetPaused } from "@/features/assistant/queries";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { errorMessage } from "@/lib/errorMessage";
import { changesSummary, sendMode } from "./status";
import {
  profileAnswersOptions,
  useApproveApplication,
  useMarkSent,
  useRegenerateApplication,
  useSaveProfileAnswer,
  useSetApplicationStatus,
} from "./queries";
import { SendYourself } from "./SendYourself";
import { EmployerQuestions } from "./EmployerQuestions";
import { unanswered } from "@/features/screening/questions";
import { CvLanguageControl } from "./CvLanguageControl";
import type { LanguageChoice } from "@/lib/material-language";
import { config } from "@/lib/config";

export function BeforeISend({
  application,
  company,
  onAdvance,
}: {
  application: Application;
  company: string | null;
  onAdvance: (message: string) => void;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const assistant = useAssistant();
  const answers = useQuery(profileAnswersOptions);
  const saveAnswer = useSaveProfileAnswer();
  const approve = useApproveApplication(application.id);
  const sent = useMarkSent(application.id);
  const withdraw = useSetApplicationStatus(application.id);
  const regenerate = useRegenerateApplication(application.id);
  const resume = useSetPaused();
  const [answer, setAnswer] = useState("");
  const [answerSaved, setAnswerSaved] = useState(false);
  const [savedSuggestion, setSavedSuggestion] = useState<{ key: string; question: string } | null>(null);
  const [hideQuestion, setHideQuestion] = useState(false);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [regenerateOpen, setRegenerateOpen] = useState(false);
  const [language, setLanguage] = useState<LanguageChoice>(application.language);
  const [manualFallback, setManualFallback] = useState(false);
  const materials = application.materials;
  const suggested =
    savedSuggestion ?? answers.data?.suggested.find((item) => !materials?.answers.some((used) => used.question === item.question));
  const mode = manualFallback ? "candidate" : sendMode(application, assistant.data);
  // HIRING_PLAN.md H9: Send waits until every question the employer asks is answered.
  const answersMissing = unanswered(materials?.questions).length > 0;
  const blocked = application.profileChanged || answersMissing;
  const onSent = () => sent.mutate(undefined, { onSuccess: () => onAdvance(t("applications.recordedSent")) });
  const onApprove = () =>
    approve.mutate(undefined, {
      onSuccess: () => announce(t("applications.status.approved")),
      onError: (error) => {
        // The platform has no path for sending by hand: keep the error instead of offering one.
        if (isApiError(error) && ["daily_limit", "channel_not_automatic"].includes(error.code) && application.channel !== "platform")
          setManualFallback(true);
      },
    });
  const onRegenerate = () =>
    regenerate.mutate(
      { language },
      {
        onSuccess: () => {
          setRegenerateOpen(false);
          setAnswerSaved(false);
        },
      },
    );
  const changeLine = changesSummary(application.changes)
    .map((part) =>
      part.key === "summary"
        ? t("applications.changes.summary")
        : part.key === "nothing"
          ? t("applications.changes.nothing")
          : t(`applications.changes.${part.key}`, { count: part.count ?? 0 }),
    )
    .join(" · ");
  const sendButton =
    mode === "assistant" ? (
      <Button size="xl" className="w-full" busy={approve.isPending} disabled={blocked} onClick={onApprove}>
        {company ? t("applications.sendTo", { company }) : t("applications.sendPlain")}
      </Button>
    ) : (
      <Button size="xl" className="w-full" busy={sent.isPending} disabled={blocked} onClick={onSent}>
        {t("applications.sentIt")}
      </Button>
    );
  return (
    <aside className="min-w-0 space-y-7 lg:w-[26rem]">
      <h2 className="text-[0.9375rem] font-semibold text-ink-3">{t("applications.before")}</h2>
      {application.profileChanged && (
        <div className="rounded-panel bg-apricot-soft p-5" role="status">
          <h3 className="font-semibold">{t("cvExports.staleTitle")}</h3>
          <p className="mt-2 text-sm leading-relaxed text-ink-2">{t("cvExports.staleBody")}</p>
          <Button
            className="mt-4"
            busy={regenerate.isPending}
            onClick={() => (materials?.editedByCandidate ? setRegenerateOpen(true) : onRegenerate())}
          >
            {t("cvExports.refresh")}
          </Button>
        </div>
      )}
      <div className="flex gap-3">
        <span aria-hidden="true" className="flex size-7 shrink-0 items-center justify-center rounded-full bg-lime">
          <Icon name="check" size={15} />
        </span>
        <div>
          <p className="font-semibold">{t("applications.cvTailored")}</p>
          {changeLine && <p className="mt-1 text-sm text-ink-3">{changeLine}</p>}
          {application.changes && (
            <Dialog.Root>
              <Dialog.Trigger asChild>
                <Button variant="quiet" className="mt-1 px-0">
                  {t("applications.seeChanges")}
                </Button>
              </Dialog.Trigger>
              <Dialog.Portal>
                <Dialog.Overlay className="fixed inset-0 z-40 bg-ink/60" />
                <Dialog.Content className="fixed top-1/2 left-1/2 z-50 max-h-[85dvh] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-card bg-surface p-7 shadow-menu">
                  <Dialog.Title className="text-xl font-semibold">{t("applications.changesTitle")}</Dialog.Title>
                  {application.changes.experienceLeftOut.length > 0 && (
                    <section className="mt-5">
                      <h3 className="font-semibold">{t("applications.leftOutJobs")}</h3>
                      <ul className="mt-2 space-y-1 text-ink-2">
                        {application.changes.experienceLeftOut.map((job) => (
                          <li key={job.factId}>{job.title}</li>
                        ))}
                      </ul>
                    </section>
                  )}
                  {application.changes.skillsLeftOut.length > 0 && (
                    <section className="mt-5">
                      <h3 className="font-semibold">{t("applications.leftOutSkills")}</h3>
                      <p className="mt-2 flex flex-wrap gap-2">
                        {application.changes.skillsLeftOut.map((skill) => (
                          <span key={skill} className="rounded-full bg-canvas px-3 py-1">
                            {skill}
                          </span>
                        ))}
                      </p>
                    </section>
                  )}
                  {application.check?.removed.length ? (
                    <section className="mt-5">
                      <h3 className="font-semibold">{t("applications.removedClaims")}</h3>
                      <ul className="mt-2 space-y-3">
                        {application.check.removed.map((removed, index) => (
                          <li key={index}>
                            <del>{removed.text}</del>
                            <p className="text-sm text-ink-3">
                              {i18n.tCode("applications.removedReason", removed.reason) ?? t("applications.removedReason.fallback")}
                            </p>
                          </li>
                        ))}
                      </ul>
                    </section>
                  ) : null}
                  <Dialog.Close asChild>
                    <Button variant="secondary" className="mt-6">
                      {t("applications.cancel")}
                    </Button>
                  </Dialog.Close>
                </Dialog.Content>
              </Dialog.Portal>
            </Dialog.Root>
          )}
        </div>
      </div>
      {!!materials?.answers.length && (
        <div className="flex gap-3">
          <span aria-hidden="true" className="flex size-7 shrink-0 items-center justify-center rounded-full bg-lime">
            <Icon name="check" size={15} />
          </span>
          <div>
            <p className="font-semibold">{t("applications.answersUsed", { count: materials.answers.length })}</p>
            <p className="mt-1 text-sm text-ink-3">
              {materials.answers
                .slice(0, 2)
                .map((item) => item.question)
                .join(" · ")}
              {materials.answers.length > 2 && ` · ${t("applications.answersMore", { count: materials.answers.length - 2 })}`}
            </p>
          </div>
        </div>
      )}
      <EmployerQuestions application={application} company={company} />
      {!!application.needsCandidate?.length && (
        <div className="rounded-panel bg-apricot-soft p-5">
          <h3 className="font-semibold text-apricot-ink">{t("applications.checkBefore")}</h3>
          <ul className="mt-2 space-y-2 text-sm">
            {application.needsCandidate.map((code) => (
              <li key={code}>{i18n.tCode("applications.needs", code) ?? t("applications.needs.channel_unavailable")}</li>
            ))}
          </ul>
        </div>
      )}
      {suggested && !hideQuestion && (
        <div className="rounded-panel bg-apricot-soft p-5">
          <p className="text-sm font-semibold text-apricot-ink">{t("applications.onlyYou")}</p>
          <h3 className="mt-2 text-xl font-semibold">{suggested.question}</h3>
          {answerSaved ? (
            <div className="mt-4">
              {materials?.editedByCandidate ? (
                <p>{t("applications.savedNext")}</p>
              ) : (
                <>
                  <p>{t("applications.savedAdd")}</p>
                  <Button className="mt-3" busy={regenerate.isPending} onClick={onRegenerate}>
                    {t("applications.addIt")}
                  </Button>
                </>
              )}
            </div>
          ) : (
            <>
              <textarea
                aria-label={t("applications.answer")}
                className="mt-4 w-full rounded-panel bg-surface p-3"
                rows={2}
                value={answer}
                onChange={(event) => setAnswer(event.target.value)}
              />
              <Button
                className="mt-3"
                disabled={!answer.trim()}
                busy={saveAnswer.isPending}
                onClick={() =>
                  saveAnswer.mutate(
                    { key: suggested.key, question: suggested.question, answer: answer.trim() },
                    {
                      onSuccess: () => {
                        setSavedSuggestion(suggested);
                        setAnswerSaved(true);
                      },
                    },
                  )
                }
              >
                {t("applications.saveAnswer")}
              </Button>
            </>
          )}
          <Button variant="quiet" className="mt-2" onClick={() => setHideQuestion(true)}>
            {t("applications.askLater")}
          </Button>
          {(saveAnswer.error || regenerate.error) && (
            <p role="alert" className="mt-2 text-sm text-danger">
              {errorMessage(i18n, saveAnswer.error ?? regenerate.error)}
            </p>
          )}
        </div>
      )}
      <div className="space-y-3">
        {mode === "assistant" ? (
          <>
            <div className="hidden lg:block">{sendButton}</div>
            <p className="text-sm leading-relaxed text-ink-3">
              {t("applications.sendHint", { minutes: assistant.data?.limits.undoMinutes ?? 0 })}
            </p>
            {application.channel === "platform" && (
              <p className="text-sm leading-relaxed text-ink-2">
                {company
                  ? t("applications.platform.receives", { company, app: config.appName })
                  : t("applications.platform.receivesPlain", { app: config.appName })}{" "}
                {/* legal/in-product-notices.md §2: the employer's assistant reads this CV (HIRING_PLAN.md H3). */}
                {company ? t("applications.platform.alsoSees", { company }) : t("applications.platform.alsoSeesPlain")}
              </p>
            )}
            {assistant.data?.testMode && (
              <p className="rounded-panel bg-apricot-soft p-3 text-sm text-apricot-ink">{t("applications.testMode")}</p>
            )}
            {isApiError(approve.error) && approve.error.code === "paused" && (
              <Button variant="secondary" busy={resume.isPending} onClick={() => resume.mutate(false)}>
                {t("assistant.resume")}
              </Button>
            )}
          </>
        ) : (
          !application.profileChanged && <SendYourself application={application} busy={sent.isPending} onSent={onSent} hideActionOnPhone />
        )}
        {(approve.error || sent.error || withdraw.error || regenerate.error || resume.error) && (
          <p role="alert" className="text-sm text-danger">
            {errorMessage(i18n, approve.error ?? sent.error ?? withdraw.error ?? regenerate.error ?? resume.error)}
          </p>
        )}
        <CvLanguageControl value={language} onChange={setLanguage} disabled={regenerate.isPending} />
        <div className="flex flex-wrap gap-3">
          <Button variant="quiet" onClick={() => setWithdrawOpen(true)}>
            {t("applications.dontSend")}
          </Button>
          <Button variant="quiet" onClick={() => (materials?.editedByCandidate ? setRegenerateOpen(true) : onRegenerate())}>
            {t("applications.writeAgain")}
          </Button>
        </div>
      </div>
      <div
        data-send-footer
        className="fixed right-0 bottom-[calc(4rem+max(0.75rem,var(--safe-bottom)))] left-0 z-20 bg-canvas/95 p-3 shadow-soft backdrop-blur-sm lg:hidden"
      >
        {sendButton}
      </div>
      <AlertDialog.Root open={withdrawOpen} onOpenChange={setWithdrawOpen}>
        <AlertDialog.Portal>
          <AlertDialog.Overlay className="fixed inset-0 z-40 bg-ink/60" />
          <AlertDialog.Content className="fixed top-1/2 left-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-card bg-surface p-7 shadow-menu">
            <AlertDialog.Title className="text-xl font-semibold">{t("applications.dontSendTitle")}</AlertDialog.Title>
            <AlertDialog.Description className="mt-2 text-ink-2">{t("applications.dontSendBody")}</AlertDialog.Description>
            <div className="mt-6 flex gap-2">
              <AlertDialog.Cancel asChild>
                <Button variant="secondary">{t("applications.cancel")}</Button>
              </AlertDialog.Cancel>
              <Button
                busy={withdraw.isPending}
                onClick={() =>
                  withdraw.mutate("withdrawn", {
                    onSuccess: () => {
                      setWithdrawOpen(false);
                      onAdvance(t("applications.withdrew"));
                    },
                  })
                }
              >
                {t("applications.dontSend")}
              </Button>
            </div>
          </AlertDialog.Content>
        </AlertDialog.Portal>
      </AlertDialog.Root>
      <AlertDialog.Root open={regenerateOpen} onOpenChange={setRegenerateOpen}>
        <AlertDialog.Portal>
          <AlertDialog.Overlay className="fixed inset-0 z-40 bg-ink/60" />
          <AlertDialog.Content className="fixed top-1/2 left-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-card bg-surface p-7 shadow-menu">
            <AlertDialog.Title className="text-xl font-semibold">{t("applications.replaceEdits")}</AlertDialog.Title>
            <div className="mt-6 flex gap-2">
              <AlertDialog.Cancel asChild>
                <Button variant="secondary">{t("applications.cancel")}</Button>
              </AlertDialog.Cancel>
              <Button busy={regenerate.isPending} onClick={onRegenerate}>
                {t("applications.writeAgain")}
              </Button>
            </div>
          </AlertDialog.Content>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </aside>
  );
}
