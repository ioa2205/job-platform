import { useId, useState, type FormEvent, type ReactNode } from "react";
import type { Fact } from "@/api/types";
import { Button } from "@/components/Button";
import { fieldClass, FieldError } from "@/features/auth/parts";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/errorMessage";
import { descriptionOf, jobOf, jobText, periodOf, type Job } from "./facts";
import { AddChip, Chip } from "./parts";
import { useAddFact, useEditFact } from "./queries";

export function Card({ title, children, className }: { title?: string; children: ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-card bg-surface p-6 sm:p-8", className)}>
      {title && <h2 className="mb-4 text-sm font-semibold text-ink-3">{title}</h2>}
      {children}
    </section>
  );
}

function RowActions({ name, onEdit, onRemove, busy }: { name: string; onEdit?: () => void; onRemove: () => void; busy: boolean }) {
  const { t } = useI18n();
  return (
    <div className="flex shrink-0 items-center gap-1">
      {onEdit && (
        <Button variant="quiet" size="sm" onClick={onEdit} aria-label={t("onboarding.facts.editLabel", { name })}>
          {t("onboarding.facts.edit")}
        </Button>
      )}
      <Button variant="quiet" size="sm" busy={busy} onClick={onRemove} aria-label={t("onboarding.facts.removeLabel", { name })}>
        {t("onboarding.facts.remove")}
      </Button>
    </div>
  );
}

function useRemove(name: string) {
  const i18n = useI18n();
  const edit = useEditFact();
  const remove = (id: string) =>
    edit.mutate(
      { id, status: "rejected" },
      {
        onSuccess: () => announce(i18n.t("onboarding.facts.removed", { name })),
        onError: (error) => announce(errorMessage(i18n, error)),
      },
    );
  return { remove, busy: edit.isPending };
}

