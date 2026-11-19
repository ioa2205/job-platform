import { Link } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import type { AssistantView, Preferences } from "@/api/types";
import { Button } from "@/components/Button";
import { useSaveAssistant } from "@/features/assistant/queries";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { config } from "@/lib/config";
import { errorMessage } from "@/lib/errorMessage";

const nightField = "h-11 w-full rounded-full bg-night-raised px-4 text-white outline-none focus-visible:shadow-[0_0_0_3px_var(--d09-lime)]";

export function AutopilotBand({ view, preferences }: { view: AssistantView; preferences: Preferences }) {
  const i18n = useI18n();
  const { t } = i18n;
  const save = useSaveAssistant();
  const [rules, setRules] = useState(view.autopilot.rules);
  const [salary, setSalary] = useState(view.autopilot.rules.salaryMin === null ? "" : String(view.autopilot.rules.salaryMin));
  const [editing, setEditing] = useState<"dailyLimit" | "undoMinutes" | "repeatEmployerDays" | null>(null);
  const [limitValue, setLimitValue] = useState("");
  const [failure, setFailure] = useState<string | null>(null);
  const amount =
    preferences.salaryMin === null
      ? "—"
      : `${i18n.formatNumber(preferences.salaryMin)} ${preferences.salaryCurrency}/${preferences.salaryPeriod}`;
  const limits: { key: "dailyLimit" | "undoMinutes" | "repeatEmployerDays"; label: string; min: number; max: number }[] = [
    { key: "dailyLimit", label: t("settings.assistant.dailyLimit"), min: 1, max: 50 },
    { key: "undoMinutes", label: t("settings.assistant.undo"), min: 1, max: 60 },
    { key: "repeatEmployerDays", label: t("settings.assistant.repeat"), min: 14, max: 365 },
  ];
  const saveLimit = (event: FormEvent, key: (typeof limits)[number]["key"], min: number, max: number) => {
    event.preventDefault();
    const n = Number(limitValue);
    if (!Number.isInteger(n) || n < min || n > max) return;
    setFailure(null);
    save.mutate(
      { [key]: n },
      {
        onSuccess: () => {
          setEditing(null);
          announce(t("settings.assistant.saved"));
        },
        onError: (error) => setFailure(errorMessage(i18n, error)),
      },
    );
  };
  return (
    <>
      <section className="on-night mt-12 grid gap-9 rounded-horizon bg-night px-7 py-9 text-white lg:grid-cols-3 lg:gap-10 lg:px-10 lg:py-11">
        <div>
          <p className="text-sm text-on-night-3">{t("settings.level.3")}</p>
          {!view.autopilot.unlocked ? (
            <>
              <h2 className="mt-3 text-xl font-semibold">{t("settings.assistant.unlock", { required: view.autopilot.required })}</h2>
              <div className="mt-6 flex items-center gap-3">
                <span className="flex gap-1.5" aria-hidden="true">
                  {Array.from({ length: view.autopilot.required }, (_, n) => (
                    <span key={n} className={`size-2.5 rounded-full ${n < view.autopilot.reviewed ? "bg-lime" : "bg-on-night-3/40"}`} />
                  ))}
                </span>
                <span className="text-sm text-on-night-2">
                  {t("settings.assistant.reviewed", { reviewed: view.autopilot.reviewed, required: view.autopilot.required })}
                </span>
              </div>
            </>
          ) : (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                setFailure(null);
                save.mutate(
                  { autopilot: { ...rules, salaryMin: salary.trim() ? Number(salary) : null } },
                  { onSuccess: () => announce(t("settings.assistant.saved")), onError: (error) => setFailure(errorMessage(i18n, error)) },
                );
              }}
              className="mt-3 space-y-4"
            >
              <h2 className="text-xl font-semibold">{t("settings.assistant.rules")}</h2>
              <label className="block text-sm text-on-night-2">
                {t("settings.assistant.minimumMatch")}
                <select
                  value={rules.minScore}
                  onChange={(event) => setRules({ ...rules, minScore: Number(event.target.value) })}
                  className={`${nightField} mt-1`}
                >
                  {Array.from({ length: 11 }, (_, n) => 50 + n * 5).map((n) => (
                    <option key={n} value={n}>
                      {t("settings.assistant.atLeast", { score: n })}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm text-on-night-2">
                {t("settings.assistant.lowestPay")}
                <input
                  type="number"
                  min="0"
                  value={salary}
                  onChange={(event) => setSalary(event.target.value)}
                  placeholder={t("settings.assistant.sameAsSearch", { amount })}
                  className={`${nightField} mt-1`}
                />
              </label>
              <label className="flex min-h-11 items-center gap-3 text-sm">
                <input
                  type="checkbox"
                  checked={rules.allowUnknownSalary}
                  onChange={(event) => setRules({ ...rules, allowUnknownSalary: event.target.checked })}
                  className="size-5 accent-lime"
                />
                {t("settings.assistant.unknownSalary")}
              </label>
              <Button type="submit" variant="lime" busy={save.isPending}>
                {t("settings.assistant.saveRules")}
              </Button>
            </form>
          )}
        </div>
        <div>
          <p className="text-sm text-on-night-3">{t("settings.assistant.limits")}</p>
          <div className="mt-3 space-y-5">
            {limits.map(({ key, label, min, max }) => (
              <div key={key}>
                <p className="font-semibold">{label}</p>
                {editing === key ? (
                  <form onSubmit={(event) => saveLimit(event, key, min, max)} className="mt-2 flex flex-wrap items-center gap-2">
                    <input
                      aria-label={label}
                      type="number"
                      min={min}
                      max={max}
                      value={limitValue}
                      onChange={(event) => setLimitValue(event.target.value)}
                      className={`${nightField} max-w-28`}
                    />
                    <Button type="submit" variant="lime" size="sm" busy={save.isPending}>
                      {t("settings.assistant.save")}
                    </Button>
                    <button type="button" onClick={() => setEditing(null)} className="min-h-11 text-sm text-on-night-2">
                      {t("settings.assistant.cancel")}
                    </button>
                  </form>
                ) : (
                  <>
                    <p className="mt-1">
                      <span className={key === "dailyLimit" ? "font-display text-[3rem] leading-none" : "text-lg font-semibold"}>
                        {view.limits[key]}
                      </span>{" "}
                      {key === "dailyLimit"
                        ? t("settings.assistant.applicationsDay")
                        : key === "undoMinutes"
                          ? t("settings.assistant.minutes", { count: view.limits[key] }).replace(String(view.limits[key]), "")
                          : t("settings.assistant.days", { count: view.limits[key] }).replace(String(view.limits[key]), "")}
                    </p>
                    {key === "dailyLimit" && (
                      <p className="text-sm text-on-night-3">{t("settings.assistant.sentToday", { count: view.limits.usedToday })}</p>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setEditing(key);
                        setLimitValue(String(view.limits[key]));
                      }}
                      className="min-h-11 cursor-pointer font-semibold text-lime"
                    >
                      {t("settings.assistant.change")}
                    </button>
                  </>
                )}
              </div>
            ))}
          </div>
        </div>
        <div>
          <p className="text-sm text-on-night-3">{t("settings.assistant.never")}</p>
          <div className="mt-3 space-y-2">
            {preferences.blockedCompanies.length ? (
              preferences.blockedCompanies.map((company) => <p key={company}>{company}</p>)
            ) : (
              <p className="text-on-night-2">{t("settings.assistant.noneBlocked")}</p>
            )}
            <p>{t("settings.assistant.anyonePay")}</p>
            {/* legal/in-product-notices.md §2, where Autopilot is explained (HIRING_PLAN.md H3). */}
            {view.channels.some((c) => c.channel === "platform") && (
              <p className="text-sm text-on-night-2">{t("applications.platform.autopilotSees", { app: config.appName })}</p>
            )}
          </div>
          <Link to="/profile/preferences" className="inline-flex min-h-11 items-center font-semibold text-lime">
            {t("settings.assistant.edit")}
          </Link>
        </div>
        {failure && (
          <p role="alert" className="text-apricot lg:col-span-3">
            {failure}
          </p>
        )}
      </section>
      <TestMode view={view} />
    </>
  );
}

function TestMode({ view }: { view: AssistantView }) {
  const i18n = useI18n();
  const { t } = i18n;
  const save = useSaveAssistant();
  const [failure, setFailure] = useState<string | null>(null);
  return (
    <section id="test-mode" className="mt-4 flex flex-wrap items-center justify-between gap-4 rounded-card bg-surface p-6">
      <div>
        <h2 className="font-semibold">{t("settings.assistant.testTitle")}</h2>
        <p className="mt-1 text-sm text-ink-3">{t("settings.assistant.testBody")}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-label={t("settings.assistant.testTitle")}
        aria-checked={view.testMode}
        disabled={save.isPending}
        onClick={() => {
          setFailure(null);
          save.mutate(
            { testMode: !view.testMode },
            {
              onSuccess: (data) => announce(data.testMode ? t("settings.assistant.testEnabled") : t("settings.assistant.testDisabled")),
              onError: (error) => setFailure(errorMessage(i18n, error)),
            },
          );
        }}
        className={`relative h-11 w-20 cursor-pointer rounded-full transition-colors ${view.testMode ? "bg-lime" : "bg-canvas"}`}
      >
        <span className={`absolute top-1.5 size-8 rounded-full bg-ink transition-transform ${view.testMode ? "left-10" : "left-1.5"}`} />
      </button>
      {failure && (
        <p role="alert" className="w-full text-sm text-danger">
          {failure}
        </p>
      )}
    </section>
  );
}
