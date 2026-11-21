/**
 * Admin · Employers, safety and operations (HIRING_PLAN.md H13): the Signals section, a company's limits and the
 * verification helper. Counts and company data only; never anything about an applicant.
 */
import { useId, useState, type FormEvent } from "react";
import { Button } from "@/components/Button";
import { QueryState } from "@/components/States";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/errorMessage";
import { ConfirmDialog } from "../components";
import {
  type CompanyLimits,
  type CompanySignal,
  type LimitsChange,
  type SignalStatus,
  type VerificationCheck,
  useCheckSignals,
  useCompanyLimits,
  useCompanySignals,
  useDismissSignal,
  useSetCompanyLimits,
  useVerificationCheck,
  useVerificationHelp,
} from "../queries";
import { signalDetail } from "../signals";
import { useAdminFormats } from "../useAdminFormats";

const fieldClass = "mt-1 w-full rounded-tile bg-canvas px-3 py-2.5 text-sm font-medium text-ink";

function DismissDialog({ signal, onClose }: { signal: CompanySignal | null; onClose: () => void }) {
  const i18n = useI18n();
  const { t } = i18n;
  const dismiss = useDismissSignal();
  const [note, setNote] = useState("");
  const id = useId();
  const close = () => {
    setNote("");
    dismiss.reset();
    onClose();
  };
  if (!signal) return null;
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && !dismiss.isPending && close()}
      title={t("admin.sigDismissTitle", { company: signal.company.name })}
      description={t("admin.sigDismissBody")}
      confirmLabel={t("admin.sigDismiss")}
      busy={dismiss.isPending}
      confirmDisabled={!note.trim()}
      error={dismiss.error ? errorMessage(i18n, dismiss.error) : null}
      onConfirm={() =>
        dismiss.mutate(
          { id: signal.id, note: note.trim() },
          {
            onSuccess: () => {
              announce(t("admin.sigDismissed"));
              close();
            },
          },
        )
      }
    >
      <label htmlFor={id} className="block text-sm font-medium">
        {t("admin.sigNote")}
      </label>
      <textarea
        id={id}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        maxLength={300}
        rows={2}
        required
        aria-describedby={`${id}-help`}
        className={`${fieldClass} resize-y leading-relaxed`}
      />
      <span id={`${id}-help`} className="mt-1 block text-xs text-ink-3">
        {t("admin.sigNoteHelp")}
      </span>
    </ConfirmDialog>
  );
}

/**
 * Signals (H13): apricot while any is open, like the verification queue. Each one opens the company or offers the
 * existing Suspend action; Dismiss needs a note.
 */
