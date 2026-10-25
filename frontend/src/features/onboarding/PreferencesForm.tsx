import { useNavigate } from "@tanstack/react-router";
import { Button } from "@/components/Button";
import { useId, useState } from "react";
import type { Preferences, Profile } from "@/api/types";
import { FieldError } from "@/features/auth/parts";
import { StepFooter, StepHeading } from "@/features/onboarding/OnboardingLayout";
import { AddChip, BackStep, Chip, FormRow, NextButton, ToggleChip } from "@/features/onboarding/parts";
import { addUnique, groupDigits, salaryDigits, suggestFromFacts } from "@/features/onboarding/preferences";
import { useSavePreferences } from "@/features/onboarding/queries";
import { MorningTimeField } from "@/features/onboarding/MorningTime";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/errorMessage";
import { announce } from "@/lib/announce";
import type { ReactNode } from "react";

const FORMATS = ["office", "hybrid", "remote"] as const;
const CURRENCIES = ["UZS", "USD", "EUR", "RUB"] as const;
const SCHEDULES = ["full_time", "part_time", "shift", "flexible"] as const;
const PERIODS = ["month", "hour", "day", "week", "year", "project"] as const;

/** Step 4 and the later full preferences editor share one form. */
export function PreferencesForm({
  profile,
  firstTime,
  onSaved,
  footer,
}: {
  profile: Profile;
  firstTime: boolean;
  onSaved?: () => void;
  footer?: ReactNode;
}) {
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
  const [schedules, setSchedules] = useState<Preferences["schedules"]>(saved.schedules);
  const [dealBreakers, setDealBreakers] = useState(saved.dealBreakers);
  const [instantAlerts, setInstantAlerts] = useState(saved.instantAlerts);
  const [digestHour, setDigestHour] = useState(saved.digestHour);
  const [salary, setSalary] = useState(saved.salaryMin === null ? "" : String(saved.salaryMin));
  const [currency, setCurrency] = useState<Preferences["salaryCurrency"]>(saved.salaryCurrency);
  const [period, setPeriod] = useState(saved.salaryPeriod);
  const [minScore, setMinScore] = useState(saved.alertMinScore);
  const [hardRules, setHardRules] = useState(saved.hardRules ?? null);
  const [salaryGross, setSalaryGross] = useState(saved.salaryGross ?? null);
  const [problem, setProblem] = useState<string | null>(null);
  const next: Preferences = {
    ...saved,
    targetRoles: roles,
    salaryMin: salary ? Number(salary) : null,
    salaryCurrency: currency,
    salaryPeriod: period,
    locations: cities,
    workFormats: formats,
    blockedCompanies: blocked,
    schedules,
    dealBreakers,
    instantAlerts,
    digestHour,
    alertMinScore: minScore,
    hardRules,
    salaryGross,
  };
  const dirty = JSON.stringify(next) !== JSON.stringify(saved);
  const reset = () => {
    setRoles(saved.targetRoles);
    setCities(saved.locations);
    setBlocked(saved.blockedCompanies);
    setFormats(saved.workFormats);
    setSchedules(saved.schedules);
    setDealBreakers(saved.dealBreakers);
    setInstantAlerts(saved.instantAlerts);
    setDigestHour(saved.digestHour);
    setSalary(saved.salaryMin === null ? "" : String(saved.salaryMin));
    setCurrency(saved.salaryCurrency);
    setPeriod(saved.salaryPeriod);
    setMinScore(saved.alertMinScore);
    setHardRules(saved.hardRules ?? null);
    setSalaryGross(saved.salaryGross ?? null);
    setProblem(null);
    save.reset();
  };

  const submit = () => {
    if (roles.length === 0) return setProblem(t("onboarding.prefs.rolesNeeded"));
    if (next.salaryMin !== null && next.salaryMin > 10_000_000_000) return setProblem(t("personal.salaryInvalid"));
    setProblem(null);
    save.mutate(next, {
      onSuccess: () => {
        if (firstTime) void navigate({ to: "/onboarding/assistant" });
        else {
          announce(t("profile.preferences.saved"));
          onSaved?.();
        }
      },
      onError: (error) => setProblem(errorMessage(i18n, error)),
    });
  };

  const remove = (name: string) => t("onboarding.prefs.removeItem", { name });

  return (
    <>
      <StepHeading
        eyebrow={firstTime ? t("onboarding.prefs.eyebrow") : t("nav.profile")}
        title={firstTime ? t("onboarding.prefs.title") : t("profile.preferences.title")}
        lead={!firstTime ? t("personal.preferencesLead") : start.hinted ? t("onboarding.prefs.lead") : t("onboarding.prefs.leadEmpty")}
      />
      <fieldset disabled={save.isPending} className="mt-8 flex min-w-0 flex-col sm:mt-10">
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
            <label className="sr-only" htmlFor={`${id}-period`}>
              {t("personal.period")}
            </label>
            <select
              id={`${id}-period`}
              value={period}
              onChange={(event) => setPeriod(event.target.value as Preferences["salaryPeriod"])}
              className="h-11 max-w-full cursor-pointer rounded-full bg-surface px-4 font-semibold text-ink"
            >
              {PERIODS.map((value) => (
                <option key={value} value={value}>
                  {t(`personal.${value}`)}
                </option>
              ))}
            </select>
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
        {!firstTime && (
          <>
            <FormRow label={t("profile.preferences.schedule")} labelId={`${id}-schedule`}>
              <div role="group" aria-labelledby={`${id}-schedule`} className="flex flex-wrap gap-2">
                {SCHEDULES.map((name) => (
                  <ToggleChip
                    key={name}
                    pressed={schedules.includes(name)}
                    onChange={(on) => setSchedules((list) => (on ? [...list, name] : list.filter((value) => value !== name)))}
                  >
                    {t(`work.schedule.${name}`)}
                  </ToggleChip>
                ))}
              </div>
            </FormRow>
            <FormRow label={t("profile.preferences.avoid")} labelId={`${id}-avoid`} hint={t("profile.preferences.avoidHint")}>
              <div role="group" aria-labelledby={`${id}-avoid`} className="flex flex-wrap gap-2">
                {dealBreakers.map((word) => (
                  <Chip
                    key={word}
                    removeLabel={remove(word)}
                    onRemove={() => setDealBreakers((list) => list.filter((item) => item !== word))}
                  >
                    {word}
                  </Chip>
                ))}
                {dealBreakers.length < 20 && (
                  <AddChip
                    label={t("profile.preferences.addWord")}
                    placeholder={t("profile.preferences.addWord")}
                    onAdd={(word) => setDealBreakers((list) => addUnique(list, word))}
                  />
                )}
              </div>
            </FormRow>
            <FormRow label={t("candidateRules.title")} hint={t("candidateRules.help")}>
              <div className="space-y-3">
                {!hardRules && (
                  <>
                    <p className="text-sm text-apricot-ink">{t("candidate.notes.legacy_rules_clarify")}</p>
                    <Button variant="secondary" onClick={() => setHardRules({})}>
                      {t("candidateRules.confirm")}
                    </Button>
                  </>
                )}
                {(["salary", "location", "workFormat", "schedule"] as const).map((key) => (
                  <label key={key} className="flex min-h-11 items-center gap-3">
                    <input
                      type="checkbox"
                      checked={hardRules?.[key] ?? false}
                      onChange={(e) => setHardRules((prev) => ({ ...prev, [key]: e.target.checked }))}
                    />
                    {t(key === "salary" ? "candidate.minimum" : key === "workFormat" ? "candidate.format" : `candidate.${key}`)}
                  </label>
                ))}
                <label className="flex min-h-11 items-center gap-3">
                  <input
                    type="checkbox"
                    checked={hardRules?.noNightShifts ?? false}
                    onChange={(e) => setHardRules((prev) => ({ ...prev, noNightShifts: e.target.checked }))}
                  />
                  {t("candidateRules.night")}
                </label>
                <label className="block">
                  {t("candidateRules.basis")}
                  <select
                    className="mt-2 min-h-11 rounded-panel bg-canvas p-3"
                    value={salaryGross === null ? "unknown" : String(salaryGross)}
                    onChange={(e) => setSalaryGross(e.target.value === "unknown" ? null : e.target.value === "true")}
                  >
                    <option value="unknown">{t("candidate.unknownValue")}</option>
                    <option value="true">{t("money.beforeTax")}</option>
                    <option value="false">{t("money.afterTax")}</option>
                  </select>
                </label>
                {dealBreakers.length > 0 && (
                  <>
                    <p className="text-sm text-ink-3">{t("candidateRules.literalHelp")}</p>
                    <label className="flex min-h-11 items-center gap-3">
                      <input
                        type="checkbox"
                        checked={JSON.stringify(hardRules?.literalExclusions) === JSON.stringify(dealBreakers)}
                        onChange={(e) => setHardRules((prev) => ({ ...prev, literalExclusions: e.target.checked ? dealBreakers : [] }))}
                      />
                      {t("candidateRules.literal")}
                    </label>
                  </>
                )}
              </div>
            </FormRow>
            <FormRow label={t("profile.preferences.alerts")} hint={t("profile.preferences.alertHint")}>
              <ToggleChip pressed={instantAlerts} onChange={setInstantAlerts}>
                {t("profile.preferences.instant")}
              </ToggleChip>
            </FormRow>
            <FormRow label={t("profile.preferences.morning")}>
              <MorningTimeField value={digestHour} onChange={setDigestHour} allowOff />
            </FormRow>
            <FormRow label={t("personal.minScore")} labelId={`${id}-score-label`} hint={t("personal.scoreHelp")}>
              <div className="flex w-full max-w-sm items-center gap-4">
                <input
                  type="range"
                  min={40}
                  max={100}
                  step={1}
                  value={minScore}
                  aria-labelledby={`${id}-score-label`}
                  aria-valuetext={`${minScore}%`}
                  onChange={(event) => setMinScore(Number(event.target.value))}
                  className="h-11 min-w-0 flex-1 accent-[var(--d09-ink)]"
                />
                <output className="w-14 text-right font-semibold tabular-nums">{minScore}%</output>
              </div>
            </FormRow>
          </>
        )}
        {problem && (
          <div className={cn("pt-2 sm:pl-[14.5rem]")}>
            <FieldError id={`${id}-problem`}>{problem}</FieldError>
          </div>
        )}
      </fieldset>
      {firstTime ? (
        <StepFooter back={<BackStep to="/onboarding/facts" />}>
          <NextButton busy={save.isPending} onClick={submit}>
            {t("onboarding.continue")}
          </NextButton>
        </StepFooter>
      ) : (
        <div className="sticky bottom-[calc(4.75rem+var(--safe-bottom))] z-10 mt-8 flex flex-wrap items-center justify-between gap-3 rounded-panel bg-canvas py-4 lg:static">
          <div className="flex flex-col gap-1">
            {footer}
            <p role="status" className="text-sm text-ink-3">
              {dirty ? t("personal.unsaved") : save.isSuccess ? t("personal.saved") : ""}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {dirty && (
              <Button variant="quiet" disabled={save.isPending} onClick={reset}>
                {t("personal.reset")}
              </Button>
            )}
            <NextButton busy={save.isPending} disabled={!dirty} onClick={submit}>
              {t("onboarding.facts.save")}
            </NextButton>
          </div>
        </div>
      )}
    </>
  );
}
