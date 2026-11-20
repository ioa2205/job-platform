import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Button } from "@/components/Button";
import { buttonClass } from "@/components/buttonStyles";
import { Icon } from "@/components/Icon";
import { ErrorState, Skeleton } from "@/components/States";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { cn } from "@/lib/cn";
import { formatDate } from "@/lib/dates";
import { errorMessage } from "@/lib/errorMessage";
import type { Posting, PostingPage } from "./postings";
import {
  diagnosticAction,
  diagnosticBody,
  pastApplicantsQueryOptions,
  reachQueryOptions,
  reachText,
  useInvitePast,
  type Diagnostic,
} from "./reach";
import type { CompanySummary } from "./types";

export const REACH_SETTLE_MS = 4000;

/** `value` once it has stopped changing for `ms` (the first value at once). */
function useSettled<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    if (value === settled) return;
    const timer = window.setTimeout(() => setSettled(value), ms);
    return () => window.clearTimeout(timer);
  }, [value, settled, ms]);
  return settled;
}

/**
 * "Who it reaches" (HIRING_PLAN.md H10): one calm line from the saved content. In the editor, `dirty` notes that it
 * counts the saved version; the line follows each save.
 */
export function ReachLine({ companyId, posting, dirty = false }: { companyId: string; posting: Posting; dirty?: boolean }) {
  const i18n = useI18n();
  const { t } = i18n;
  // A draft saves itself while the employer types: ask only once the saved version has been still for a few seconds
  // (each new version is a computation against the company's 30 an hour). The last line stays meanwhile.
  const version = useSettled(posting.updatedAt, REACH_SETTLE_MS);
  const reach = useQuery({ ...reachQueryOptions(companyId, posting.id, version), placeholderData: keepPreviousData });
  return (
    <div className="rounded-panel bg-canvas p-4" data-testid="reach-line">
      <p className="flex items-center gap-2 text-sm font-semibold text-ink-3">
        <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-lime-deep" />
        {t("reach.line.label")}
      </p>
      <p aria-live="polite" className="mt-1 text-[0.9375rem] leading-relaxed">
        {reach.isPending
          ? t("reach.line.loading")
          : reach.isError
            ? `${t("reach.line.error")} ${errorMessage(i18n, reach.error)}`
            : reachText(reach.data, i18n)}
      </p>
      {reach.data?.status === "ok" && <p className="mt-2 text-sm text-ink-3">{t("reach.line.note")}</p>}
      {dirty && <p className="mt-2 text-sm text-apricot-ink">{t("reach.line.saved")}</p>}
    </div>
  );
}

function DiagnosticCard({ d, postingId, writable }: { d: Diagnostic; postingId: string; writable: boolean }) {
  const i18n = useI18n();
  const { t } = i18n;
  const body = diagnosticBody(d, i18n);
  if (body === null) return null;
  const action = writable ? diagnosticAction(d) : null;
  const label = t(`reach.diagnostics.${d.code}.action`);
  return (
    <li className="rounded-card bg-apricot-soft p-5" data-testid="diagnostic">
      <p className="font-semibold">{t(`reach.diagnostics.${d.code}.title`)}</p>
      <p className="mt-1 text-[0.9375rem] leading-relaxed text-apricot-ink">{body}</p>
      {action?.kind === "edit" && (
        <Link
          to="/employer/vacancies/$postingId/edit"
          params={{ postingId }}
          hash={action.section}
          className={cn(buttonClass({ variant: "secondary" }), "mt-4")}
        >
          {label}
          <Icon name="arrowRight" size={18} aria-hidden="true" />
        </Link>
      )}
      {action?.kind === "review" && (
        <Link
          to="/employer/vacancies/$postingId/review"
          params={{ postingId }}
          className={cn(buttonClass({ variant: "secondary" }), "mt-4")}
        >
          {label}
          <Icon name="arrowRight" size={18} aria-hidden="true" />
        </Link>
      )}
    </li>
  );
}

/** At most two diagnostic cards for a live vacancy, each with the one action that addresses it. */
export function DiagnosticCards({ data, writable }: { data: PostingPage; writable: boolean }) {
  const { t } = useI18n();
  const items = data.diagnostics?.items ?? [];
  if (!items.length) return null;
  return (
    <section aria-labelledby="diagnostics-title">
      <h2 id="diagnostics-title" className="mb-3 px-1 text-sm font-semibold text-ink-3">
        {t("reach.diagnostics.title")}
      </h2>
      <ul className="space-y-3">
        {items.slice(0, 2).map((d) => (
          <DiagnosticCard key={d.code} d={d} postingId={data.posting.id} writable={writable} />
        ))}
      </ul>
    </section>
  );
}

