import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useId, useState } from "react";
import type { Preferences, Profile } from "@/api/types";
import { Skeleton, QueryState } from "@/components/States";
import { FieldError } from "@/features/auth/parts";
import { StepFooter, StepHeading, StepPage } from "@/features/onboarding/OnboardingLayout";
import { AddChip, BackStep, Chip, FormRow, NextButton, ToggleChip } from "@/features/onboarding/parts";
import { addUnique, groupDigits, salaryDigits, suggestFromFacts } from "@/features/onboarding/preferences";
import { useProfile, useSavePreferences } from "@/features/onboarding/queries";
import { useMe } from "@/features/session/queries";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/errorMessage";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

export const Route = createFileRoute("/onboarding/preferences")({
  staticData: { setupStep: 4 },
  component: PreferencesStep,
});

/** Step 4 (D09 O04): roles, lowest salary, cities, how they work, and companies never to apply to. */
function PreferencesStep() {
  const { t } = useI18n();
  const profile = useProfile();
  const me = useMe().data;
  useDocumentTitle(t("onboarding.prefs.eyebrow"));
  const firstTime = me?.onboardingStep !== "done";

  return (
    <StepPage>
      <QueryState query={profile} loading={<Skeleton className="h-[34rem] rounded-card" />}>
        {(data) => <PreferencesForm profile={data} firstTime={firstTime} />}
      </QueryState>
    </StepPage>
  );
}

const FORMATS = ["office", "hybrid", "remote"] as const;
const CURRENCIES = ["UZS", "USD", "EUR", "RUB"] as const;

