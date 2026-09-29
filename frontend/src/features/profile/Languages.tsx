import { useId, useState } from "react";
import type { Fact } from "@/api/types";
import { Button } from "@/components/Button";
import { Icon } from "@/components/Icon";
import { ConfirmAction } from "@/features/interviews/ConfirmAction";
import { languageLabel } from "@/features/onboarding/facts";
import { useAddFact, useEditFact } from "@/features/onboarding/queries";
import { useI18n } from "@/i18n";
import { errorMessage } from "@/lib/errorMessage";
import { announce } from "@/lib/announce";

export function Languages({ facts, adding, onAdd, onClose }: { facts: Fact[]; adding: boolean; onAdd: () => void; onClose: () => void }) {
  const i18n = useI18n();
  const { t } = i18n;
  const [editing, setEditing] = useState<string | null>(null);
  const remove = useEditFact();
  const label = (fact: Fact) =>
    fact.data.level === "native" && typeof fact.data.language === "string"
      ? `${fact.data.language} · ${t("personal.native")}`
      : languageLabel(fact);
  return (
    <section id="languages-section" className="mt-8">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-ink-3">{t("profile.languages")}</h3>
        <button type="button" onClick={onAdd} className="min-h-11 rounded-full text-sm font-semibold">
          {t("personal.addLanguage")}
        </button>
      </div>
      <div className="rounded-card bg-surface p-5">
        {!facts.length && !adding && <p className="text-sm leading-relaxed text-ink-3">{t("personal.emptyLanguages")}</p>}
        {facts.map((fact) =>
          editing === fact.id ? (
            <LanguageForm key={fact.id} fact={fact} onDone={() => setEditing(null)} />
          ) : (
            <div key={fact.id} className="flex items-center justify-between gap-3 py-2">
              <span className="min-w-0 text-sm font-medium">{label(fact)}</span>
              <div className="flex shrink-0">
                <button
                  type="button"
                  aria-label={t("onboarding.facts.editLabel", { name: label(fact) })}
                  onClick={() => setEditing(fact.id)}
                  className="flex size-11 items-center justify-center rounded-full hover:bg-canvas"
                >
                  <Icon name="edit" size={16} />
                </button>
                <ConfirmAction
                  title={t("personal.removeLanguage", { name: label(fact) })}
                  body={t("personal.removeLanguageHelp")}
                  action={t("onboarding.facts.remove")}
                  busy={remove.isPending}
                  onConfirm={() => remove.mutate({ id: fact.id, status: "rejected" })}
                  trigger={
                    <button
                      type="button"
                      disabled={remove.isPending}
                      aria-label={t("onboarding.facts.removeLabel", { name: label(fact) })}
                      className="flex size-11 items-center justify-center rounded-full hover:bg-canvas"
                    >
                      <Icon name="close" size={14} />
                    </button>
                  }
                />
              </div>
            </div>
          ),
        )}
        {adding && <LanguageForm onDone={onClose} />}
        {remove.error && (
          <p role="alert" className="mt-3 text-sm text-danger">
            {errorMessage(i18n, remove.error)}
          </p>
        )}
      </div>
    </section>
  );
}

function LanguageForm({ fact, onDone }: { fact?: Fact; onDone: () => void }) {
  const i18n = useI18n();
  const { t } = i18n;
  const [name, setName] = useState(typeof fact?.data.language === "string" ? fact.data.language : (fact?.text ?? ""));
  const [level, setLevel] = useState(typeof fact?.data.level === "string" ? fact.data.level : "");
  const id = useId();
  const add = useAddFact();
  const edit = useEditFact();
  const levels = ["A1", "A2", "B1", "B2", "C1", "C2", "native"];
  const field = "mt-2 h-12 w-full rounded-panel bg-canvas px-4";
  return (
    <form
      className="space-y-4 py-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (!name.trim()) return;
        const text = [name.trim(), level].filter(Boolean).join(" · ");
        const data = { ...fact?.data, language: name.trim(), level: level || null };
        const options = {
          onSuccess: () => {
            announce(t("personal.languageSaved"));
            onDone();
          },
        };
        if (fact) edit.mutate({ id: fact.id, text, data }, options);
        else add.mutate({ kind: "language", text, data }, options);
      }}
    >
      <label htmlFor={`${id}-name`} className="block text-sm font-semibold">
        {t("personal.language")}
        <input
          id={`${id}-name`}
          required
          maxLength={100}
          value={name}
          onChange={(event) => setName(event.target.value)}
          className={field}
        />
      </label>
      <label htmlFor={`${id}-level`} className="block text-sm font-semibold">
        {t("personal.level")}
        <select id={`${id}-level`} value={level} onChange={(event) => setLevel(event.target.value)} className={field}>
          <option value="">{t("personal.unspecified")}</option>
          {level && !levels.includes(level) && <option value={level}>{level}</option>}
          {levels.map((value) => (
            <option key={value} value={value}>
              {value === "native" ? t("personal.native") : value}
            </option>
          ))}
        </select>
      </label>
      {(add.error || edit.error) && (
        <p role="alert" className="text-sm text-danger">
          {errorMessage(i18n, add.error ?? edit.error)}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" busy={add.isPending || edit.isPending}>
          {t("onboarding.facts.save")}
        </Button>
        <Button variant="quiet" disabled={add.isPending || edit.isPending} onClick={onDone}>
          {t("onboarding.facts.cancel")}
        </Button>
      </div>
    </form>
  );
}
