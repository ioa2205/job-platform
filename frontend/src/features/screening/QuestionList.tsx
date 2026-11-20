import { useId } from "react";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/cn";
import { questionLabel, type ShownQuestion } from "./questions";

/**
 * The employer's questions as candidates read them (HIRING_PLAN.md H9): on the job page, the public vacancy page and
 * the editor's preview. Numbered, with the kind of answer each one takes. Nothing at all without questions.
 */
export function QuestionList({
  questions,
  title,
  lead,
  heading = "h2",
  className,
}: {
  questions: readonly ShownQuestion[];
  title: string;
  lead?: string;
  heading?: "h2" | "h3";
  className?: string;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const id = useId();
  if (!questions.length) return null;
  const Heading = heading;
  return (
    <section aria-labelledby={id} className={cn("min-w-0", className)} data-testid="screening-questions">
      <Heading id={id} className={heading === "h2" ? "text-xl font-semibold" : "font-semibold"}>
        {title}
      </Heading>
      {lead && <p className="mt-1 text-[0.9375rem] leading-relaxed text-ink-2">{lead}</p>}
      <ol className="mt-3 space-y-2">
        {questions.map((q, index) => (
          <li key={`${index}-${q.key ?? q.text ?? ""}`} className="flex min-w-0 gap-3 rounded-panel bg-canvas px-4 py-3">
            <span aria-hidden="true" className="font-semibold text-ink-3 tabular-nums">
              {index + 1}.
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold wrap-break-word">{questionLabel(q, i18n)}</span>
              <span className="mt-0.5 block text-sm text-ink-3">
                {t(q.type === "yes_no" ? "screening.type.yes_no" : "screening.type.text")}
              </span>
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
