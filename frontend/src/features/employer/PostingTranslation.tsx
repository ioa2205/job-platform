import { useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";
import { Button } from "@/components/Button";
import { ErrorState, Skeleton } from "@/components/States";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/errorMessage";
import { fieldClass } from "./CompanyForm";
import type { Posting } from "./postings";
import {
  originalText,
  translationForm,
  translationQueryOptions,
  useSaveTranslation,
  type TranslationEntry,
  type TranslationLanguage,
  type TranslationText,
} from "./reach";

const areaClass = cn(fieldClass, "h-auto py-3 leading-relaxed");
const LISTS = ["responsibilities", "requirements", "benefits"] as const;

/**
 * One language version of a live vacancy (HIRING_PLAN.md H10): "Machine translation" until the employer edits it,
 * each translated line under the original line it pairs with, and notes when it is out of date or replaced an edit.
 */
function LanguageForm({
  posting,
  language,
  entry,
  readOnly,
}: {
  posting: Posting;
  language: TranslationLanguage;
  entry: TranslationEntry | undefined;
  readOnly: boolean;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const id = useId();
  const original = originalText(posting.content);
  const [base, setBase] = useState(() => translationForm(entry, original));
  const [form, setForm] = useState(base);
  const save = useSaveTranslation(posting.companyId, posting.id);
  const dirty = JSON.stringify(form) !== JSON.stringify(base);
  const set = (patch: Partial<TranslationText>) => setForm((f) => ({ ...f, ...patch }));
  const setLine = (key: (typeof LISTS)[number], index: number, value: string) =>
    setForm((f) => ({ ...f, [key]: f[key].map((row, i) => (i === index ? value : row)) }));
  const submit = () =>
    save.mutate(
      { language, text: form },
      {
        onSuccess: (data) => {
          const next = translationForm(
            data.entries.find((e) => e.language === language),
            original,
          );
          setBase(next);
          setForm(next);
          announce(t("reach.translation.saved"));
        },
      },
    );
  const complete = form.title.trim() !== "" && LISTS.every((key) => form[key].every((row) => row.trim() !== ""));
  return (
    <div className="space-y-5">
      {entry && (
        <p className="flex flex-wrap items-center gap-2">
          <span
            className={cn(
              "rounded-full px-3 py-1 text-sm font-semibold",
              entry.source === "machine" ? "bg-canvas text-ink-2" : "bg-lime-soft text-lime-ink",
            )}
          >
            {t(entry.source === "machine" ? "reach.translation.machine" : "reach.translation.edited")}
          </span>
        </p>
      )}
      {entry?.outdated && (
        <p className="rounded-panel bg-apricot-soft px-4 py-3 text-[0.9375rem] text-apricot-ink">{t("reach.translation.outdated")}</p>
      )}
      {entry?.replacedEdit && !entry.outdated && (
        <p className="rounded-panel bg-apricot-soft px-4 py-3 text-[0.9375rem] text-apricot-ink">{t("reach.translation.replacedEdit")}</p>
      )}
      <fieldset disabled={readOnly} className="min-w-0 space-y-5">
        <div>
          <label htmlFor={`${id}-title`} className="block text-sm font-semibold">
            {t("reach.translation.title")}
          </label>
          <p className="mt-1 text-sm wrap-break-word text-ink-3">{t("reach.translation.originalLine", { text: original.title })}</p>
          <input
            id={`${id}-title`}
            value={form.title}
            maxLength={120}
            onChange={(e) => set({ title: e.target.value })}
            className={cn(fieldClass, "mt-2")}
          />
        </div>
        <div>
          <label htmlFor={`${id}-description`} className="block text-sm font-semibold">
            {t("reach.translation.description")}
          </label>
          <textarea
            id={`${id}-description`}
            value={form.description}
            rows={8}
            maxLength={8000}
            onChange={(e) => set({ description: e.target.value })}
            className={cn(areaClass, "mt-2")}
          />
        </div>
        {LISTS.map(
          (key) =>
            original[key].length > 0 && (
              <fieldset key={key} className="min-w-0">
                <legend className="text-sm font-semibold">{t(`reach.translation.${key}`)}</legend>
                <ol className="mt-2 space-y-3">
                  {original[key].map((line, index) => (
                    <li key={index}>
                      <label htmlFor={`${id}-${key}-${index}`} className="block text-sm wrap-break-word text-ink-3">
                        {t("reach.translation.originalLine", { text: line })}
                      </label>
                      <input
                        id={`${id}-${key}-${index}`}
                        value={form[key][index] ?? ""}
                        maxLength={300}
                        onChange={(e) => setLine(key, index, e.target.value)}
                        className={cn(fieldClass, "mt-1")}
                      />
                    </li>
                  ))}
                </ol>
              </fieldset>
            ),
        )}
      </fieldset>
      {save.error && (
        <p role="alert" className="text-[0.9375rem] text-danger">
          {errorMessage(i18n, save.error)}
        </p>
      )}
      {!readOnly && (
        <div className="flex flex-wrap gap-2">
          <Button busy={save.isPending} disabled={!dirty || !complete} onClick={submit}>
            {t("reach.translation.save")}
          </Button>
          {dirty && (
            <Button variant="secondary" onClick={() => setForm(base)}>
              {t("reach.translation.reset")}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

export function PostingTranslation({
  posting,
  language,
  readOnly,
}: {
  posting: Posting;
  language: TranslationLanguage;
  readOnly: boolean;
}) {
  const { t } = useI18n();
  const query = useQuery(translationQueryOptions(posting.companyId, posting.id));
  if (query.isPending) return <Skeleton className="h-64" />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const data = query.data;
  const entry = data.entries.find((e) => e.language === language);
  return (
    <section aria-label={t(`reach.translation.language.${language}`)} className="min-w-0 rounded-card bg-surface p-5 sm:p-7">
      <p className="mb-5 text-[0.9375rem] leading-relaxed text-ink-2">{t("reach.translation.lead")}</p>
      {!entry && (
        <p className="mb-5 rounded-panel bg-canvas px-4 py-3 text-[0.9375rem] text-ink-2">
          {data.aiAvailable ? t("reach.translation.pending") : t("reach.translation.aiOff")}
        </p>
      )}
      {readOnly && <p className="mb-5 rounded-panel bg-canvas px-4 py-3 text-[0.9375rem] text-ink-2">{t("reach.translation.readOnly")}</p>}
      {/* A new entry (the job finished, or a save) starts a fresh form. */}
      <LanguageForm
        key={`${language}:${entry?.translatedAt ?? "none"}`}
        posting={posting}
        language={language}
        entry={entry}
        readOnly={readOnly}
      />
    </section>
  );
}

export type TranslationTab = "original" | TranslationLanguage;

export function TranslationTabs({
  tabs,
  current,
  onChange,
}: {
  tabs: TranslationLanguage[];
  current: TranslationTab;
  onChange: (tab: TranslationTab) => void;
}) {
  const { t } = useI18n();
  const all: TranslationTab[] = ["original", ...tabs];
  return (
    <div
      role="tablist"
      aria-label={t("reach.translation.tabs")}
      className="inline-flex max-w-full flex-wrap gap-1 rounded-full bg-surface p-1"
    >
      {all.map((tab) => (
        <button
          key={tab}
          type="button"
          role="tab"
          aria-selected={current === tab}
          onClick={() => onChange(tab)}
          className={cn(
            "min-h-11 cursor-pointer rounded-full px-4 text-[0.9375rem] font-semibold transition-colors",
            current === tab ? "bg-ink text-canvas" : "text-ink-2 hover:text-ink",
          )}
        >
          {tab === "original" ? t("reach.translation.original") : t(`reach.translation.language.${tab}`)}
        </button>
      ))}
    </div>
  );
}
