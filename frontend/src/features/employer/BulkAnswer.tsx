import { useNavigate } from "@tanstack/react-router";
import { AlertDialog } from "radix-ui";
import { useId, useState } from "react";
import { Button } from "@/components/Button";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { errorMessage } from "@/lib/errorMessage";
import { outcomeText } from "./answering";
import { notOpened, REJECTION_REASONS, useBulkChange, type RejectionReason, type StageTarget, type SubmissionRow } from "./submissions";

/** Stages "Move to…" offers; Shortlist and Not a fit have their own buttons. */
const MOVE_TARGETS: readonly StageTarget[] = ["contacted", "interview", "offer", "hired"];
const selectClass = "min-h-11 max-w-full cursor-pointer rounded-full bg-canvas px-4 text-[0.9375rem] font-semibold text-ink";

/**
 * Not a fit for many people at once (HIRING_PLAN.md H4 frontend 1): the reason, how many will be told and that it
 * can't be undone. When some of them haven't been opened by anyone, it says so and offers to review them first,
 * because the checklist can miss things. There is deliberately no "select everyone who shows none of the must-haves".
 */
export function BulkRejectDialog({
  open,
  onOpenChange,
  rows,
  busy,
  error,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  rows: readonly SubmissionRow[];
  busy: boolean;
  error: unknown;
  onConfirm: (reason: RejectionReason) => void;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const navigate = useNavigate();
  const [reason, setReason] = useState<RejectionReason>("position_filled");
  const group = useId();
  const unopened = notOpened(rows);
  // H6: people the employer added hear nothing from us; the dialog counts them apart.
  const added = rows.filter((r) => r.source === "added").length;
  const told = rows.length - added;
  // Review mode works inside one vacancy, so the shortcut is offered when the unopened people share one.
  const postings = new Set(unopened.map((r) => r.postingId));
  const reviewPosting = postings.size === 1 ? [...postings][0] : null;
  return (
    <AlertDialog.Root open={open} onOpenChange={onOpenChange}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-40 bg-ink/60" />
        <AlertDialog.Content className="fixed top-1/2 left-1/2 z-50 max-h-[90dvh] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-card bg-surface p-6 shadow-menu sm:p-7">
          <AlertDialog.Title className="text-xl font-semibold">{t("employer.answering.bulkReject.title")}</AlertDialog.Title>
          <AlertDialog.Description className="mt-2 leading-relaxed text-ink-2">
            {told > 0 &&
              t("employer.answering.bulkReject.body", {
                count: told,
                reason: t(`applications.platform.employerReason.${reason}`),
              })}
            {told > 0 && added > 0 && " "}
            {added > 0 && t("employer.added.closeAdded", { count: added })}
          </AlertDialog.Description>
          {unopened.length > 0 && (
            <div className="mt-4 rounded-panel bg-apricot-soft px-4 py-3 text-[0.9375rem] text-apricot-ink">
              <p>{t("employer.answering.bulkReject.unopened", { count: unopened.length })}</p>
              {reviewPosting && (
                <Button
                  variant="secondary"
                  className="mt-3 bg-surface"
                  onClick={() => {
                    onOpenChange(false);
                    void navigate({
                      to: "/employer/vacancies/$postingId/review",
                      params: { postingId: reviewPosting },
                      search: { only: unopened.map((r) => r.id).join(",") },
                    });
                  }}
                >
                  {t("employer.answering.bulkReject.reviewFirst")}
                </Button>
              )}
            </div>
          )}
          <fieldset className="mt-5">
            <legend className="text-[0.9375rem] font-semibold">{t("employer.applicants.detail.rejectReason")}</legend>
            <div className="mt-3 space-y-2">
              {REJECTION_REASONS.map((code) => (
                <label
                  key={code}
                  className="flex min-h-11 cursor-pointer items-center gap-3 rounded-panel bg-canvas px-4 py-2.5 has-checked:bg-lime-soft"
                >
                  <input
                    type="radio"
                    name={group}
                    value={code}
                    checked={reason === code}
                    onChange={() => setReason(code)}
                    className="size-4 accent-ink"
                  />
                  <span className="leading-snug">{t(`employer.applicants.detail.reasons.${code}`)}</span>
                </label>
              ))}
            </div>
          </fieldset>
          {!!error && (
            <p role="alert" className="mt-4 text-sm text-danger">
              {errorMessage(i18n, error)}
            </p>
          )}
          <div className="mt-6 flex flex-wrap gap-2">
            <AlertDialog.Cancel asChild>
              <Button variant="secondary" className="bg-canvas">
                {t("employer.answering.bulkReject.cancel")}
              </Button>
            </AlertDialog.Cancel>
            <Button busy={busy} onClick={() => onConfirm(reason)}>
              {t("employer.answering.bulkReject.confirm")}
            </Button>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

/**
 * The bar shown while people are selected: Shortlist · Not a fit… · Move to…. Every change goes to each person
 * exactly as one change would; the result is announced and written under the bar.
 */
export function BulkBar({
  companyId,
  rows,
  onClear,
  onDone,
}: {
  companyId: string;
  rows: readonly SubmissionRow[];
  onClear: () => void;
  onDone: (outcome: string) => void;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const bulk = useBulkChange(companyId);
  const [rejecting, setRejecting] = useState(false);
  const [target, setTarget] = useState<StageTarget | "">("");
  const moveId = useId();
  const ids = rows.map((r) => r.id);
  const run = (stage: StageTarget, rejectionReason?: RejectionReason) =>
    bulk.mutate(
      { ids, stage, ...(rejectionReason ? { rejectionReason } : {}) },
      {
        onSuccess: (results) => {
          setRejecting(false);
          setTarget("");
          const text = outcomeText(results, t);
          announce(text);
          onDone(text);
          onClear();
        },
      },
    );
  return (
    <div className="sticky bottom-[calc(5.75rem+var(--safe-bottom,0px))] z-20 mt-4 lg:bottom-6">
      <div
        role="region"
        aria-label={t("employer.answering.select.count", { count: rows.length })}
        className="flex flex-wrap items-center gap-2 rounded-card bg-surface p-3 shadow-menu sm:p-4"
      >
        <p className="mr-2 px-1 font-semibold tabular-nums">{t("employer.answering.select.count", { count: rows.length })}</p>
        <Button
          busy={bulk.isPending && bulk.variables?.stage === "shortlisted"}
          disabled={bulk.isPending}
          onClick={() => run("shortlisted")}
        >
          {t("employer.answering.select.shortlist")}
        </Button>
        <Button
          variant="secondary"
          className="bg-canvas"
          disabled={bulk.isPending}
          onClick={() => {
            bulk.reset();
            setRejecting(true);
          }}
        >
          {t("employer.answering.select.notFit")}
        </Button>
        <div className="flex items-center gap-2">
          <label htmlFor={moveId} className="sr-only">
            {t("employer.answering.select.moveTo")}
          </label>
          <select id={moveId} value={target} onChange={(e) => setTarget(e.target.value as StageTarget)} className={selectClass}>
            <option value="">{t("employer.answering.select.moveTo")}</option>
            {MOVE_TARGETS.map((stage) => (
              <option key={stage} value={stage}>
                {t(`employer.applicants.stage.${stage}`)}
              </option>
            ))}
          </select>
          {target && (
            <Button variant="secondary" className="bg-canvas" busy={bulk.isPending} onClick={() => run(target)}>
              {t("employer.answering.select.move")}
            </Button>
          )}
        </div>
        <Button variant="quiet" className="ml-auto" onClick={onClear}>
          {t("employer.answering.select.clear")}
        </Button>
        {bulk.error && !rejecting && (
          <p role="alert" className="w-full px-1 text-sm text-danger">
            {errorMessage(i18n, bulk.error)}
          </p>
        )}
      </div>
      <BulkRejectDialog
        open={rejecting}
        onOpenChange={setRejecting}
        rows={rows}
        busy={bulk.isPending}
        error={bulk.error}
        onConfirm={(reason) => run("rejected", reason)}
      />
    </div>
  );
}
