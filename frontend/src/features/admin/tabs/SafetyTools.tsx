import { useEffect, useId, useState } from "react";
import { Button } from "@/components/Button";
import { QueryState } from "@/components/States";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/errorMessage";
import { ConfirmDialog } from "../components";
import {
  type AdminVacancy,
  type ReportGroup,
  useAdminReports,
  useAdminVacancySearch,
  useResolveReports,
  useSetVacancyStatus,
} from "../queries";
import { useAdminFormats } from "../useAdminFormats";

const fieldClass = "mt-1 w-full rounded-tile bg-canvas px-3 py-2.5 text-sm font-medium text-ink";

/** Status, where it came from and whether reports hid it: one line, in the admin's language. */
function VacancyFacts({ vacancy: v }: { vacancy: AdminVacancy }) {
  const { t, tCode } = useI18n();
  const sources = v.sourceKinds.map((k) => tCode("admin", `vac_source_${k}`) ?? k).join(", ");
  return (
    <p className="mt-1 text-xs wrap-break-word text-ink-3">
      <span className={v.status === "removed" ? "font-semibold text-danger" : v.status === "active" ? "text-lime-ink" : ""}>
        {t(`admin.vac_status_${v.status}`)}
      </span>
      {v.company ? ` · ${v.company}` : ""}
      {sources ? ` · ${sources}` : ""}
      {v.hidden ? ` · ${t("admin.repHidden")}` : ""}
    </p>
  );
}

// ── Reported vacancies ──────────────────────────────────────────────────────

type Resolve = { group: ReportGroup; resolution: "removed" | "kept" };

function ResolveDialog({ action, onClose }: { action: Resolve | null; onClose: () => void }) {
  const i18n = useI18n();
  const { t } = i18n;
  const resolve = useResolveReports();
  const close = () => {
    resolve.reset();
    onClose();
  };
  if (!action) return null;
  const remove = action.resolution === "removed";
  const title = action.group.vacancy.title;
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && !resolve.isPending && close()}
      title={t(remove ? "admin.repRemoveTitle" : "admin.repKeepTitle", { title })}
      description={t(remove ? "admin.repRemoveBody" : "admin.repKeepBody")}
      confirmLabel={t(remove ? "admin.repRemove" : "admin.repKeep")}
      busy={resolve.isPending}
      error={resolve.error ? errorMessage(i18n, resolve.error) : null}
      onConfirm={() => resolve.mutate({ vacancyId: action.group.vacancy.id, resolution: action.resolution }, { onSuccess: close })}
    />
  );
}

