import { useId, useState } from "react";
import type { Application } from "@/api/types";
import { Button } from "@/components/Button";
import { Icon } from "@/components/Icon";
import { questionLabel, unanswered } from "@/features/screening/questions";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/errorMessage";
import { useAnswerQuestions } from "./queries";

type Question = NonNullable<NonNullable<Application["materials"]>["questions"]>[number];

const ANSWER_MAX = 1000;

function SaveBox({ checked, onChange }: { checked: boolean; onChange: (on: boolean) => void }) {
  const { t } = useI18n();
  return (
    <label className="inline-flex min-h-11 cursor-pointer items-center gap-2.5 text-sm text-ink-2">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="size-5 shrink-0 cursor-pointer accent-ink"
      />
      {t("screening.apply.save")}
    </label>
  );
}

function YesNo({ q, busy, onAnswer }: { q: Question; busy: boolean; onAnswer: (answer: "yes" | "no", save: boolean) => void }) {
  const i18n = useI18n();
  const { t } = i18n;
  const name = useId();
  const [save, setSave] = useState(false);
  return (
    <fieldset className="min-w-0">
      <legend className="font-semibold wrap-break-word">{questionLabel(q, i18n)}</legend>
      <div className="mt-2 flex flex-wrap gap-2">
        {(["yes", "no"] as const).map((value) => (
          <label
            key={value}
            className={cn(
              "inline-flex min-h-11 min-w-20 cursor-pointer items-center justify-center rounded-full px-5 font-semibold has-focus-visible:ring-2 has-focus-visible:ring-ink",
              q.answer === value ? "bg-ink text-white" : "bg-surface text-ink hover:bg-lime-soft",
              busy && "cursor-wait opacity-70",
            )}
          >
            <input
              type="radio"
              name={name}
              value={value}
              checked={q.answer === value}
              disabled={busy}
              onChange={() => onAnswer(value, save)}
              className="sr-only"
            />
            {t(`screening.${value}`)}
          </label>
        ))}
      </div>
      {q.fromSaved && <p className="mt-2 text-sm text-ink-3">{t("screening.apply.fromSaved")}</p>}
      <SaveBox
        checked={save}
        onChange={(on) => {
          setSave(on);
          // Turning it on after answering keeps the answer given.
          if (on && (q.answer === "yes" || q.answer === "no")) onAnswer(q.answer, true);
        }}
      />
    </fieldset>
  );
}

function Written({
  q,
  busy,
  onAnswer,
}: {
  q: Question;
  busy: boolean;
  onAnswer: (answer: string, save: boolean, done: () => void) => void;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const id = useId();
  const [editing, setEditing] = useState(q.answer === null);
  const [draft, setDraft] = useState(q.answer ?? "");
  const [save, setSave] = useState(false);
  const label = questionLabel(q, i18n);
  if (!editing && q.answer)
    return (
      <div className="min-w-0">
        <p className="font-semibold wrap-break-word">{label}</p>
        <p className="mt-1 leading-relaxed wrap-break-word whitespace-pre-line text-ink-2">{q.answer}</p>
        <div className="mt-1 flex flex-wrap items-center gap-x-3">
          {q.fromSaved && <span className="text-sm text-ink-3">{t("screening.apply.fromSaved")}</span>}
          <Button
            variant="quiet"
            className="px-0"
            aria-label={`${t("screening.apply.change")}: ${label}`}
            onClick={() => {
              setDraft(q.answer ?? "");
              setEditing(true);
            }}
          >
            {t("screening.apply.change")}
          </Button>
        </div>
      </div>
    );
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="block font-semibold wrap-break-word">
        {label}
      </label>
      <textarea
        id={id}
        rows={2}
        maxLength={ANSWER_MAX}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        className="mt-2 w-full rounded-panel bg-surface p-3 leading-relaxed"
      />
      <div className="mt-1 flex flex-wrap items-center gap-x-4">
        <Button disabled={!draft.trim()} busy={busy} onClick={() => onAnswer(draft.trim(), save, () => setEditing(false))}>
          {t("screening.apply.saveAnswer")}
        </Button>
        <SaveBox checked={save} onChange={setSave} />
      </div>
    </div>
  );
}

/**
 * The employer's questions in Review and send (HIRING_PLAN.md H9): filled in from saved answers, the rest answered
 * here. Apricot while one is missing (Send waits), lime once every one is answered.
 */
export function EmployerQuestions({ application, company }: { application: Application; company: string | null }) {
  const i18n = useI18n();
  const { t } = i18n;
  const answer = useAnswerQuestions(application.id);
  const questions = application.materials?.questions ?? [];
  if (!questions.length) return null;
  const missing = unanswered(questions).length;
  const send = (id: string, value: string, save: boolean, done?: () => void) =>
    answer.answer([{ id, answer: value, ...(save ? { save: true } : {}) }], () => {
      announce(t("screening.apply.saved"));
      done?.();
    });
  return (
    <section
      aria-labelledby="employer-questions"
      className={cn("rounded-panel p-5", missing ? "bg-apricot-soft" : "bg-lime-soft")}
      data-testid="employer-questions"
    >
      <h3 id="employer-questions" className="text-lg font-semibold">
        {t("screening.apply.title")}
      </h3>
      <p className="mt-1 text-sm leading-relaxed text-ink-2">
        {company
          ? t("screening.apply.lead", { company, count: questions.length })
          : t("screening.apply.leadPlain", { count: questions.length })}
      </p>
      <ol className="mt-4 space-y-5">
        {questions.map((q) => (
          <li key={q.id}>
            {q.type === "yes_no" ? (
              <YesNo q={q} busy={answer.isPending} onAnswer={(value, save) => send(q.id, value, save)} />
            ) : (
              <Written q={q} busy={answer.isPending} onAnswer={(value, save, done) => send(q.id, value, save, done)} />
            )}
          </li>
        ))}
      </ol>
      <p
        aria-live="polite"
        className={cn("mt-4 flex items-center gap-2 text-sm font-semibold", missing ? "text-apricot-ink" : "text-lime-ink")}
      >
        {!missing && <Icon name="check" size={15} aria-hidden="true" />}
        {missing ? t("screening.apply.missing", { count: missing }) : t("screening.apply.allAnswered")}
      </p>
      {answer.error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {errorMessage(i18n, answer.error)}
        </p>
      )}
    </section>
  );
}
