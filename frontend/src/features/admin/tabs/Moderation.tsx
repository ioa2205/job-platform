import { useState } from "react";
import { Button } from "@/components/Button";
import { QueryState } from "@/components/States";
import { contactMethods, placeLine } from "@/features/jobs/format";
import { JobCardHeader } from "@/features/jobs/JobCardHeader";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/errorMessage";
import { suggestionText } from "@/features/employer/writing";
import { ConfirmDialog } from "../components";
import { POSTING_REFUSAL_REASONS, type AdminPosting, type PostingRefusalReason, useAdminPostings, useReviewPosting } from "../queries";
import { useAdminFormats } from "../useAdminFormats";
import { FindVacancy, ReportsQueue } from "./SafetyTools";

type Action = { kind: "approve" | "refuse"; posting: AdminPosting };

const selectClass = "mt-1 w-full rounded-tile bg-canvas px-3 py-2.5 text-sm font-medium text-ink";

/** Approve or refuse the version the admin read; a later edit by the employer is refused with posting_changed. */
function ReviewDialog({ action, onClose }: { action: Action | null; onClose: () => void }) {
  const i18n = useI18n();
  const { t } = i18n;
  const review = useReviewPosting();
  const [reason, setReason] = useState("");
  const close = () => {
    setReason("");
    review.reset();
    onClose();
  };
  if (!action) return null;
  const title = action.posting.content.title ?? "";
  const refuse = action.kind === "refuse";
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && !review.isPending && close()}
      title={t(refuse ? "admin.modRefuseTitle" : "admin.modApproveTitle", { title })}
      description={t(refuse ? "admin.modRefuseBody" : "admin.modApproveBody")}
      confirmLabel={t(refuse ? "admin.modRefuse" : "admin.modApprove")}
      busy={review.isPending}
      confirmDisabled={refuse && !reason}
      error={review.error ? errorMessage(i18n, review.error) : null}
      onConfirm={() =>
        review.mutate(
          {
            id: action.posting.id,
            body: refuse
              ? { decision: "reject", reason: reason as PostingRefusalReason, version: action.posting.submittedAt }
              : { decision: "approve", version: action.posting.submittedAt },
          },
          { onSuccess: close },
        )
      }
    >
      {refuse && (
        <label className="block text-sm">
          <span className="font-medium">{t("admin.empReason")}</span>
          <select value={reason} onChange={(e) => setReason(e.target.value)} className={selectClass} required>
            <option value="" disabled>
              {t("admin.empChooseReason")}
            </option>
            {POSTING_REFUSAL_REASONS.map((r) => (
              <option key={r} value={r}>
                {t(`admin.mod_reason_${r}`)}
              </option>
            ))}
          </select>
        </label>
      )}
    </ConfirmDialog>
  );
}