/** One job: role, then company and years. Edit opens the fields in place. */
export function JobRow({
  fact,
  source,
  startEditing = false,
  onAdded,
}: {
  fact?: Fact;
  source?: ReactNode;
  startEditing?: boolean;
  onAdded?: () => void;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const job = fact ? jobOf(fact) : { title: "", company: null, start: null, end: null, current: false };
  const [editing, setEditing] = useState(startEditing || !fact);
  const { remove, busy } = useRemove(job.title);
  const edit = useEditFact();
  const add = useAddFact();
  const [draft, setDraft] = useState<Job>(job);
  const [description, setDescription] = useState(fact ? descriptionOf(fact) : "");
  const id = useId();

  const save = (event: FormEvent) => {
    event.preventDefault();
    if (!draft.title.trim()) return;
    const next = { ...draft, title: draft.title.trim(), company: draft.company?.trim() || null };
    const detail = description.trim() || null;
    const data = {
      ...fact?.data,
      ...next,
      end: next.current ? null : next.end,
      description: detail,
      ...(Array.isArray(fact?.data.bullets) ? { bullets: [] } : {}),
    };
    if (fact) edit.mutate({ id: fact.id, text: jobText(next, detail), data }, { onSuccess: () => setEditing(false) });
    else add.mutate({ kind: "experience", text: jobText(next, detail), data }, { onSuccess: onAdded });
  };

  if (editing) {
    const set = (patch: Partial<Job>) => setDraft((current) => ({ ...current, ...patch }));
    const small = "text-sm font-semibold text-ink-2";
    return (
      <form onSubmit={save} className="-mx-2 flex animate-fade-in flex-col gap-4 rounded-panel bg-canvas p-4 sm:mx-0 sm:p-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-2">
            <span className={small}>{t("onboarding.facts.jobTitle")}</span>
            <input
              className={cn(fieldClass, "h-12")}
              value={draft.title}
              maxLength={200}
              required
              onChange={(e) => set({ title: e.target.value })}
            />
          </label>
          <label className="flex flex-col gap-2">
            <span className={small}>{t("onboarding.facts.company")}</span>
            <input
              className={cn(fieldClass, "h-12")}
              value={draft.company ?? ""}
              maxLength={200}
              onChange={(e) => set({ company: e.target.value })}
            />
          </label>
          <label className="flex flex-col gap-2">
            <span className={small}>{t("onboarding.facts.from")}</span>
            <input
              className={cn(fieldClass, "h-12")}
              inputMode="numeric"
              placeholder="2022"
              value={draft.start ?? ""}
              maxLength={7}
              onChange={(e) => set({ start: e.target.value.trim() || null })}
            />
          </label>
          <label className="flex flex-col gap-2">
            <span className={small}>{t("onboarding.facts.to")}</span>
            <input
              className={cn(fieldClass, "h-12 disabled:opacity-50")}
              inputMode="numeric"
              placeholder="2024"
              disabled={draft.current}
              value={draft.current ? "" : (draft.end ?? "")}
              maxLength={7}
              onChange={(e) => set({ end: e.target.value.trim() || null })}
            />
          </label>
        </div>
        <label htmlFor={`${id}-current`} className="flex min-h-11 cursor-pointer items-center gap-3 text-[0.9375rem] font-medium">
          <input
            id={`${id}-current`}
            type="checkbox"
            checked={draft.current}
            onChange={(e) => set({ current: e.target.checked })}
            className="size-5 accent-[var(--d09-ink)]"
          />
          {t("onboarding.facts.current")}
        </label>
        <label className="flex flex-col gap-2">
          <span className={small}>{t("personal.responsibilities")}</span>
          <textarea
            rows={4}
            maxLength={3000}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            className={cn(fieldClass, "h-auto rounded-panel py-3")}
          />
          <span className="text-sm leading-relaxed text-ink-3">{t("personal.responsibilitiesHelp")}</span>
        </label>
        {(edit.isError || add.isError) && <FieldError id={`${id}-error`}>{errorMessage(i18n, edit.error ?? add.error)}</FieldError>}
        <div className="flex gap-2">
          <Button type="submit" busy={edit.isPending || add.isPending}>
            {t("onboarding.facts.save")}
          </Button>
          <Button
            variant="quiet"
            onClick={() => {
              setDraft(job);
              setDescription(fact ? descriptionOf(fact) : "");
              setEditing(false);
              onAdded?.();
            }}
          >
            {t("onboarding.facts.cancel")}
          </Button>
        </div>
      </form>
    );
  }

  const period = periodOf(job, t("onboarding.facts.now"));
  return (
    <div className="flex flex-col items-start gap-3 py-3 sm:flex-row sm:justify-between sm:gap-4">
      <div className="min-w-0">
        <p className="text-[1.0625rem] font-semibold text-ink">{job.title}</p>
        <p className="mt-0.5 text-[0.9375rem] text-ink-3">{[job.company, period].filter(Boolean).join(" · ")}</p>
        {fact && descriptionOf(fact) && (
          <p className="mt-2 line-clamp-3 text-sm leading-relaxed whitespace-pre-line text-ink-2">{descriptionOf(fact)}</p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {source}
        <RowActions name={job.title} onEdit={() => setEditing(true)} onRemove={() => fact && remove(fact.id)} busy={busy} />
      </div>
    </div>
  );
}

export function ExperienceCard({ facts }: { facts: Fact[] }) {
  const { t } = useI18n();
  return (
    <Card title={t("onboarding.facts.experience")}>
      <div className="-my-3">
        {facts.map((fact) => (
          <JobRow key={fact.id} fact={fact} />
        ))}
      </div>
    </Card>
  );
}

/** Skills or languages as chips: remove what's wrong, add what's missing. */
export function ChipCard({
  title,
  facts,
  label,
  addLabel,
  onAdd,
}: {
  title: string;
  facts: Fact[];
  label: (fact: Fact) => string;
  addLabel: string;
  onAdd: (value: string) => void;
}) {
  const { t } = useI18n();
  const edit = useEditFact();
  return (
    <Card title={title}>
      <div className="flex flex-wrap gap-2">
        {facts.map((fact) => (
          <Chip
            key={fact.id}
            tone="plain"
            removeLabel={t("onboarding.facts.removeLabel", { name: label(fact) })}
            onRemove={() =>
              edit.mutate(
                { id: fact.id, status: "rejected" },
                { onSuccess: () => announce(t("onboarding.facts.removed", { name: label(fact) })) },
              )
            }
          >
            {label(fact)}
          </Chip>
        ))}
        <AddChip label={addLabel} placeholder={addLabel} onAdd={onAdd} />
      </div>
    </Card>
  );
}

const KIND_KEYS = {
  project: "project",
  volunteering: "volunteering",
  headline: "headline",
  summary: "summary",
  location: "location",
  education: "education",
  certificate: "certificate",
  achievement: "achievement",
  contact: "contact",
  other: "misc",
} as const;

export function OtherRow({ fact, source, startEditing = false }: { fact: Fact; source?: ReactNode; startEditing?: boolean }) {
  const i18n = useI18n();
  const { t } = i18n;
  const [editing, setEditing] = useState(startEditing);
  const [text, setText] = useState(fact.text);
  const edit = useEditFact();
  const kind = fact.kind in KIND_KEYS ? KIND_KEYS[fact.kind as keyof typeof KIND_KEYS] : "misc";
  const years = typeof fact.data.totalYears === "number" ? fact.data.totalYears : null;
  const shown = fact.text.trim() || (years !== null ? t("onboarding.facts.years", { count: years }) : "");
  const { remove, busy } = useRemove(shown.slice(0, 40));

  if (editing) {
    return (
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (text.trim())
            edit.mutate(
              {
                id: fact.id,
                text: text.trim(),
                data: fact.kind === "location" ? { ...fact.data, city: text.trim() } : { ...fact.data, textOnly: true },
              },
              { onSuccess: () => setEditing(false) },
            );
        }}
        className="flex animate-fade-in flex-col gap-3 py-3"
      >
        <label className="text-sm font-semibold text-ink-3" htmlFor={`fact-${fact.id}-text`}>
          {t(`onboarding.facts.kinds.${kind}`)}
        </label>
        <textarea
          id={`fact-${fact.id}-text`}
          rows={3}
          value={text}
          maxLength={2000}
          onChange={(event) => setText(event.target.value)}
          className="w-full resize-y rounded-panel bg-canvas px-4 py-3 text-base text-ink outline-none focus-visible:shadow-[0_0_0_3px_var(--d09-lime)]"
        />
        {edit.isError && <FieldError id={`fact-${fact.id}-error`}>{errorMessage(i18n, edit.error)}</FieldError>}
        <div className="flex gap-2">
          <Button type="submit" busy={edit.isPending}>
            {t("onboarding.facts.save")}
          </Button>
          <Button variant="quiet" onClick={() => setEditing(false)}>
            {t("onboarding.facts.cancel")}
          </Button>
        </div>
      </form>
    );
  }
  return (
    <div className="flex flex-col items-start gap-3 py-3 sm:flex-row sm:justify-between sm:gap-4">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-ink-3">{t(`onboarding.facts.kinds.${kind}`)}</p>
        <p className="mt-1 line-clamp-3 text-[0.9375rem] leading-relaxed whitespace-pre-line text-ink">{shown}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {source}
        <RowActions
          name={shown.slice(0, 40)}
          onEdit={fact.text.trim() ? () => setEditing(true) : undefined}
          onRemove={() => remove(fact.id)}
          busy={busy}
        />
      </div>
    </div>
  );
}

export function OtherCard({ facts }: { facts: Fact[] }) {
  const { t } = useI18n();
  return (
    <Card title={t("onboarding.facts.more")}>
      <div className="-my-3">
        {facts.map((fact) => (
          <OtherRow key={fact.id} fact={fact} />
        ))}
      </div>
    </Card>
  );
}

/** "2 things I couldn't find": one question at a time, in apricot because it needs the candidate. */
export function MissingCard({ questions }: { questions: string[] }) {
  const i18n = useI18n();
  const { t } = i18n;
  const [index, setIndex] = useState(0);
  const [answer, setAnswer] = useState("");
  const add = useAddFact();
  const id = useId();
  const question = questions[index];
  if (!question) return null;

  const next = () => {
    setAnswer("");
    setIndex((current) => current + 1);
  };
  const save = (event: FormEvent) => {
    event.preventDefault();
    const text = answer.trim();
    if (!text) return;
    add.mutate({ kind: "other", text, data: { question } }, { onSuccess: next });
  };

  return (
    <section aria-labelledby={`${id}-q`} className="rounded-card bg-apricot-soft p-6 sm:p-8">
      <div className="flex items-baseline justify-between gap-4 text-sm font-semibold text-apricot-ink">
        <p>{t("onboarding.facts.missing", { count: questions.length })}</p>
        <p className="tabular-nums">{t("onboarding.facts.missingOf", { n: index + 1, total: questions.length })}</p>
      </div>
      <form key={index} onSubmit={save} className="animate-fade-in">
        <label id={`${id}-q`} htmlFor={`${id}-a`} className="mt-2 block text-lg font-semibold text-ink sm:text-xl">
          {question}
        </label>
        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
          <input
            id={`${id}-a`}
            value={answer}
            maxLength={1000}
            placeholder={t("onboarding.facts.answer")}
            onChange={(event) => setAnswer(event.target.value)}
            className={cn(fieldClass, "sm:flex-1")}
          />
          <div className="flex items-center gap-2">
            <Button type="submit" size="lg" busy={add.isPending} disabled={!answer.trim()}>
              {t("onboarding.facts.save")}
            </Button>
            <Button variant="quiet" size="lg" className="text-apricot-ink hover:text-ink" onClick={next}>
              {t("onboarding.facts.skip")}
            </Button>
          </div>
        </div>
        {add.isError && (
          <div className="mt-3">
            <FieldError id={`${id}-error`}>{errorMessage(i18n, add.error)}</FieldError>
          </div>
        )}
      </form>
    </section>
  );
}
