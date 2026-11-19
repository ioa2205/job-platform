/**
 * The editor's writing-assistant parts (HIRING_PLAN.md H2): list editors whose suggested lines wait for Keep or
 * Remove, the "What I left out" note, the market pay hint and "What the assistant noticed". Everything the employer
 * or the model wrote is rendered as text.
 */
import { forwardRef, useId, useRef, type ReactNode } from "react";
import { Button } from "@/components/Button";
import { Icon } from "@/components/Icon";
import { formatSalary, salaryPeriod } from "@/features/jobs/format";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/errorMessage";
import { fieldClass } from "./CompanyForm";
import { amountOf, type PostingForm } from "./posting-form";
import { belowMarket, hintIn, suggestionText, usePayHint, type Check, type Suggestion } from "./writing";

const LIST_FIELDS: readonly string[] = ["responsibilities", "mustHaves", "niceToHaves"];

/** A "Suggested" tag: lime outline, so it reads as a note on the line, not a warning. */
function SuggestedTag() {
  const { t } = useI18n();
  return (
    <span className="inline-flex shrink-0 items-center rounded-full bg-lime-soft px-2.5 py-0.5 text-xs font-semibold text-lime-ink">
      {t("employer.writing.suggested.tag")}
    </span>
  );
}

type ListEditorProps = {
  label: string;
  help: string;
  rows: string[];
  onChange: (rows: string[]) => void;
  max: number;
  maxLength: number;
  addLabel: string;
  readOnly: boolean;
  /** Texts of this list's suggested lines (as saved). */
  suggested: ReadonlySet<string>;
  /** Keep a suggested line, or every one in the list when `text` is null. Absent when lines can't be decided here. */
  onKeep?: (text: string | null) => void;
  deciding?: boolean;
  warning?: string | null;
};