function PreferencesForm({ profile, firstTime }: { profile: Profile; firstTime: boolean }) {
  const i18n = useI18n();
  const { t } = i18n;
  const navigate = useNavigate();
  const save = useSavePreferences();
  const id = useId();
  const saved = profile.preferences;

  // The first time, fill in what the confirmed CV suggests; the candidate removes what's wrong.
  const [start] = useState(() => {
    const hint = suggestFromFacts(profile.facts);
    const fill = firstTime;
    return {
      hinted: fill && saved.targetRoles.length === 0 && hint.roles.length > 0,
      roles: fill && saved.targetRoles.length === 0 ? hint.roles : saved.targetRoles,
      cities: fill && saved.locations.length === 0 ? hint.cities : saved.locations,
      blocked: fill && saved.blockedCompanies.length === 0 && hint.employer ? [hint.employer] : saved.blockedCompanies,
      employer: fill ? hint.employer : null,
    };
  });
  const [roles, setRoles] = useState(start.roles);
  const [cities, setCities] = useState(start.cities);
  const [blocked, setBlocked] = useState(start.blocked);
  const [formats, setFormats] = useState<Preferences["workFormats"]>(saved.workFormats);
  const [salary, setSalary] = useState(saved.salaryMin ? String(saved.salaryMin) : "");
  const [currency, setCurrency] = useState<Preferences["salaryCurrency"]>(saved.salaryCurrency);
  const [problem, setProblem] = useState<string | null>(null);

  const submit = () => {
    if (roles.length === 0) return setProblem(t("onboarding.prefs.rolesNeeded"));
    setProblem(null);
    save.mutate(
      {
        ...saved,
        targetRoles: roles,
        salaryMin: salary ? Number(salary) : null,
        salaryCurrency: currency,
        salaryPeriod: "month",
        locations: cities,
        workFormats: formats,
        blockedCompanies: blocked,
      },
      {
        onSuccess: () => void navigate({ to: "/onboarding/assistant" }),
        onError: (error) => setProblem(errorMessage(i18n, error)),
      },
    );
  };

  const remove = (name: string) => t("onboarding.prefs.removeItem", { name });

  return (
    <>
      <StepHeading
        eyebrow={t("onboarding.prefs.eyebrow")}
        title={t("onboarding.prefs.title")}
        lead={start.hinted ? t("onboarding.prefs.lead") : t("onboarding.prefs.leadEmpty")}
      />
      <div className="mt-8 flex flex-col sm:mt-10">
        <FormRow label={t("onboarding.prefs.roles")} labelId={`${id}-roles`}>
          <div role="group" aria-labelledby={`${id}-roles`} className="flex flex-wrap gap-2">
            {roles.map((role) => (
              <Chip key={role} removeLabel={remove(role)} onRemove={() => setRoles((list) => list.filter((item) => item !== role))}>
                {role}
              </Chip>
            ))}
            {roles.length < 10 && (
              <AddChip
                label={t("onboarding.prefs.addRole")}
                placeholder={t("onboarding.prefs.rolePlaceholder")}
                onAdd={(role) => {
                  setRoles((list) => addUnique(list, role));
                  setProblem(null);
                }}
              />
            )}
          </div>
        </FormRow>

        <FormRow label={t("onboarding.prefs.salary")} labelId={`${id}-salary`} hint={t("onboarding.prefs.salaryHint")}>
          <div className="flex flex-wrap items-center gap-3">
            <input
              id={`${id}-salary-input`}
              aria-labelledby={`${id}-salary`}
              inputMode="numeric"
              autoComplete="off"
              value={groupDigits(salary)}
              placeholder={groupDigits("10000000")}
              onChange={(event) => setSalary(salaryDigits(event.target.value))}
              className="h-14 w-full max-w-[18rem] rounded-[1.125rem] bg-surface px-5 text-lg font-semibold text-ink tabular-nums outline-none placeholder:font-normal placeholder:text-ink-4 focus-visible:shadow-[0_0_0_3px_var(--d09-lime)]"
            />
            <label className="sr-only" htmlFor={`${id}-currency`}>
              {t("onboarding.prefs.currency")}
            </label>
            <select
              id={`${id}-currency`}
              value={currency}
              onChange={(event) => setCurrency(event.target.value as Preferences["salaryCurrency"])}
              className="h-11 cursor-pointer rounded-full bg-surface px-4 font-semibold text-ink outline-none focus-visible:shadow-[0_0_0_3px_var(--d09-lime)]"
            >
              {CURRENCIES.map((code) => (
                <option key={code} value={code}>
                  {t(`onboarding.prefs.currencies.${code}`)}
                </option>
              ))}
            </select>
            <span className="text-ink-2">{t("onboarding.prefs.salaryUnit")}</span>
          </div>
        </FormRow>

        <FormRow
          label={t("onboarding.prefs.where")}
          labelId={`${id}-where`}
          hint={cities.length === 0 ? t("onboarding.prefs.anywhere") : undefined}
        >
          <div role="group" aria-labelledby={`${id}-where`} className="flex flex-wrap gap-2">
            {cities.map((city) => (
              <Chip key={city} removeLabel={remove(city)} onRemove={() => setCities((list) => list.filter((item) => item !== city))}>
                {city}
              </Chip>
            ))}
            {cities.length < 10 && (
              <AddChip
                label={t("onboarding.prefs.addCity")}
                placeholder={t("onboarding.prefs.cityPlaceholder")}
                onAdd={(city) => setCities((list) => addUnique(list, city))}
              />
            )}
          </div>
        </FormRow>

        <FormRow label={t("onboarding.prefs.how")} labelId={`${id}-how`}>
          <div role="group" aria-labelledby={`${id}-how`} className="flex flex-wrap gap-2">
            {FORMATS.map((format) => (
              <ToggleChip
                key={format}
                pressed={formats.includes(format)}
                onChange={(on) => setFormats((list) => (on ? [...list, format] : list.filter((item) => item !== format)))}
              >
                {t(`onboarding.prefs.${format}`)}
              </ToggleChip>
            ))}
          </div>
        </FormRow>

        <FormRow label={t("onboarding.prefs.never")} labelId={`${id}-never`}>
          <div role="group" aria-labelledby={`${id}-never`} className="flex flex-wrap gap-2">
            {blocked.map((company) => {
              const employer = company === start.employer;
              return (
                <Chip
                  key={company}
                  tone={employer ? "apricot" : "ink"}
                  removeLabel={remove(company)}
                  onRemove={() => setBlocked((list) => list.filter((item) => item !== company))}
                >
                  {employer ? `${company} · ${t("onboarding.prefs.yourEmployer")}` : company}
                </Chip>
              );
            })}
            {blocked.length < 20 && (
              <AddChip
                label={t("onboarding.prefs.addCompany")}
                placeholder={t("onboarding.prefs.companyPlaceholder")}
                onAdd={(company) => setBlocked((list) => addUnique(list, company))}
              />
            )}
          </div>
        </FormRow>
        {problem && (
          <div className={cn("pt-2 sm:pl-[14.5rem]")}>
            <FieldError id={`${id}-problem`}>{problem}</FieldError>
          </div>
        )}
      </div>
      <StepFooter back={<BackStep to="/onboarding/facts" />}>
        <NextButton busy={save.isPending} onClick={submit}>
          {t("onboarding.continue")}
        </NextButton>
      </StepFooter>
    </>
  );
}