/**
 * "Past applicants who may fit" (H10): people who applied to this company before for a similar vacancy. The employer
 * chooses, sees what the person will receive, and invites. Only for a live vacancy.
 */
export function PastApplicants({ company, posting }: { company: CompanySummary; posting: Posting }) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const list = useQuery(pastApplicantsQueryOptions(company.id, posting.id));
  const invite = useInvitePast(company.id, posting.id);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [result, setResult] = useState<string | null>(null);
  const items = list.data ?? [];
  const picked = items.filter((p) => chosen.has(p.submissionId)).map((p) => p.submissionId);
  const all = items.length > 0 && picked.length === items.length;
  const toggle = (id: string, on: boolean) =>
    setChosen((old) => {
      const next = new Set(old);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const send = () =>
    invite.mutate(picked, {
      onSuccess: (r) => {
        const lines = [
          r.invited > 0 ? t("reach.past.invited", { count: r.invited }) : "",
          r.skipped.length ? t("reach.past.skipped", { count: r.skipped.length }) : "",
        ]
          .filter(Boolean)
          .join(" ");
        setResult(lines);
        announce(lines);
        setChosen(new Set());
      },
    });
  return (
    <section aria-labelledby="past-title" className="rounded-card bg-surface p-5 sm:p-7" data-testid="past-applicants">
      <h2 id="past-title" className="text-lg font-semibold">
        {t("reach.past.title")}
      </h2>
      <p className="mt-1 text-[0.9375rem] leading-relaxed text-ink-2">{t("reach.past.lead")}</p>
      {result && (
        <p role="status" className="mt-4 rounded-panel bg-lime-soft px-4 py-3 text-[0.9375rem] text-lime-ink">
          {result}
        </p>
      )}
      <div className="mt-4">
        {list.isPending ? (
          <Skeleton className="h-32" />
        ) : list.isError ? (
          <ErrorState error={list.error} onRetry={() => void list.refetch()} />
        ) : items.length === 0 ? (
          <p className="rounded-panel bg-canvas px-4 py-3 text-[0.9375rem] text-ink-2">{t("reach.past.empty")}</p>
        ) : (
          <>
            <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[0.9375rem] font-semibold">
              <input
                type="checkbox"
                checked={all}
                onChange={(e) => setChosen(e.target.checked ? new Set(items.map((p) => p.submissionId)) : new Set())}
                className="size-5 cursor-pointer accent-ink"
              />
              {t("reach.past.selectAll")}
            </label>
            <ul className="mt-2 space-y-2">
              {items.map((p) => {
                const name = p.fullName || t("reach.past.noName");
                return (
                  <li key={p.submissionId}>
                    <label className="flex cursor-pointer items-start gap-3 rounded-tile bg-canvas p-4 has-checked:bg-lime-soft">
                      <input
                        type="checkbox"
                        checked={chosen.has(p.submissionId)}
                        onChange={(e) => toggle(p.submissionId, e.target.checked)}
                        aria-label={t("reach.past.select", { name })}
                        className="mt-0.5 size-5 shrink-0 cursor-pointer accent-ink"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold wrap-break-word">{name}</span>
                        {p.headline && <span className="block text-sm wrap-break-word text-ink-2">{p.headline}</span>}
                        <span className="mt-1 block text-sm text-ink-3">
                          {t("reach.past.earlier", {
                            title: p.earlierTitle,
                            date: formatDate(p.appliedAt, locale, { day: "numeric", month: "short", year: "numeric" }),
                          })}
                          {" · "}
                          {t(`reach.past.stage.${p.stage}`)}
                        </span>
                        {p.summary && <span className="mt-2 block text-sm leading-relaxed wrap-break-word text-ink-2">{p.summary}</span>}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
            <div className="mt-5 rounded-panel bg-canvas p-4">
              <p className="text-sm font-semibold text-ink-3">{t("reach.past.preview")}</p>
              <p className="mt-2 flex gap-2 text-[0.9375rem] leading-relaxed">
                <Icon name="bell" size={18} aria-hidden="true" className="mt-0.5 shrink-0 text-ink-3" />
                <span className="min-w-0 wrap-break-word">
                  {t("reach.past.previewText", { company: company.name, title: posting.content.title ?? "" })}
                </span>
              </p>
              <p className="mt-2 text-sm text-ink-3">{t("reach.past.previewNote")}</p>
            </div>
            {invite.error && (
              <p role="alert" className="mt-3 text-[0.9375rem] text-danger">
                {errorMessage(i18n, invite.error)}
              </p>
            )}
            <Button className="mt-4" busy={invite.isPending} disabled={picked.length === 0} onClick={send}>
              {t("reach.past.invite", { count: Math.max(1, picked.length) })}
            </Button>
          </>
        )}
      </div>
    </section>
  );
}
