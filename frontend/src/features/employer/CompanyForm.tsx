import { useId, useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/Button";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/errorMessage";
import { useUpdateCompany } from "./queries";
import {
  COMPANY_KINDS,
  COMPANY_SIZES,
  WORKING_LANGUAGES,
  type Company,
  type CompanyKind,
  type CompanyProfileInput,
  type WorkingLanguage,
} from "./types";

export const fieldClass =
  "h-12 w-full min-w-0 rounded-panel bg-canvas px-4 outline-none placeholder:text-ink-4 focus-visible:shadow-[0_0_0_3px_var(--d09-lime)] disabled:text-ink-2";

export function Field({
  id,
  label,
  help,
  optional,
  children,
}: {
  id: string;
  label: string;
  help?: string;
  optional?: boolean;
  children: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <div className="min-w-0 space-y-2">
      <label htmlFor={id} className="block text-sm font-semibold">
        {label}
        {optional && <span className="font-normal text-ink-3"> · {t("employer.form.optional")}</span>}
      </label>
      {children}
      {help && (
        <p id={`${id}-help`} className="text-[0.8125rem] leading-relaxed text-ink-3">
          {help}
        </p>
      )}
    </div>
  );
}

/** Company, agency or sole proprietor as three plain choices with a line each. */
export function KindChoice({
  value,
  onChange,
  disabled,
}: {
  value: CompanyKind;
  onChange: (kind: CompanyKind) => void;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  const name = useId();
  return (
    <fieldset disabled={disabled} className="min-w-0">
      <legend className="mb-2 text-sm font-semibold">{t("employer.form.kind")}</legend>
      <div className="grid gap-2">
        {COMPANY_KINDS.map((kind) => (
          <label
            key={kind}
            className={cn(
              "grid cursor-pointer grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 rounded-panel px-4 py-3 transition-colors has-[:focus-visible]:shadow-[0_0_0_3px_var(--d09-lime)]",
              value === kind ? "bg-lime-soft" : "bg-canvas hover:bg-lime-soft/60",
            )}
          >
            <input
              type="radio"
              name={name}
              value={kind}
              checked={value === kind}
              onChange={() => onChange(kind)}
              className="row-span-2 mt-1 size-4 accent-[var(--d09-ink)]"
            />
            <span className="font-semibold">{t(`employer.form.kinds.${kind}`)}</span>
            <span className="text-[0.8125rem] leading-relaxed text-ink-3">{t(`employer.form.kindHelp.${kind}`)}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function draftOf(company: Company): Record<keyof CompanyProfileInput, string> {
  return {
    name: company.name,
    kind: company.kind,
    industry: company.industry ?? "",
    size: company.size ?? "",
    city: company.city ?? "",
    about: company.about ?? "",
    website: company.website ?? "",
    telegram: company.telegram ?? "",
    phone: company.phone ?? "",
    workingLanguage: company.workingLanguage,
  };
}

/** The public profile. Owners edit it; recruiters and suspended companies see it read-only. */
export function CompanyForm({ company, editable }: { company: Company; editable: boolean }) {
  const i18n = useI18n();
  const { t } = i18n;
  const id = useId();
  const update = useUpdateCompany(company.id);
  const [draft, setDraft] = useState(() => draftOf(company));
  const [saved, setSaved] = useState(false);
  const set = (key: keyof CompanyProfileInput) => (value: string) => {
    setSaved(false);
    setDraft((d) => ({ ...d, [key]: value }));
  };

  function submit(event: FormEvent) {
    event.preventDefault();
    const body: Partial<CompanyProfileInput> = {
      name: draft.name.trim(),
      kind: draft.kind as CompanyKind,
      industry: draft.industry.trim() || null,
      size: (draft.size || null) as CompanyProfileInput["size"],
      city: draft.city.trim() || null,
      about: draft.about.trim() || null,
      website: draft.website.trim() || null,
      telegram: draft.telegram.trim() || null,
      phone: draft.phone.trim() || null,
      workingLanguage: draft.workingLanguage as WorkingLanguage,
    };
    update.mutate(body, {
      onSuccess: (next) => {
        setDraft(draftOf(next));
        setSaved(true);
        announce(t("employer.form.saved"));
      },
    });
  }

  const input = (key: keyof CompanyProfileInput, extra: Record<string, unknown> = {}) => ({
    id: `${id}-${key}`,
    value: draft[key],
    onChange: (e: { target: { value: string } }) => set(key)(e.target.value),
    className: fieldClass,
    "aria-describedby": `${id}-${key}-help`,
    ...extra,
  });

  return (
    <form onSubmit={submit} className="min-w-0 rounded-card bg-surface p-5 sm:p-8">
      {!editable && <p className="mb-5 rounded-panel bg-canvas px-4 py-3 text-[0.9375rem] text-ink-2">{t("employer.form.readOnly")}</p>}
      {editable && (company.verification === "verified" || company.verification === "pending") && (
        <p className="mb-5 rounded-panel bg-apricot-soft px-4 py-3 text-[0.9375rem] leading-relaxed text-apricot-ink">
          {t("employer.form.identityNote")}
        </p>
      )}
      <fieldset disabled={!editable || update.isPending} className="grid min-w-0 gap-5 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Field id={`${id}-name`} label={t("employer.form.name")} help={t("employer.form.nameHelp")}>
            <input {...input("name", { required: true, minLength: 2, maxLength: 80, autoComplete: "organization" })} />
          </Field>
        </div>
        <div className="sm:col-span-2">
          <KindChoice value={draft.kind as CompanyKind} onChange={(kind) => set("kind")(kind)} />
        </div>
        <Field id={`${id}-industry`} label={t("employer.form.industry")} help={t("employer.form.industryHelp")} optional>
          <input {...input("industry", { maxLength: 80 })} />
        </Field>
        <Field id={`${id}-size`} label={t("employer.form.size")} optional>
          <select {...input("size")} className={cn(fieldClass, "cursor-pointer appearance-none")}>
            <option value="">{t("employer.form.sizeNone")}</option>
            {COMPANY_SIZES.map((size) => (
              <option key={size} value={size}>
                {t("employer.form.sizeOption", { size })}
              </option>
            ))}
          </select>
        </Field>
        <Field id={`${id}-city`} label={t("employer.form.city")} optional>
          <input {...input("city", { maxLength: 80, autoComplete: "address-level2" })} />
        </Field>
        <Field id={`${id}-phone`} label={t("employer.form.phone")} help={t("employer.form.phoneHelp")} optional>
          <input {...input("phone", { maxLength: 30, type: "tel", inputMode: "tel", autoComplete: "tel" })} />
        </Field>
        <Field
          id={`${id}-website`}
          label={t("employer.form.website")}
          help={t("employer.form.websiteHelp", { prefix: "https://" })}
          optional
        >
          <input {...input("website", { maxLength: 200, type: "url", inputMode: "url", placeholder: "https://" })} />
        </Field>
        <Field
          id={`${id}-telegram`}
          label={t("employer.form.telegram")}
          help={t("employer.form.telegramHelp", { example: "@company_hr" })}
          optional
        >
          <input {...input("telegram", { maxLength: 60 })} />
        </Field>
        <Field id={`${id}-workingLanguage`} label={t("employer.form.workingLanguage")} help={t("employer.form.workingLanguageHelp")}>
          <select {...input("workingLanguage")} className={cn(fieldClass, "cursor-pointer appearance-none")}>
            {WORKING_LANGUAGES.map((language) => (
              <option key={language} value={language}>
                {t(`employer.form.workingLanguages.${language}`)}
              </option>
            ))}
          </select>
        </Field>
        <div className="sm:col-span-2">
          <Field id={`${id}-about`} label={t("employer.form.about")} help={t("employer.form.aboutHelp")} optional>
            <textarea {...input("about", { maxLength: 1000, rows: 4 })} className={cn(fieldClass, "h-auto py-3 leading-relaxed")} />
          </Field>
        </div>
      </fieldset>
      {editable && (
        <div className="mt-6 flex flex-wrap items-center gap-4">
          <Button type="submit" busy={update.isPending} disabled={draft.name.trim().length < 2}>
            {t("employer.form.save")}
          </Button>
          {saved && !update.isPending && <p className="text-[0.9375rem] text-lime-ink">{t("employer.form.saved")}</p>}
          {update.isError && (
            <p role="alert" className="text-[0.9375rem] text-danger">
              {errorMessage(i18n, update.error)}
            </p>
          )}
        </div>
      )}
    </form>
  );
}
