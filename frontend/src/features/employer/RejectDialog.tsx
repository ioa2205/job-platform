import { AlertDialog } from "radix-ui";
import { useId, useState } from "react";
import { Button } from "@/components/Button";
import { useI18n } from "@/i18n";
import { errorMessage } from "@/lib/errorMessage";
import { REJECTION_REASONS, type RejectionReason } from "./submissions";

/**
 * "Not a fit" is a confirmed, final action (EMPLOYER_ADMIN_PLAN.md M5 frontend 2): the dialog says the candidate will be
 * told, with the chosen reason, and that it cannot be undone. For people the employer added, that we don't tell them.
 */
export function RejectDialog({
  open,
  onOpenChange,
  name,
  busy,
  error,
  onConfirm,
  added = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  name: string | null;
  busy: boolean;
  error: unknown;
  onConfirm: (reason: RejectionReason) => void;
  /** H6: someone the employer added hears nothing from us, so the dialog says to tell them. */
  added?: boolean;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const [reason, setReason] = useState<RejectionReason>("position_filled");
  const group = useId();
  return (
    <AlertDialog.Root open={open} onOpenChange={onOpenChange}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-40 bg-ink/60" />
        <AlertDialog.Content className="fixed top-1/2 left-1/2 z-50 max-h-[90dvh] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-card bg-surface p-6 shadow-menu sm:p-7">
          <AlertDialog.Title className="text-xl font-semibold">{t("employer.applicants.detail.rejectTitle")}</AlertDialog.Title>
          <AlertDialog.Description className="mt-2 leading-relaxed text-ink-2">
            {t(added ? "employer.added.page.rejectBody" : "employer.applicants.detail.rejectBody", {
              name: name || t("employer.applicants.detail.rejectSomeone"),
            })}
          </AlertDialog.Description>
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
                {t("employer.applicants.detail.cancel")}
              </Button>
            </AlertDialog.Cancel>
            <Button busy={busy} onClick={() => onConfirm(reason)}>
              {t("employer.applicants.detail.rejectConfirm")}
            </Button>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
