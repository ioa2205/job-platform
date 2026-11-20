import { useId, useRef } from "react";
import { Button } from "@/components/Button";
import { Icon } from "@/components/Icon";
import { QuestionList } from "@/features/screening/QuestionList";
import { answeredNo, answerLabel, questionLabel, STANDARD_KEYS, type StandardKey } from "@/features/screening/questions";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { cn } from "@/lib/cn";
import { fieldClass } from "./CompanyForm";
import { MAX_QUESTIONS, QUESTION_CHARS, questionProblem, questionsOf, type QuestionRow } from "./posting-form";

const selectClass = cn(fieldClass, "cursor-pointer appearance-none");
// Like a secondary button, but the label wraps on a phone instead of widening the page.
const addClass =
  "inline-flex min-h-11 max-w-full cursor-pointer items-center gap-2.5 rounded-full bg-canvas px-5 py-2 text-left text-[0.9375rem] font-semibold text-ink hover:bg-lime-soft";

/**
 * The editor's "Questions (optional)" section (HIRING_PLAN.md H9): common questions as chips, the employer's own
 * yes/no or written questions, and a preview of what candidates see. At most three; a yes/no question can be one
 * where only a yes fits, which adds it to the applicant checklist.
 */
export function QuestionsEditor({
  rows,
  onChange,
  readOnly,
}: {
  rows: QuestionRow[];
  onChange: (rows: QuestionRow[]) => void;
  readOnly: boolean;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const id = useId();
  const focusAt = useRef<number | null>(null);
  const full = rows.length >= MAX_QUESTIONS;
  const has = (key: StandardKey) => rows.some((r) => r.type === "standard" && r.key === key);
  const toggle = (key: StandardKey) => {
    if (has(key)) {
      onChange(rows.filter((r) => !(r.type === "standard" && r.key === key)));
      announce(t("screening.editor.removed"));
    } else if (!full) {
      onChange([...rows, { type: "standard", key }]);
      announce(t("screening.editor.added"));
    }
  };
  const add = (type: "yes_no" | "text") => {
    if (full) return;
    focusAt.current = rows.length;
    onChange([...rows, { type, text: "", mustBeYes: false }]);
  };
  const patch = (index: number, next: Partial<{ type: "yes_no" | "text"; text: string; mustBeYes: boolean }>) =>
    onChange(rows.map((r, i) => (i === index && r.type !== "standard" ? { ...r, ...next } : r)));
  const remove = (index: number) => {
    onChange(rows.filter((_, i) => i !== index));
    announce(t("screening.editor.removed"));
  };
  const sent = questionsOf(rows);
  return (
    <section aria-labelledby={`${id}-title`} className="min-w-0 rounded-card bg-surface p-5 sm:p-7" data-testid="questions-editor">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id={`${id}-title`} className="text-lg font-semibold">
          {t("screening.editor.title")}
        </h2>
        <span className="text-sm text-ink-3 tabular-nums">{t("screening.editor.count", { count: rows.length })}</span>
      </div>
      <p className="mt-2 text-[0.9375rem] leading-relaxed text-ink-2">{t("screening.editor.lead")}</p>

      <p id={`${id}-common`} className="mt-5 text-sm font-semibold">
        {t("screening.editor.common")}
      </p>
      <div role="group" aria-labelledby={`${id}-common`} className="mt-2 flex flex-wrap gap-2">
        {STANDARD_KEYS.map((key) => {
          const on = has(key);
          return (
            <button
              key={key}
              type="button"
              aria-pressed={on}
              disabled={readOnly || (!on && full)}
              onClick={() => toggle(key)}
              className={cn(
                "inline-flex min-h-11 max-w-full cursor-pointer items-center gap-1.5 rounded-full px-4 py-2 text-left text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50",
                on ? "bg-lime text-ink" : "bg-canvas text-ink-2 hover:bg-lime-soft",
              )}
            >
              <Icon name={on ? "check" : "plus"} size={14} aria-hidden="true" className="shrink-0" />
              <span className="min-w-0 wrap-break-word">{t(`screening.standard.${key}`)}</span>
            </button>
          );
        })}
      </div>

      {rows.length > 0 && (
        <ol className="mt-5 space-y-3">
          {rows.map((row, index) => {
            const n = index + 1;
            if (row.type === "standard")
              return (
                <li key={`standard-${row.key}`} className="flex min-w-0 items-center gap-3 rounded-panel bg-canvas px-4 py-2">
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold wrap-break-word">{t(`screening.standard.${row.key}`)}</span>
                    <span className="block text-sm text-ink-3">{t("screening.type.text")}</span>
                  </span>
                  {!readOnly && (
                    <Button variant="quiet" aria-label={t("screening.editor.remove", { n })} onClick={() => remove(index)}>
                      <Icon name="close" />
                    </Button>
                  )}
                </li>
              );
            const problem = questionProblem(rows, index);
            const inputId = `${id}-q${index}`;
            return (
              <li key={row.id ?? `new-${index}`} className="min-w-0 space-y-2 rounded-panel bg-canvas p-4">
                <label htmlFor={inputId} className="block text-sm font-semibold">
                  {t("screening.editor.questionLabel", { n })}
                </label>
                <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_11rem_auto]">
                  <input
                    id={inputId}
                    ref={(el) => {
                      if (el && focusAt.current === index) {
                        focusAt.current = null;
                        el.focus();
                      }
                    }}
                    value={row.text}
                    maxLength={QUESTION_CHARS}
                    aria-invalid={problem !== null}
                    aria-describedby={problem ? `${inputId}-problem` : undefined}
                    onChange={(e) => patch(index, { text: e.target.value })}
                    className={cn(fieldClass, "bg-surface aria-invalid:shadow-[0_0_0_2px_var(--d09-apricot)]")}
                  />
                  <select
                    aria-label={t("screening.editor.typeLabel", { n })}
                    value={row.type}
                    onChange={(e) => patch(index, { type: e.target.value as "yes_no" | "text" })}
                    className={cn(selectClass, "bg-surface")}
                  >
                    <option value="yes_no">{t("screening.type.yes_no")}</option>
                    <option value="text">{t("screening.type.text")}</option>
                  </select>
                  {!readOnly && (
                    <Button variant="quiet" aria-label={t("screening.editor.remove", { n })} onClick={() => remove(index)}>
                      <Icon name="close" />
                    </Button>
                  )}
                </div>
                {problem && (
                  <p id={`${inputId}-problem`} className="text-sm text-apricot-ink">
                    {t(`screening.editor.${problem}`)}
                  </p>
                )}
                {row.type === "yes_no" && (
                  <div className="flex min-h-11 items-start gap-3 pt-1">
                    <input
                      id={`${inputId}-yes`}
                      type="checkbox"
                      checked={row.mustBeYes}
                      onChange={(e) => patch(index, { mustBeYes: e.target.checked })}
                      aria-describedby={`${inputId}-must`}
                      className="mt-0.5 size-5 shrink-0 cursor-pointer accent-ink"
                    />
                    <div className="min-w-0">
                      <label htmlFor={`${inputId}-yes`} className="block cursor-pointer text-[0.9375rem] font-semibold">
                        {t("screening.editor.mustBeYes")}
                      </label>
                      <p id={`${inputId}-must`} className="text-[0.8125rem] leading-relaxed text-ink-3">
                        {t("screening.editor.mustBeYesHelp")}
                      </p>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}

      {!readOnly &&
        (full ? (
          <p className="mt-4 text-sm text-ink-3">{t("screening.editor.full")}</p>
        ) : (
          <div className="mt-4">
            <p className="text-sm font-semibold">{t("screening.editor.own")}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" className={addClass} onClick={() => add("yes_no")}>
                <Icon name="plus" className="shrink-0" />
                {t("screening.editor.addYesNo")}
              </button>
              <button type="button" className={addClass} onClick={() => add("text")}>
                <Icon name="plus" className="shrink-0" />
                {t("screening.editor.addText")}
              </button>
            </div>
          </div>
        ))}

      <div className="mt-6 border-t border-ink/10 pt-5">
        {sent.length ? (
          <QuestionList questions={sent} heading="h3" title={t("screening.editor.preview")} lead={t("screening.list.lead")} />
        ) : (
          <>
            <h3 className="text-sm font-semibold text-ink-3">{t("screening.editor.preview")}</h3>
            <p className="mt-1 text-[0.9375rem] text-ink-2">{t("screening.editor.previewEmpty")}</p>
          </>
        )}
      </div>
    </section>
  );
}

type Answer = { id: string; type: "standard" | "yes_no" | "text"; key: string | null; text: string; mustBeYes: boolean; answer: string };

/** An answer's tone: apricot for a no where only a yes fits, lime for a yes there, plain otherwise. */
const answerTone = (a: Answer) =>
  answeredNo(a)
    ? "bg-apricot-soft text-apricot-ink"
    : a.type === "yes_no" && a.mustBeYes
      ? "bg-lime-soft text-lime-ink"
      : "bg-canvas text-ink-2";

/** The applicant's page: every answer in full, with the question as the candidate read it (HIRING_PLAN.md H9). */
export function ScreeningAnswers({ answers }: { answers: readonly Answer[] }) {
  const i18n = useI18n();
  const { t } = i18n;
  const id = useId();
  if (!answers.length) return null;
  return (
    <section aria-labelledby={id} className="rounded-card bg-surface p-6" data-testid="screening-answers">
      <h2 id={id} className="text-xl font-semibold">
        {t("screening.inbox.title")}
      </h2>
      <dl className="mt-4 space-y-4">
        {answers.map((a) => (
          <div key={a.id} className="min-w-0">
            <dt className="text-sm font-semibold wrap-break-word text-ink-3">{questionLabel(a, i18n)}</dt>
            <dd className="mt-1">
              {a.type === "yes_no" ? (
                <span className={cn("inline-flex rounded-full px-3 py-1 text-sm font-semibold", answerTone(a))}>
                  {answerLabel(a, i18n)}
                </span>
              ) : (
                <span className="leading-relaxed wrap-break-word whitespace-pre-line">{a.answer}</span>
              )}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** A row in the applicant list: each answer in one short line (the server already shortens written ones). */
export function CompactAnswers({ answers }: { answers: readonly Answer[] }) {
  const i18n = useI18n();
  const { t } = i18n;
  if (!answers.length) return null;
  return (
    <ul className="flex min-w-0 flex-wrap gap-1.5" aria-label={t("screening.inbox.title")}>
      {answers.map((a) => {
        const yesNo = a.type === "yes_no";
        return (
          // A yes or no always stays visible and the question is cut; a written answer is cut after half the chip.
          <li
            key={a.id}
            title={t("screening.inbox.answered", { question: questionLabel(a, i18n), answer: answerLabel(a, i18n) })}
            className={cn("flex max-w-full min-w-0 rounded-full px-2.5 py-1 text-sm", answerTone(a))}
          >
            <span className={cn("truncate", !yesNo && "max-w-[50%] shrink-0")}>{questionLabel(a, i18n)}: </span>
            <span className={cn("pl-1", yesNo ? "shrink-0 font-semibold" : "min-w-0 truncate")}>{answerLabel(a, i18n)}</span>
          </li>
        );
      })}
    </ul>
  );
}
