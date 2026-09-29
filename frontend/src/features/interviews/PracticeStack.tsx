import { haptic } from "@/features/telegram/haptics";
import { useState, type FormEvent } from "react";
import type { Interview, PracticeFeedback } from "@/api/types";
import { Button } from "@/components/Button";
import { useI18n } from "@/i18n";
import { errorMessage } from "@/lib/errorMessage";
import { usePracticeInterview } from "./queries";

export function PracticeStack({ interview }: { interview: Interview }) {
  const i18n = useI18n();
  const { t } = i18n;
  const questions = interview.prep?.questions ?? [];
  const [index, setIndex] = useState(0);
  const [writing, setWriting] = useState(false);
  const [answer, setAnswer] = useState("");
  const [feedback, setFeedback] = useState<PracticeFeedback | null>(null);
  const practice = usePracticeInterview(interview.id);
  const current = questions[index % questions.length];
  if (interview.status === "cancelled") return null;
  if (!current)
    return (
      <section>
        <h2 className="mb-5 text-[0.9375rem] font-semibold text-ink-3">{t("interviews.practice.title")}</h2>
        <div className="rounded-card bg-surface p-6 text-ink-2 sm:p-8">{t("interviews.practice.none")}</div>
      </section>
    );
  const last = current.practice.at(-1);
  const shownFeedback = feedback ?? last?.feedback ?? null;
  const next = () => {
    if (questions.length > 1) haptic("selection");
    setIndex((n) => (n + 1) % questions.length);
    setWriting(false);
    setAnswer("");
    setFeedback(null);
    practice.reset();
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const clean = answer.trim();
    if (!clean) return;
    practice.mutate(
      { questionId: current.id, answer: clean },
      {
        onSuccess: (result) => {
          setFeedback(result.feedback);
          setWriting(false);
        },
      },
    );
  };
  return (
    <section>
      <div className="mb-5 flex items-baseline justify-between gap-3">
        <h2 className="text-[0.9375rem] font-semibold text-ink-3">{t("interviews.practice.title")}</h2>
        <p className="text-sm font-semibold">{t("interviews.practice.position", { n: index + 1, total: questions.length })}</p>
      </div>
      <div className="relative pt-12">
        {questions.length > 2 && (
          <div
            aria-hidden="true"
            className="absolute inset-x-6 top-0 h-16 -rotate-2 rounded-card bg-night-card px-5 py-3 text-sm text-lime"
          >
            <span className="line-clamp-1">
              {((index + 2) % questions.length) + 1} · {questions[(index + 2) % questions.length]?.question}
            </span>
          </div>
        )}
        {questions.length > 1 && (
          <div
            aria-hidden="true"
            className="absolute inset-x-3 top-6 h-16 rotate-1 rounded-card bg-lime px-5 py-3 text-sm font-medium text-lime-ink"
          >
            <span className="line-clamp-1">
              {((index + 1) % questions.length) + 1} · {questions[(index + 1) % questions.length]?.question}
            </span>
          </div>
        )}
        <div className="relative rounded-card bg-surface p-6 shadow-card sm:p-8">
          <div className="flex flex-wrap justify-between gap-2">
            <p className="text-sm font-semibold text-ink-3">{t("interviews.practice.likely")}</p>
            {last && (
              <p className="flex items-center gap-2 text-sm font-semibold text-lime-deep">
                <span aria-hidden="true" className="size-2 rounded-full bg-lime-deep" />
                {t("interviews.practice.done")} · {t("interviews.practice.score", { score: last.feedback.score })}
              </p>
            )}
          </div>
          <h3 className="mt-4 text-2xl leading-tight font-semibold sm:text-[1.75rem]">{current.question}</h3>
          <p className="mt-4 text-ink-2">{t("interviews.practice.why", { why: current.why })}</p>
          {current.outline.length > 0 && (
            <ul className="mt-5 space-y-2">
              {current.outline.map((point, i) => (
                <li key={i} className="flex gap-3">
                  <span aria-hidden="true" className="mt-2 size-2 shrink-0 rounded-full bg-lime-deep" />
                  {point.text}
                </li>
              ))}
            </ul>
          )}
          {writing && (
            <form onSubmit={submit} className="mt-6">
              <label className="sr-only" htmlFor={`practice-${current.id}`}>
                {t("interviews.practice.answer")}
              </label>
              <textarea
                id={`practice-${current.id}`}
                rows={8}
                maxLength={5000}
                minLength={1}
                required
                value={answer}
                onChange={(e) => setAnswer(e.target.value)}
                className="w-full resize-y rounded-panel bg-canvas p-4 outline-none focus-visible:shadow-[0_0_0_3px_var(--d09-lime)]"
              />
              <Button type="submit" className="mt-3" busy={practice.isPending}>
                {practice.isPending ? t("interviews.practice.reading") : t("interviews.practice.feedback")}
              </Button>
            </form>
          )}
          {shownFeedback && !writing && (
            <div className="mt-6 rounded-panel bg-canvas p-5">
              <div className="flex items-center gap-2">
                <div className="flex gap-1" aria-hidden="true">
                  {Array.from({ length: 5 }, (_, n) => (
                    <span key={n} className={`size-2.5 rounded-full ${n < shownFeedback.score ? "bg-lime-deep" : "bg-ink/10"}`} />
                  ))}
                </div>
                <span className="text-sm font-semibold">{t("interviews.practice.score", { score: shownFeedback.score })}</span>
              </div>
              {shownFeedback.strengths.length > 0 && (
                <div className="mt-4">
                  <h4 className="font-semibold">{t("interviews.practice.worked")}</h4>
                  <ul className="mt-2 space-y-1">
                    {shownFeedback.strengths.map((item, n) => (
                      <li key={n} className="flex gap-2">
                        <span className="text-lime-deep">✓</span>
                        {item}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {shownFeedback.improvements.length > 0 && (
                <div className="mt-4">
                  <h4 className="font-semibold">{t("interviews.practice.improve")}</h4>
                  <ul className="mt-2 space-y-1">
                    {shownFeedback.improvements.map((item, n) => (
                      <li key={n} className="flex gap-2">
                        <span className="text-apricot-deep">•</span>
                        {item}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {shownFeedback.suggestion && (
                <blockquote className="mt-4 rounded-panel bg-lime-soft p-4">{shownFeedback.suggestion}</blockquote>
              )}
            </div>
          )}
          <div className="mt-6 flex flex-wrap gap-2">
            {!writing && (
              <Button
                variant={shownFeedback ? "secondary" : "primary"}
                onClick={() => {
                  setWriting(true);
                  setFeedback(null);
                  if (!answer && last) setAnswer(last.answer);
                }}
              >
                {shownFeedback ? t("interviews.practice.again") : t("interviews.practice.write")}
              </Button>
            )}
            <Button variant="quiet" onClick={next}>
              {index === questions.length - 1 ? t("interviews.practice.first") : t("interviews.practice.next")}
            </Button>
          </div>
          {practice.error && (
            <p role="alert" className="mt-3 text-sm text-danger">
              {errorMessage(i18n, practice.error)}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