export function Signals({
  timezone,
  onOpen,
  onSuspend,
}: {
  timezone: string;
  onOpen: (companyId: string) => void;
  onSuspend: (company: { id: string; name: string }) => void;
}) {
  const { t, date, pct, number } = useAdminFormats(timezone);
  const [status, setStatus] = useState<SignalStatus>("open");
  const [dismissing, setDismissing] = useState<CompanySignal | null>(null);
  const query = useCompanySignals(status);
  const check = useCheckSignals();
  const open = status === "open" && Boolean(query.data?.items.length);
  const filterId = useId();
  return (
    <section
      aria-labelledby="emp-signals"
      data-testid="admin-signals"
      className={cn("rounded-card p-5 sm:p-6", open ? "bg-apricot-soft" : "bg-surface")}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-64">
          <h2 id="emp-signals" className={cn("text-base font-semibold", open && "text-apricot-ink")}>
            {t("admin.sigTitle")}
            {query.data && status === "open" ? ` · ${number(query.data.total)}` : ""}
          </h2>
          <p className={cn("mt-2 max-w-3xl text-sm leading-relaxed", open ? "text-apricot-ink" : "text-ink-3")}>{t("admin.sigBody")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor={filterId} className="sr-only">
            {t("admin.sigFilter")}
          </label>
          <select
            id={filterId}
            value={status}
            onChange={(e) => setStatus(e.target.value as SignalStatus)}
            className="min-h-11 rounded-full bg-surface px-4 text-sm font-medium"
          >
            <option value="open">{t("admin.sigShowOpen")}</option>
            <option value="dismissed">{t("admin.sigShowDismissed")}</option>
          </select>
          <Button
            variant="secondary"
            busy={check.isPending}
            onClick={() => check.mutate(undefined, { onSuccess: (r) => announce(t("admin.sigChecked", { found: r.found })) })}
          >
            {t("admin.sigCheckNow")}
          </Button>
        </div>
      </div>
      <div className="mt-4">
        <QueryState query={query}>
          {(data) =>
            data.items.length ? (
              <ul className="grid gap-3 xl:grid-cols-2">
                {data.items.map((s) => (
                  <li key={s.id} className="min-w-0 rounded-panel bg-surface p-5" data-testid="admin-signal">
                    <p className="font-semibold">{t(`admin.sig_${s.code}`)}</p>
                    <p className="mt-1 text-sm break-words">
                      <button
                        type="button"
                        onClick={() => onOpen(s.company.id)}
                        className="cursor-pointer text-left font-medium underline decoration-ink/20 underline-offset-4 hover:decoration-ink"
                      >
                        {s.company.name}
                      </button>
                      {s.company.suspended && <span className="text-danger"> · {t("admin.empSuspendedTag")}</span>}
                    </p>
                    <p className="mt-1 text-sm break-words text-ink-2">{signalDetail(s, t, (v) => pct(v))}</p>
                    <p className="mt-1 text-xs text-ink-3">{t("admin.sigSince", { date: date(s.firstSeenAt) })}</p>
                    {s.dismissedAt && (
                      <>
                        <p className="mt-2 text-xs text-ink-3">
                          {t("admin.sigDismissedBy", { name: s.dismissedByName ?? t("admin.unnamed"), date: date(s.dismissedAt, true) })}
                        </p>
                        {s.dismissNote && <p className="mt-1 text-xs break-words text-ink-2">“{s.dismissNote}”</p>}
                      </>
                    )}
                    <div className="mt-4 flex flex-wrap gap-2">
                      <Button variant="secondary" onClick={() => onOpen(s.company.id)}>
                        {t("admin.sigOpenCompany")}
                      </Button>
                      {!s.dismissedAt && (
                        <Button variant="secondary" onClick={() => setDismissing(s)}>
                          {t("admin.sigDismiss")}
                        </Button>
                      )}
                      {!s.company.suspended && (
                        <Button variant="secondary" className="text-danger" onClick={() => onSuspend(s.company)}>
                          {t("admin.empSuspend")}
                        </Button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-ink-3">{status === "open" ? t("admin.sigEmpty") : t("admin.sigEmptyDismissed")}</p>
            )
          }
        </QueryState>
      </div>
      <DismissDialog signal={dismissing} onClose={() => setDismissing(null)} />
    </section>
  );
}

const LIMIT_FIELDS = [
  { key: "livePostings", label: "admin.limLive", step: "1", min: 0, max: 1000 },
  { key: "aiDailyUsd", label: "admin.limAi", step: "0.01", min: 0, max: 100 },
  { key: "addedPerDay", label: "admin.limAdded", step: "1", min: 0, max: 10000 },
] as const;

type LimitKey = (typeof LIMIT_FIELDS)[number]["key"];

function LimitsEditor({ companyId, limits, timezone }: { companyId: string; limits: CompanyLimits; timezone: string }) {
  const i18n = useI18n();
  const { t, number } = useAdminFormats(timezone);
  const save = useSetCompanyLimits();
  const id = useId();
  const initial = (key: LimitKey) => (limits.overrides[key] === undefined ? "" : String(limits.overrides[key]));
  const [values, setValues] = useState<Record<LimitKey, string>>({
    livePostings: initial("livePostings"),
    aiDailyUsd: initial("aiDailyUsd"),
    addedPerDay: initial("addedPerDay"),
  });
  const changes: LimitsChange = {};
  for (const f of LIMIT_FIELDS) {
    const raw = values[f.key].trim();
    if (raw === initial(f.key)) continue;
    changes[f.key] = raw === "" ? null : Number(raw);
  }
  const invalid = LIMIT_FIELDS.some((f) => {
    const raw = values[f.key].trim();
    if (!raw) return false;
    const n = Number(raw);
    return !Number.isFinite(n) || n < f.min || n > f.max || (f.step === "1" && !Number.isInteger(n));
  });
  function submit(event: FormEvent) {
    event.preventDefault();
    if (invalid || !Object.keys(changes).length) return;
    save.mutate({ id: companyId, body: changes }, { onSuccess: () => announce(t("admin.limSaved")) });
  }
  return (
    <form onSubmit={submit} className="space-y-4" data-testid="admin-limits">
      <div className="grid gap-4 sm:grid-cols-3">
        {LIMIT_FIELDS.map((f) => {
          const effective = limits.effective[f.key];
          const shown = f.key === "aiDailyUsd" ? `$${effective}` : number(effective);
          const fallback = f.key === "aiDailyUsd" ? `$${limits.defaults[f.key]}` : number(limits.defaults[f.key]);
          return (
            <div key={f.key} className="min-w-0">
              <label htmlFor={`${id}-${f.key}`} className="block text-xs text-ink-3">
                {t(f.label)}
              </label>
              <input
                id={`${id}-${f.key}`}
                type="number"
                inputMode={f.step === "1" ? "numeric" : "decimal"}
                step={f.step}
                min={f.min}
                max={f.max}
                value={values[f.key]}
                placeholder={t("admin.limDefault", { value: fallback })}
                onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                aria-describedby={`${id}-${f.key}-now`}
                className={fieldClass}
              />
              <p id={`${id}-${f.key}-now`} className="mt-1 text-xs text-ink-3">
                {t("admin.limNow", { value: shown })}
                {f.key === "aiDailyUsd" ? ` · ${t("admin.limAiHelp")}` : ""}
              </p>
            </div>
          );
        })}
      </div>
      <Button type="submit" variant="secondary" busy={save.isPending} disabled={invalid || !Object.keys(changes).length}>
        {t("admin.limSave")}
      </Button>
      {save.isError && (
        <p role="alert" className="text-sm text-danger">
          {errorMessage(i18n, save.error)}
        </p>
      )}
    </form>
  );
}

/** A company's limits in the drawer (H0 API, H13 editor). */
export function LimitsSection({ companyId, timezone }: { companyId: string; timezone: string }) {
  const { t } = useAdminFormats(timezone);
  const query = useCompanyLimits(companyId);
  return (
    <section aria-labelledby="emp-limits" className="space-y-3 rounded-panel bg-surface p-5">
      <div>
        <h3 id="emp-limits" className="text-sm font-semibold">
          {t("admin.limTitle")}
        </h3>
        <p className="mt-1 text-xs text-ink-3">{t("admin.limBody")}</p>
      </div>
      <QueryState query={query}>
        {(data) => (
          <LimitsEditor key={JSON.stringify(data.limits.overrides)} companyId={companyId} limits={data.limits} timezone={timezone} />
        )}
      </QueryState>
    </section>
  );
}

const levelTone = { match: "text-lime-ink", partial: "text-apricot-ink", differs: "text-apricot-ink" } as const;

/** The verification helper (H13): string checks always, the assistant's note only when asked. */
export function VerificationHelper({ companyId, timezone }: { companyId: string; timezone: string }) {
  const i18n = useI18n();
  const { t } = useAdminFormats(timezone);
  const query = useVerificationHelp(companyId);
  const check = useVerificationCheck();
  const [result, setResult] = useState<VerificationCheck | null>(null);
  return (
    <div className="space-y-2 rounded-tile bg-canvas p-4 text-sm" data-testid="verification-helper">
      <p className="text-xs font-semibold text-ink-3">{t("admin.vhTitle")}</p>
      <QueryState query={query}>
        {(help) => (
          <>
            <p className={help.stir.valid ? "text-lime-ink" : "text-apricot-ink"}>
              {help.stir.value === null ? t("admin.vhNoStir") : help.stir.valid ? t("admin.vhStirOk") : t("admin.vhStirBad")}
            </p>
            {help.comparisons.length ? (
              <ul className="space-y-1">
                {help.comparisons.map((c) => (
                  <li key={`${c.name}-${c.against}`} className={levelTone[c.level]}>
                    {t("admin.vhCompare", {
                      name: t(`admin.vh_name_${c.name}`),
                      against: t(`admin.vh_against_${c.against}`),
                      level: t(`admin.vh_level_${c.level}`),
                    })}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-ink-3">{t("admin.vhNoCompare")}</p>
            )}
            <p className="text-xs text-ink-3">{t("admin.vhNotFetched")}</p>
            <div className="flex flex-wrap gap-2 pt-1">
              {help.registryUrl && (
                <a
                  href={help.registryUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center rounded-full bg-surface px-4 text-sm font-medium underline decoration-ink/20 underline-offset-4 hover:decoration-ink"
                >
                  {t("admin.vhRegistry")}
                </a>
              )}
              <Button
                variant="secondary"
                busy={check.isPending}
                onClick={() =>
                  check.mutate(companyId, {
                    onSuccess: (r) => {
                      setResult(r);
                      announce(r.check ? t(`admin.vh_consistency_${r.check.consistency}`) : t(`admin.vh_outcome_${r.outcome}`));
                    },
                  })
                }
              >
                {t("admin.vhAsk")}
              </Button>
            </div>
            {check.isError && (
              <p role="alert" className="text-sm text-danger">
                {errorMessage(i18n, check.error)}
              </p>
            )}
            {result && (
              <div role="status" className="rounded-tile bg-surface p-3">
                {result.check ? (
                  <>
                    <p className="font-medium">{t(`admin.vh_consistency_${result.check.consistency}`)}</p>
                    <p className="mt-1 leading-relaxed break-words text-ink-2">{result.check.note}</p>
                    <p className="mt-1 text-xs text-ink-3">{t("admin.vhAiNote")}</p>
                  </>
                ) : (
                  <p className="text-ink-2">{t(`admin.vh_outcome_${result.outcome}`)}</p>
                )}
              </div>
            )}
          </>
        )}
      </QueryState>
    </div>
  );
}
