import { createFileRoute, Link, redirect, useNavigate } from "@tanstack/react-router";
import { useId, useState, type FormEvent } from "react";
import { Button } from "@/components/Button";
import { Field, fieldClass, KindChoice } from "@/features/employer/CompanyForm";
import { workingLanguageFor } from "@/features/employer/language";
import { useCreateCompany } from "@/features/employer/queries";
import { SetupSteps } from "@/features/employer/SetupSteps";
import { chooseCompany } from "@/features/employer/selection";
import type { CompanyKind } from "@/features/employer/types";
import { useWorkspace } from "@/features/employer/workspace";
import { meQueryOptions } from "@/features/session/queries";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/errorMessage";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

const MAX_COMPANIES = 3;

/**
 * Create a company (one job per screen, like onboarding O02–O04). Someone who already belongs to a company lands in
 * their workspace instead (sign-in from the employers page, the bot's `/start hire`); adding another company is the
 * explicit `?add=true` from the company switcher.
 */
export const Route = createFileRoute("/employer/start")({
  validateSearch: (search: Record<string, unknown>): { add?: true } => (search.add === true || search.add === "true" ? { add: true } : {}),
  beforeLoad: async ({ context, search }) => {
    const me = await context.queryClient.ensureQueryData(meQueryOptions);
    if (me?.companies.length && !search.add) throw redirect({ to: "/employer", replace: true });
  },
  component: Start,
});

function Start() {
  const i18n = useI18n();
  const { t } = i18n;
  const id = useId();
  const navigate = useNavigate();
  const { companies } = useWorkspace();
  const { add } = Route.useSearch();
  // A first company is step 1 of the guided setup; another company from the switcher is just a form.
  const firstCompany = !add && companies.length === 0;
  const create = useCreateCompany();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<CompanyKind>("company");
  const [city, setCity] = useState("");
  const [about, setAbout] = useState("");
  useDocumentTitle(t("employer.start.title"));

  function submit(event: FormEvent) {
    event.preventDefault();
    create.mutate(
      { name: name.trim(), kind, city: city.trim() || null, about: about.trim() || null, workingLanguage: workingLanguageFor(i18n.locale) },
      {
        onSuccess: (company) => {
          chooseCompany(company.id);
          void navigate({ to: firstCompany ? "/employer/welcome" : "/employer", replace: true });
        },
      },
    );
  }

  const full = companies.length >= MAX_COMPANIES;
  return (
    <div className="mx-auto max-w-xl pt-4 lg:pt-10">
      {firstCompany ? <SetupSteps step={1} /> : <p className="text-sm font-semibold text-ink-3">{t("employer.start.eyebrow")}</p>}
      <h1 className="mt-2 font-display text-[1.75rem] leading-tight font-medium sm:text-display-md lg:text-display-lg">
        {t("employer.start.title")}
      </h1>
      <p className="mt-4 text-lg leading-relaxed text-ink-2">{t("employer.start.lead")}</p>
      {full ? (
        <p className="mt-8 rounded-panel bg-apricot-soft p-5 text-apricot-ink">{t("employer.start.limit", { count: companies.length })}</p>
      ) : (
        <form onSubmit={submit} className="mt-8 space-y-6 rounded-card bg-surface p-5 sm:p-8">
          <fieldset disabled={create.isPending} className="min-w-0 space-y-6">
            <Field id={`${id}-name`} label={t("employer.form.name")} help={t("employer.form.nameHelp")}>
              <input
                id={`${id}-name`}
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                minLength={2}
                maxLength={80}
                autoComplete="organization"
                aria-describedby={`${id}-name-help`}
                className={fieldClass}
              />
            </Field>
            <KindChoice value={kind} onChange={setKind} />
            <Field id={`${id}-city`} label={t("employer.form.city")} optional>
              <input id={`${id}-city`} value={city} onChange={(e) => setCity(e.target.value)} maxLength={80} className={fieldClass} />
            </Field>
            <Field id={`${id}-about`} label={t("employer.form.about")} help={t("employer.form.aboutHelp")} optional>
              <textarea
                id={`${id}-about`}
                value={about}
                onChange={(e) => setAbout(e.target.value)}
                maxLength={1000}
                rows={3}
                aria-describedby={`${id}-about-help`}
                className={cn(fieldClass, "h-auto py-3 leading-relaxed")}
              />
            </Field>
          </fieldset>
          {create.isError && (
            <p role="alert" className="text-[0.9375rem] text-danger">
              {errorMessage(i18n, create.error)}
            </p>
          )}
          <Button
            type="submit"
            size="lg"
            busy={create.isPending}
            disabled={name.trim().length < 2}
            className="w-full whitespace-normal sm:w-auto"
          >
            {t("employer.start.submit")}
          </Button>
        </form>
      )}
      {companies.length > 0 ? (
        <Link
          to="/employer"
          className="mt-6 inline-flex min-h-11 items-center font-semibold text-ink-2 underline underline-offset-4 hover:text-ink"
        >
          {t("employer.start.back")}
        </Link>
      ) : (
        <p className="mt-6 text-[0.9375rem] leading-relaxed text-ink-3">{t("employer.start.join")}</p>
      )}
    </div>
  );
}
