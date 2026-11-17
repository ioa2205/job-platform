import { Dialog } from "radix-ui";
import { useId, useState } from "react";
import { Button } from "@/components/Button";
import { Icon } from "@/components/Icon";
import { useI18n } from "@/i18n";
import { errorMessage } from "@/lib/errorMessage";
import { REPORT_REASONS, useReportVacancy, type ReportReason } from "./queries";

/**
 * A quiet "Report this vacancy" link near the warning signs, opening a dialog with six reasons and an optional note
 * (EMPLOYER_ADMIN_PLAN.md M4). After sending it says what happens next. Reporting again replaces the earlier report.
 */
export function ReportVacancy({ vacancyId, night = false }: { vacancyId: string; night?: boolean }) {
  const i18n = useI18n();
  const { t } = i18n;
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<ReportReason | "">("");
  const [details, setDetails] = useState("");
  const report = useReportVacancy(vacancyId);
  const detailsId = useId();
  const hintId = useId();

  const change = (next: boolean) => {
    if (report.isPending) return;
    setOpen(next);
    if (!next) {
      setReason("");
      setDetails("");
      report.reset();
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={change}>
      <Dialog.Trigger asChild>
        <button
          type="button"
          className={`mt-4 inline-flex cursor-pointer items-center gap-2 text-sm underline-offset-4 hover:underline ${night ? "text-on-night-3" : "text-ink-3"}`}
        >
          <Icon name="flag" size={16} />
          {t("vacancyReports.action")}
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-ink/60" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-card bg-surface p-6 text-ink shadow-menu sm:p-7">
          {report.isSuccess ? (
            <div role="status">
              <Dialog.Title className="text-xl font-semibold">{t("vacancyReports.doneTitle")}</Dialog.Title>
              <Dialog.Description className="mt-2 text-sm leading-relaxed text-ink-2">{t("vacancyReports.doneBody")}</Dialog.Description>
              <Dialog.Close asChild>
                <Button className="mt-6">{t("vacancyReports.close")}</Button>
              </Dialog.Close>
            </div>
          ) : (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (reason) report.mutate({ reason, ...(details.trim() ? { details: details.trim() } : {}) });
              }}
            >
              <Dialog.Title className="text-xl font-semibold">{t("vacancyReports.title")}</Dialog.Title>
              <Dialog.Description className="mt-2 text-sm leading-relaxed text-ink-2">{t("vacancyReports.lead")}</Dialog.Description>
              <fieldset className="mt-5 space-y-2">
                <legend className="sr-only">{t("vacancyReports.title")}</legend>
                {REPORT_REASONS.map((r) => (
                  <label
                    key={r}
                    className={`flex cursor-pointer items-start gap-3 rounded-tile px-3 py-2.5 text-sm ${reason === r ? "bg-lime-soft" : "bg-canvas"}`}
                  >
                    <input
                      type="radio"
                      name="report-reason"
                      value={r}
                      checked={reason === r}
                      onChange={() => setReason(r)}
                      className="mt-0.5 accent-ink"
                    />
                    <span className="min-w-0">{t(`vacancyReports.reason_${r}`)}</span>
                  </label>
                ))}
              </fieldset>
              <label htmlFor={detailsId} className="mt-5 block text-sm font-medium">
                {t("vacancyReports.details")}
              </label>
              <textarea
                id={detailsId}
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                maxLength={500}
                rows={3}
                aria-describedby={hintId}
                className="mt-1 w-full resize-y rounded-tile bg-canvas px-3 py-2.5 text-sm outline-none focus-visible:shadow-[0_0_0_3px_var(--d09-lime)]"
              />
              <p id={hintId} className="mt-1 text-xs text-ink-3">
                {t("vacancyReports.detailsHint")}
              </p>
              {report.error && (
                <p role="alert" className="mt-4 text-sm text-danger">
                  {errorMessage(i18n, report.error)}
                </p>
              )}
              <div className="mt-6 flex flex-wrap gap-2">
                <Dialog.Close asChild>
                  <Button variant="secondary" disabled={report.isPending}>
                    {t("vacancyReports.cancel")}
                  </Button>
                </Dialog.Close>
                <Button type="submit" busy={report.isPending} disabled={!reason}>
                  {t("vacancyReports.send")}
                </Button>
              </div>
            </form>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
