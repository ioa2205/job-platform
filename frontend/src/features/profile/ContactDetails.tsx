import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { api, unwrap } from "@/api/client";
import type { Fact, Profile } from "@/api/types";
import { Button } from "@/components/Button";
import { profileKeys } from "@/features/onboarding/queries";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { errorMessage } from "@/lib/errorMessage";
import { CONTACT_FIELDS, contactDrafts, contactProblem, type ContactDraft } from "./contacts";
import { contactDisplay } from "@/lib/cv-links";

export function ContactDetails({
  facts,
  setup = false,
  onDirtyChange,
  displayFacts = facts,
  compact = false,
}: {
  facts: Fact[];
  setup?: boolean;
  onDirtyChange?: (dirty: boolean) => void;
  displayFacts?: Fact[];
  compact?: boolean;
}) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(setup);
  const [saved, setSaved] = useState(false);
  const contacts = displayFacts.filter((fact) => fact.kind === "contact" && fact.status !== "rejected");
  const projectLinks = facts.filter((fact) => fact.kind === "contact" && fact.status !== "rejected").length - contacts.length;
  return (
    <section id="contacts-section" aria-label={t("cv.contacts")} className="rounded-card bg-surface p-6 sm:p-8">
      <h2 className="text-xl font-semibold">{t("cv.contacts")}</h2>
      <p className="mt-2 text-sm leading-relaxed text-ink-3">{t("cv.contactsLead")}</p>
      {editing ? (
        <ContactEditor
          facts={facts}
          compact={compact}
          onDirtyChange={onDirtyChange}
          onClose={(didSave) => {
            setEditing(false);
            setSaved(didSave);
            onDirtyChange?.(false);
          }}
        />
      ) : (
        <>
          {contacts.length > 0 ? (
            <ul className="mt-4 space-y-2 text-sm text-ink-2">
              {contacts.map((fact) => {
                const display = contactDisplay({
                  type: String(fact.data.type ?? "website"),
                  value: String(fact.data.value ?? fact.text),
                  label: typeof fact.data.label === "string" ? fact.data.label : undefined,
                });
                return (
                  <li key={fact.id} className="min-w-0 wrap-anywhere">
                    {display.href ? (
                      <a
                        href={display.href}
                        title={display.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-9 items-center rounded font-medium hover:underline"
                      >
                        {display.text}
                      </a>
                    ) : (
                      display.text
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="mt-4 text-sm text-ink-3">{t("cv.empty")}</p>
          )}
          {projectLinks > 0 && (
            <a href="#projects-section" className="mt-3 block text-sm leading-relaxed text-lime-ink">
              {t("refinement.projectLinks")}
            </a>
          )}
          <Button
            variant="quiet"
            className="mt-3"
            onClick={() => {
              setEditing(true);
              setSaved(false);
            }}
          >
            {t("cv.edit")}
          </Button>
        </>
      )}
      {saved && (
        <p role="status" className="mt-3 text-sm text-lime-ink">
          {t("cv.saved")}
        </p>
      )}
    </section>
  );
}

function ContactEditor({
  facts,
  onClose,
  onDirtyChange,
  compact,
}: {
  facts: Fact[];
  onClose: (saved: boolean) => void;
  onDirtyChange?: (dirty: boolean) => void;
  compact: boolean;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const client = useQueryClient();
  const id = useId();
  const [initial] = useState(() => contactDrafts(facts));
  const [drafts, setDrafts] = useState(initial);
  const [attempted, setAttempted] = useState(false);
  const dirty = JSON.stringify(drafts) !== JSON.stringify(initial);
  const update = (next: ContactDraft[]) => {
    setDrafts(next);
    onDirtyChange?.(JSON.stringify(next) !== JSON.stringify(initial));
  };
  const save = useMutation({
    mutationFn: () =>
      unwrap(
        api.PUT("/api/v1/profile/contacts", {
          body: { contacts: drafts.filter((draft) => draft.value.trim()).map((draft) => ({ ...draft, value: draft.value.trim() })) },
        }),
      ),
    onSuccess: async ({ facts: saved }) => {
      client.setQueryData<Profile>(profileKeys.profile, (profile) =>
        profile ? { ...profile, facts: [...profile.facts.filter((fact) => fact.kind !== "contact"), ...saved] } : profile,
      );
      await Promise.all([
        client.invalidateQueries({ queryKey: ["profile", "review"] }),
        client.invalidateQueries({ queryKey: ["profile", "cv-preview"] }),
        client.invalidateQueries({ queryKey: ["applications"] }),
        client.invalidateQueries({ queryKey: profileKeys.today }),
      ]);
      announce(t("cv.saved"));
      onClose(true);
    },
  });
  return (
    <form
      className="mt-5"
      onSubmit={(event) => {
        event.preventDefault();
        setAttempted(true);
        if (!drafts.some(contactProblem)) save.mutate();
      }}
      noValidate
    >
      <fieldset disabled={save.isPending} className={`grid min-w-0 gap-4 ${compact ? "" : "sm:grid-cols-2"}`}>
        {drafts.map((draft, index) => {
          const fieldId = `${id}-${index}`;
          const problem = attempted ? contactProblem(draft) : null;
          const extra = index >= CONTACT_FIELDS.length;
          const key = draft.type === "other" ? "misc" : draft.type;
          return (
            <div
              key={draft.id ?? index}
              className={extra ? `min-w-0 rounded-panel bg-canvas p-4 ${compact ? "" : "sm:col-span-2"}` : "min-w-0"}
            >
              {extra && (
                <label className="mb-3 block text-sm font-semibold">
                  {t("cv.label")}
                  <input
                    value={draft.label ?? ""}
                    maxLength={60}
                    onChange={(event) => update(drafts.map((item, n) => (n === index ? { ...item, label: event.target.value } : item)))}
                    className="mt-2 h-12 w-full rounded-panel bg-surface px-4 font-normal"
                  />
                </label>
              )}
              <label htmlFor={fieldId} className="block text-sm font-semibold">
                {t(`cv.${key}`)}
              </label>
              <input
                id={fieldId}
                type={draft.type === "email" ? "email" : draft.type === "phone" ? "tel" : "text"}
                inputMode={["linkedin", "github", "website"].includes(draft.type) ? "url" : undefined}
                autoComplete={draft.type === "email" ? "email" : draft.type === "phone" ? "tel" : "off"}
                value={draft.value}
                maxLength={300}
                placeholder={
                  draft.type === "linkedin"
                    ? "linkedin.com/in/…"
                    : draft.type === "github"
                      ? "github.com/…"
                      : draft.type === "website"
                        ? "https://…"
                        : undefined
                }
                aria-invalid={!!problem}
                aria-describedby={problem ? `${fieldId}-error` : undefined}
                onChange={(event) => update(drafts.map((item, n) => (n === index ? { ...item, value: event.target.value } : item)))}
                className={`mt-2 h-12 w-full rounded-panel px-4 ${extra ? "bg-surface" : "bg-canvas"}`}
              />
              {problem && (
                <p id={`${fieldId}-error`} role="alert" className="mt-2 text-sm text-danger">
                  {t(`cv.${problem}`)}
                </p>
              )}
              {extra && (
                <Button variant="quiet" className="mt-2" onClick={() => update(drafts.filter((_, n) => n !== index))}>
                  {t("cv.remove")}
                </Button>
              )}
            </div>
          );
        })}
      </fieldset>
      <Button
        variant="quiet"
        className="mt-3"
        disabled={save.isPending || drafts.length >= 20}
        onClick={() => update([...drafts, { type: "website", value: "", label: "" }])}
      >
        {t("cv.addLink")}
      </Button>
      <p className="mt-3 text-sm leading-relaxed text-ink-3">{t("cv.contactsHint")}</p>
      {dirty && <p className="mt-3 text-sm text-apricot-ink">{t("cv.unsaved")}</p>}
      {save.error && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {errorMessage(i18n, save.error)}
        </p>
      )}
      <div className="mt-5 flex flex-wrap gap-2">
        <Button type="submit" busy={save.isPending}>
          {t("cv.save")}
        </Button>
        <Button variant="quiet" disabled={save.isPending} onClick={() => onClose(false)}>
          {t("cv.cancel")}
        </Button>
      </div>
    </form>
  );
}