function ReportCard({ group: g, timezone, onAction }: { group: ReportGroup; timezone: string; onAction: (a: Resolve) => void }) {
  const { t, date } = useAdminFormats(timezone);
  return (
    <li className="min-w-0 rounded-panel bg-surface p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="min-w-0 font-semibold wrap-break-word">{g.vacancy.title}</h3>
        <span className="rounded-full bg-apricot-soft px-2 py-1 text-xs whitespace-nowrap text-apricot-ink">
          {t("admin.repCount", { count: g.reports })}
        </span>
      </div>
      <VacancyFacts vacancy={g.vacancy} />
      <ul className="mt-3 flex flex-wrap gap-2 text-xs">
        {g.reasons.map((r) => (
          <li
            key={r.reason}
            className={`rounded-full px-2.5 py-1 ${r.reason === "asks_for_money" ? "bg-danger-soft text-danger" : "bg-canvas text-ink-2"}`}
          >
            {t(`admin.rep_reason_${r.reason}`)} · {r.count}
          </li>
        ))}
      </ul>
      {g.latestDetails.length > 0 && (
        <ul className="mt-3 space-y-2">
          {g.latestDetails.map((d, i) => (
            <li key={i} className="rounded-tile bg-canvas px-3 py-2 text-sm wrap-break-word whitespace-pre-line text-ink-2">
              {d}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-xs text-ink-3">{t("admin.repFirst", { date: date(g.firstReportedAt, true) })}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button onClick={() => onAction({ group: g, resolution: "removed" })}>{t("admin.repRemove")}</Button>
        <Button variant="secondary" onClick={() => onAction({ group: g, resolution: "kept" })}>
          {t("admin.repKeep")}
        </Button>
      </div>
    </li>
  );
}

/** "Reported vacancies" queue (EMPLOYER_ADMIN_PLAN.md M4): what candidates reported, never who reported it. */
export function ReportsQueue({ timezone }: { timezone: string }) {
  const { t } = useAdminFormats(timezone);
  const [page, setPage] = useState(1);
  const [action, setAction] = useState<Resolve | null>(null);
  const query = useAdminReports(page);
  // Apricot only while something waits; an empty queue is a quiet line, not an alert.
  const waiting = Boolean(query.data?.items.length);
  return (
    <section aria-labelledby="mod-reports" className={cn("rounded-card p-5 sm:p-6", waiting ? "bg-apricot-soft" : "bg-surface")}>
      <h2 id="mod-reports" className={cn("text-base font-semibold", waiting && "text-apricot-ink")}>
        {t("admin.repQueue")}
      </h2>
      {waiting && <p className="mt-2 max-w-3xl text-sm leading-relaxed text-apricot-ink">{t("admin.repQueueBody")}</p>}
      <div className={waiting ? "mt-5" : "mt-2"}>
        <QueryState query={query}>
          {(data) =>
            data.items.length ? (
              <>
                <ul className="grid gap-3 xl:grid-cols-2">
                  {data.items.map((g) => (
                    <ReportCard key={g.vacancy.id} group={g} timezone={timezone} onAction={setAction} />
                  ))}
                </ul>
                {data.total > data.pageSize && (
                  <div className="mt-4 flex items-center justify-between gap-3">
                    <Button variant="secondary" disabled={page <= 1} onClick={() => setPage((n) => n - 1)}>
                      {t("admin.previous")}
                    </Button>
                    <span className="text-xs text-apricot-ink">{t("admin.repPagination", { page: data.page, total: data.total })}</span>
                    <Button variant="secondary" disabled={page * data.pageSize >= data.total} onClick={() => setPage((n) => n + 1)}>
                      {t("admin.next")}
                    </Button>
                  </div>
                )}
              </>
            ) : (
              <p className="text-sm text-ink-3">{t("admin.repQueueEmpty")}</p>
            )
          }
        </QueryState>
      </div>
      <ResolveDialog action={action} onClose={() => setAction(null)} />
    </section>
  );
}

// ── Find a vacancy ──────────────────────────────────────────────────────────

type StatusChange = { vacancy: AdminVacancy; status: "removed" | "active" };

function StatusDialog({ action, onClose }: { action: StatusChange | null; onClose: () => void }) {
  const i18n = useI18n();
  const { t } = i18n;
  const change = useSetVacancyStatus();
  const [reason, setReason] = useState("");
  const reasonId = useId();
  const close = () => {
    setReason("");
    change.reset();
    onClose();
  };
  if (!action) return null;
  const remove = action.status === "removed";
  const title = action.vacancy.title;
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && !change.isPending && close()}
      title={t(remove ? "admin.vacRemoveTitle" : "admin.vacRestoreTitle", { title })}
      description={t(remove ? "admin.vacRemoveBody" : "admin.vacRestoreBody")}
      confirmLabel={t(remove ? "admin.vacRemove" : "admin.vacRestore")}
      busy={change.isPending}
      confirmDisabled={!reason.trim()}
      error={change.error ? errorMessage(i18n, change.error) : null}
      onConfirm={() =>
        change.mutate({ id: action.vacancy.id, body: { status: action.status, reason: reason.trim() } }, { onSuccess: close })
      }
    >
      <label htmlFor={reasonId} className="block text-sm font-medium">
        {t("admin.vacReason")}
      </label>
      <textarea
        id={reasonId}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        maxLength={200}
        rows={2}
        required
        className={`${fieldClass} resize-y`}
      />
    </ConfirmDialog>
  );
}

/** Search any vacancy, collected or posted by an employer, and remove or restore it with an internal reason. */
export function FindVacancy({ timezone }: { timezone: string }) {
  const { t } = useAdminFormats(timezone);
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [action, setAction] = useState<StatusChange | null>(null);
  const inputId = useId();
  const hintId = useId();
  // Search after typing pauses, so each keystroke does not query the server.
  useEffect(() => {
    const timer = window.setTimeout(() => setQ(text.trim()), 350);
    return () => window.clearTimeout(timer);
  }, [text]);
  const query = useAdminVacancySearch(q);
  return (
    <section aria-labelledby="mod-find" className="rounded-card bg-surface p-5 sm:p-6">
      <h2 id="mod-find" className="text-base font-semibold">
        {t("admin.findTitle")}
      </h2>
      <p className="mt-2 max-w-3xl text-sm leading-relaxed text-ink-2">{t("admin.findBody")}</p>
      <label htmlFor={inputId} className="mt-4 block text-sm font-medium">
        {t("admin.findLabel")}
      </label>
      <input
        id={inputId}
        type="search"
        value={text}
        onChange={(e) => setText(e.target.value)}
        aria-describedby={hintId}
        maxLength={120}
        className={`${fieldClass} max-w-xl`}
      />
      <p id={hintId} className="mt-1 text-xs text-ink-3">
        {t("admin.findHint")}
      </p>
      {q.length >= 2 && (
        <div className="mt-4">
          <QueryState query={query}>
            {(data) =>
              data.items.length ? (
                <ul className="space-y-2">
                  {data.items.map((v) => (
                    <li key={v.id} className="flex flex-wrap items-center justify-between gap-3 rounded-tile bg-canvas p-4">
                      <div className="min-w-0 flex-1">
                        <p className="font-medium wrap-break-word">{v.title}</p>
                        <VacancyFacts vacancy={v} />
                        <code className="mt-1 block text-[0.6875rem] break-all text-ink-4">{v.id}</code>
                      </div>
                      {v.status === "removed" ? (
                        <Button variant="secondary" onClick={() => setAction({ vacancy: v, status: "active" })}>
                          {t("admin.vacRestore")}
                        </Button>
                      ) : (
                        <Button variant="secondary" onClick={() => setAction({ vacancy: v, status: "removed" })}>
                          {t("admin.vacRemove")}
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-ink-2">{t("admin.findEmpty")}</p>
              )
            }
          </QueryState>
        </div>
      )}
      <StatusDialog action={action} onClose={() => setAction(null)} />
    </section>
  );
}