/** One input per line. Empty lines stay while typing and are dropped when saved. */
export function ListEditor(props: ListEditorProps) {
  const { t } = useI18n();
  const id = useId();
  const inputs = useRef<Array<HTMLInputElement | null>>([]);
  const { rows, onChange, suggested, readOnly } = props;
  const focusRow = (index: number) => window.requestAnimationFrame(() => inputs.current[index]?.focus());
  const add = () => {
    onChange([...rows, ""]);
    focusRow(rows.length);
  };
  const remove = (index: number) => {
    onChange(rows.filter((_, i) => i !== index));
    focusRow(Math.max(0, index - 1));
  };
  const suggestedRows = rows.filter((r) => suggested.has(r.trim()));
  return (
    <div className="min-w-0 sm:col-span-2" role="group" aria-labelledby={`${id}-label`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p id={`${id}-label`} className="text-sm font-semibold">
          {props.label}
        </p>
        {props.onKeep && suggestedRows.length > 1 && !readOnly && (
          <Button variant="quiet" busy={props.deciding} onClick={() => props.onKeep!(null)}>
            {t("employer.writing.suggested.keepAll")}
          </Button>
        )}
      </div>
      <p id={`${id}-help`} className="mt-1 text-[0.8125rem] leading-relaxed text-ink-3">
        {props.help}
      </p>
      {rows.length > 0 && (
        <ol className="mt-3 space-y-2">
          {rows.map((row, index) => {
            const isSuggested = suggested.has(row.trim());
            return (
              <li key={index} className={cn("min-w-0 rounded-panel", isSuggested && "bg-lime-soft/60 p-2")}>
                <div className="flex min-w-0 items-center gap-2">
                  <input
                    ref={(el) => {
                      inputs.current[index] = el;
                    }}
                    aria-label={t("employer.writing.form.line", { list: props.label, n: index + 1 })}
                    aria-describedby={`${id}-help`}
                    value={row}
                    maxLength={props.maxLength}
                    onChange={(e) => onChange(rows.map((r, i) => (i === index ? e.target.value : r)))}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.nativeEvent.isComposing && rows.length < props.max) {
                        e.preventDefault();
                        onChange([...rows.slice(0, index + 1), "", ...rows.slice(index + 1)]);
                        focusRow(index + 1);
                      }
                    }}
                    className={cn(fieldClass, "min-w-0 flex-1")}
                  />
                  {!readOnly && (
                    <Button
                      variant="quiet"
                      aria-label={t("employer.writing.form.removeLine", { n: index + 1 })}
                      onClick={() => remove(index)}
                    >
                      <Icon name="close" />
                    </Button>
                  )}
                </div>
                {isSuggested && (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <SuggestedTag />
                    {props.onKeep && !readOnly && (
                      <>
                        <Button
                          size="sm"
                          variant="secondary"
                          busy={props.deciding}
                          aria-label={t("employer.writing.suggested.keepLabel", { text: row.trim() })}
                          onClick={() => props.onKeep!(row.trim())}
                        >
                          {t("employer.writing.suggested.keep")}
                        </Button>
                        <Button
                          size="sm"
                          variant="quiet"
                          aria-label={t("employer.writing.suggested.removeLabel", { text: row.trim() })}
                          onClick={() => remove(index)}
                        >
                          {t("employer.writing.suggested.remove")}
                        </Button>
                      </>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}
      {props.warning && <p className="mt-2 text-[0.8125rem] leading-relaxed text-apricot-ink">{props.warning}</p>}
      {rows.length < props.max && !readOnly && (
        <Button variant="secondary" className="mt-3" onClick={add}>
          <Icon name="plus" />
          {props.addLabel}
        </Button>
      )}
    </div>
  );
}

/** "What I left out": shown once, at the top, until the employer has read it. */
export function LeftOutNote({ items, onDismiss, busy }: { items: Array<{ text: string }>; onDismiss: () => void; busy: boolean }) {
  const { t } = useI18n();
  const id = useId();
  if (!items.length) return null;
  return (
    <section aria-labelledby={id} className="rounded-card bg-apricot-soft p-5 sm:p-6">
      <h2 id={id} className="font-semibold text-apricot-ink">
        {t("employer.writing.leftOut.title")}
      </h2>
      <ul className="mt-2 space-y-2 text-[0.9375rem] leading-relaxed text-apricot-ink">
        {items.map((item) => (
          <li key={item.text} className="wrap-break-word">
            {t("employer.writing.leftOut.body", { text: item.text })}
          </li>
        ))}
      </ul>
      <Button variant="secondary" className="mt-4" busy={busy} onClick={onDismiss}>
        {t("employer.writing.leftOut.dismiss")}
      </Button>
    </section>
  );
}

/**
 * Under the pay fields: what similar vacancies pay, in the posting's currency and period. Nothing at all when there
 * isn't enough data (the API answers null), or when the figures can't be converted honestly.
 */
export function PayHint({ companyId, form }: { companyId: string; form: PostingForm }) {
  const i18n = useI18n();
  const { t } = i18n;
  const query = usePayHint(companyId, form.title, form.city);
  const hint = query.data?.hint;
  if (!hint || !query.data) return null;
  const shown = hintIn(hint, query.data.usdUzsRate, form.salaryCurrency, form.salaryPeriod);
  if (!shown) return null;
  const money = (min: number, max: number) =>
    formatSalary({ salaryMin: min, salaryMax: max, salaryCurrency: shown.currency, salaryPeriod: shown.period }, i18n)?.amount ?? "";
  const params = {
    city: form.city.trim(),
    range: money(shown.p25, shown.p75),
    median: money(shown.median, shown.median),
    period: salaryPeriod(shown.period, t) ?? "",
    count: hint.sample,
  };
  const low = !form.salaryNegotiable && belowMarket({ min: amountOf(form.salaryMin), max: amountOf(form.salaryMax) }, shown.p25);
  return (
    <div aria-live="polite" className="rounded-panel bg-canvas px-4 py-3 text-[0.9375rem] leading-relaxed sm:col-span-2">
      <p className="text-ink-2">{t(hint.scope === "city" ? "employer.writing.pay.city" : "employer.writing.pay.country", params)}</p>
      {low && <p className="mt-1 font-semibold text-apricot-ink">{t("employer.writing.pay.payMore")}</p>}
    </div>
  );
}

type PanelProps = {
  check: Check | null;
  /** Ids applied in this visit: hidden until the next check. */
  applied: ReadonlySet<string>;
  running: boolean;
  dismissing: boolean;
  error: unknown;
  readOnly: boolean;
  /** Apply is offered only while the form matches the checked version. */
  canApply: boolean;
  notice: string | null;
  onRun: () => void;
  onApply: (s: Suggestion) => void;
  onDismiss: (s: Suggestion) => void;
  extra?: ReactNode;
};

/** "What the assistant noticed": replaces "What I checked". Runs on request and before the first publish, never on load. */
export const AssistantPanel = forwardRef<HTMLHeadingElement, PanelProps>(function AssistantPanel(props, ref) {
  const i18n = useI18n();
  const { t } = i18n;
  const items = (props.check?.suggestions ?? []).filter((s) => !props.applied.has(s.id));
  return (
    <section aria-labelledby="assistant-title" className="rounded-card bg-surface p-5 sm:p-7">
      <h2 id="assistant-title" ref={ref} tabIndex={-1} className="text-sm font-semibold text-ink-3 outline-none">
        {t("employer.writing.check.title")}
      </h2>
      {props.notice && (
        <p role="status" className="mt-3 rounded-panel bg-apricot-soft px-4 py-3 text-[0.9375rem] leading-relaxed text-apricot-ink">
          {props.notice}
        </p>
      )}
      {props.running ? (
        <p aria-live="polite" className="mt-3 text-[0.9375rem] text-ink-2">
          {t("employer.writing.check.running")}
        </p>
      ) : !props.check ? (
        <p className="mt-3 text-[0.9375rem] leading-relaxed text-ink-2">{t("employer.writing.check.notYet")}</p>
      ) : items.length === 0 ? (
        <p className="mt-3 flex gap-2.5 text-[0.9375rem] text-lime-ink">
          <Icon name="check" size={18} className="mt-0.5 shrink-0" />
          {t("employer.writing.check.good")}
        </p>
      ) : (
        <>
          <p className="mt-2 text-[0.8125rem] leading-relaxed text-ink-3">{t("employer.writing.check.lead")}</p>
          <ul className="mt-4 space-y-3">
            {items.map((s) => {
              const text = suggestionText(i18n, s);
              const move = s.code === "soft_skill_must_have" && s.field === "mustHaves";
              // An empty rewrite of a list line removes the line; an empty title or description is never applied.
              const listLine = LIST_FIELDS.includes(s.field);
              const canApply = props.canApply && !props.readOnly && (move || (s.replacement != null && (s.replacement !== "" || listLine)));
              return (
                <li key={s.id} className="min-w-0 rounded-panel bg-canvas p-4">
                  <p className="flex items-center gap-2 text-xs font-semibold">
                    <span aria-hidden="true" className={cn("size-2 rounded-full", s.severity === "important" ? "bg-apricot" : "bg-lime")} />
                    <span className={s.severity === "important" ? "text-apricot-ink" : "text-lime-ink"}>
                      {t(s.severity === "important" ? "employer.writing.check.important" : "employer.writing.check.improve")}
                    </span>
                  </p>
                  <p className="mt-1.5 text-[0.9375rem] leading-relaxed wrap-break-word">{text}</p>
                  {s.replacement && !move && (
                    <p className="mt-1.5 line-clamp-4 text-[0.875rem] leading-relaxed wrap-break-word whitespace-pre-line text-ink-2">
                      {t("employer.writing.check.proposed", { text: s.replacement })}
                    </p>
                  )}
                  {!props.readOnly && (
                    <div className="mt-2.5 flex flex-wrap gap-2">
                      {canApply && (
                        <Button
                          size="sm"
                          variant="secondary"
                          aria-label={t("employer.writing.check.applyLabel", { what: text })}
                          onClick={() => props.onApply(s)}
                        >
                          {t(move ? "employer.writing.check.move" : "employer.writing.check.apply")}
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="quiet"
                        busy={props.dismissing}
                        aria-label={t("employer.writing.check.dismissLabel", { what: text })}
                        onClick={() => props.onDismiss(s)}
                      >
                        {t("employer.writing.check.dismiss")}
                      </Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
      {props.check && props.check.ai !== "done" && !props.running && (
        <p className="mt-4 text-[0.8125rem] leading-relaxed text-ink-3">{t("employer.writing.check.rulesOnly")}</p>
      )}
      {props.error != null && (
        <p role="alert" className="mt-3 text-[0.9375rem] text-danger">
          {errorMessage(i18n, props.error)}
        </p>
      )}
      {!props.readOnly && (
        <Button variant="secondary" className="mt-5" busy={props.running} onClick={props.onRun}>
          {t(props.check ? "employer.writing.check.again" : "employer.writing.check.run")}
        </Button>
      )}
      {props.extra}
    </section>
  );
});