function List({ title, items }: { title: string; items: string[] | undefined }) {
  if (!items?.length) return null;
  return (
    <div className="min-w-0">
      <h4 className="text-xs font-semibold text-ink-3">{title}</h4>
      <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm wrap-break-word">
        {items.map((item, i) => (
          <li key={i}>{item}</li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The assistant's pre-check (HIRING_PLAN.md H2): its important items, including ones the employer dismissed, and the
 * sentences worth reading closely. Nothing when the company's AI allowance was used up before it ran.
 */
function Precheck({ posting: p }: { posting: AdminPosting }) {
  const i18n = useI18n();
  const { t } = i18n;
  return (
    <div className="mt-4 text-sm">
      <h4 className="text-xs font-semibold text-ink-3">{t("admin.modPrecheck")}</h4>
      {!p.precheck ? (
        <p className="mt-1 text-ink-3">{t("admin.modPrecheckNone")}</p>
      ) : p.precheck.items.length ? (
        <ul className="mt-1 space-y-1">
          {p.precheck.items.map((s) => (
            <li key={s.id} className="wrap-break-word text-apricot-ink">
              {suggestionText(i18n, s)}
              {s.replacement ? (
                <span className="text-ink-2"> · {t("employer.writing.check.proposed", { text: s.replacement })}</span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-ink-2">{t("admin.modPrecheckClean")}</p>
      )}
      {p.precheck && p.precheck.ai !== "done" && <p className="mt-1 text-xs text-ink-3">{t("admin.modPrecheckRulesOnly")}</p>}
      {p.highlights.length > 0 && (
        <div className="mt-3">
          <h4 className="text-xs font-semibold text-ink-3">{t("admin.modHighlights")}</h4>
          <ul className="mt-1 space-y-1.5">
            {p.highlights.map((sentence) => (
              <li key={sentence} className="rounded-tile bg-apricot-soft px-3 py-2 leading-relaxed wrap-break-word text-apricot-ink">
                {sentence}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** One posting as candidates would see it, with what the rules noticed and the company's state. */
function PostingReview({ posting: p, timezone, onAction }: { posting: AdminPosting; timezone: string; onAction: (a: Action) => void }) {
  const i18n = useI18n();
  const { t, tCode, date } = useAdminFormats(timezone);
  const c = p.content;
  const contacts = contactMethods(c.extraContacts ?? []);
  const warnings = p.flags.filter((f) => f.severity !== "info");
  return (
    <li className="min-w-0 rounded-panel bg-surface p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
        <span className="rounded-full bg-apricot-soft px-2 py-1 text-apricot-ink">
          {tCode("admin", `modWhy_${p.reviewReason ?? "first_check"}`) ?? t("admin.modWhy_first_check")}
        </span>
        <span className="text-ink-3">{t("admin.modSent", { date: date(p.submittedAt, true) })}</span>
      </div>
      <p className="mt-3 text-xs text-ink-3">
        {p.company.name} · {t(`admin.emp_state_${p.company.verification}`)} · {t(`admin.emp_kind_${p.company.kind}`)} ·{" "}
        {t("admin.modApprovedBefore", { count: p.company.approvedBefore })}
        {p.company.suspended ? ` · ${t("admin.empSuspendedTag")}` : ""}
      </p>

      <div className="mt-4 rounded-tile bg-canvas p-4">
        <p className="mb-3 text-xs font-semibold text-ink-3">{t("admin.modPosted")}</p>
        <JobCardHeader
          vacancy={{
            title: c.title ?? "",
            company: p.company.name,
            salaryMin: c.salaryMin ?? null,
            salaryMax: c.salaryMax ?? null,
            salaryCurrency: c.salaryCurrency ?? null,
            salaryPeriod: c.salaryPeriod ?? null,
            employer: { name: p.company.name, verified: p.company.verification === "verified" },
          }}
          heading={c.title}
          meta={placeLine({ city: c.city ?? null, workFormat: c.workFormat ?? null }, i18n.t)}
          noPay={t(c.salaryNegotiable ? "admin.modNegotiable" : "admin.modNoPay")}
        />
        {c.locationText && <p className="mt-3 text-sm wrap-break-word text-ink-2">{c.locationText}</p>}
        <p className="mt-3 max-h-72 overflow-y-auto text-sm leading-relaxed wrap-break-word whitespace-pre-line">{c.description}</p>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <List title={t("admin.modResponsibilities")} items={c.responsibilities} />
          {c.mustHaves || c.niceToHaves ? (
            <>
              <List title={t("admin.modMustHaves")} items={c.mustHaves} />
              <List title={t("admin.modNiceToHaves")} items={c.niceToHaves} />
            </>
          ) : (
            <List title={t("admin.modRequirements")} items={c.requirements} />
          )}
          <List title={t("admin.modBenefits")} items={c.benefits} />
          <List title={t("admin.modSkills")} items={c.skills} />
          <List title={t("admin.modContacts")} items={contacts.map((m) => m.value)} />
        </div>
        {c.deadline && <p className="mt-3 text-xs text-ink-3">{t("admin.modDeadline", { date: date(c.deadline) })}</p>}
      </div>

      <div className="mt-4 text-sm">
        <h4 className="text-xs font-semibold text-ink-3">{t("admin.modFlags")}</h4>
        {warnings.length ? (
          <ul className="mt-1 space-y-1">
            {warnings.map((f) => (
              <li key={f.code} className={f.severity === "danger" ? "text-danger" : "text-apricot-ink"}>
                {i18n.tCode("flags", f.code) ?? i18n.t("flags.fallback")}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-ink-2">{t("admin.modNoFlags")}</p>
        )}
      </div>

      <Precheck posting={p} />

      <div className="mt-4 flex flex-wrap gap-2">
        <Button onClick={() => onAction({ kind: "approve", posting: p })}>{t("admin.modApprove")}</Button>
        <Button variant="secondary" onClick={() => onAction({ kind: "refuse", posting: p })}>
          {t("admin.modRefuse")}
        </Button>
      </div>
    </li>
  );
}

/**
 * Admin · Moderation (EMPLOYER_ADMIN_PLAN.md M3–M4): the "Postings to review" and "Reported vacancies" queues on
 * apricot panels, then "Find a vacancy" to remove or restore any vacancy.
 */
export function ModerationTab({ timezone = "Asia/Tashkent" }: { timezone?: string }) {
  const { t } = useAdminFormats(timezone);
  const [page, setPage] = useState(1);
  const [action, setAction] = useState<Action | null>(null);
  const query = useAdminPostings(page);
  // Apricot only while something waits; an empty queue is a quiet line, not an alert.
  const waiting = Boolean(query.data?.items.length);
  return (
    <div className="space-y-6">
      <section aria-labelledby="mod-queue" className={cn("rounded-card p-5 sm:p-6", waiting ? "bg-apricot-soft" : "bg-surface")}>
        <h2 id="mod-queue" className={cn("text-base font-semibold", waiting && "text-apricot-ink")}>
          {t("admin.modQueue")}
        </h2>
        {waiting && <p className="mt-2 max-w-3xl text-sm leading-relaxed text-apricot-ink">{t("admin.modQueueBody")}</p>}
        <div className={waiting ? "mt-5" : "mt-2"}>
          <QueryState query={query}>
            {(data) =>
              data.items.length ? (
                <>
                  <ul className="grid gap-3 xl:grid-cols-2">
                    {data.items.map((p) => (
                      <PostingReview key={p.id} posting={p} timezone={timezone} onAction={setAction} />
                    ))}
                  </ul>
                  {data.total > data.pageSize && (
                    <div className="mt-4 flex items-center justify-between gap-3">
                      <Button variant="secondary" disabled={page <= 1} onClick={() => setPage((n) => n - 1)}>
                        {t("admin.previous")}
                      </Button>
                      <span className="text-xs text-apricot-ink">{t("admin.modPagination", { page: data.page, total: data.total })}</span>
                      <Button variant="secondary" disabled={page * data.pageSize >= data.total} onClick={() => setPage((n) => n + 1)}>
                        {t("admin.next")}
                      </Button>
                    </div>
                  )}
                </>
              ) : (
                <p className="text-sm text-ink-3">{t("admin.modQueueEmpty")}</p>
              )
            }
          </QueryState>
        </div>
      </section>
      <ReportsQueue timezone={timezone} />
      <FindVacancy timezone={timezone} />
      <ReviewDialog action={action} onClose={() => setAction(null)} />
    </div>
  );
}
