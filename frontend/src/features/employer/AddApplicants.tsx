import { useQuery } from "@tanstack/react-query";
import { Dialog } from "radix-ui";
import { useId, useState } from "react";
import { Button } from "@/components/Button";
import { Icon } from "@/components/Icon";
import { isMiniApp } from "@/features/telegram/webApp";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/errorMessage";
import { ADDED_ACCEPT, addedFileProblem, mergeFiles, useAddApplicant, useRefreshAfterAdding } from "./added";
import { postingsQueryOptions } from "./postings";

type Status = "waiting" | "sending" | "added" | "failed";
type Item = { file: File; status: Status; error: string | null };

const statusTone: Record<Status, string> = {
  waiting: "bg-canvas text-ink-2",
  sending: "bg-canvas text-ink-2",
  added: "bg-lime-soft text-lime-ink",
  failed: "bg-apricot-soft text-apricot-ink",
};

const selectClass = "min-h-11 w-full max-w-full cursor-pointer rounded-full bg-canvas px-4 text-[0.9375rem] font-semibold text-ink";

/**
 * The form inside the dialog: which vacancy (only on Applicants), the files, the confirmation and one progress line per
 * file. Files are sent one by one, so a refused file doesn't stop the rest.
 */
function AddForm({
  companyId,
  postingId,
  onClose,
  onBusy,
}: {
  companyId: string;
  postingId?: string;
  onClose: () => void;
  onBusy: (busy: boolean) => void;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const postings = useQuery({ ...postingsQueryOptions(companyId), enabled: !postingId });
  const open = (postings.data ?? []).filter((p) => (p.status === "published" || p.status === "paused") && p.vacancyId);
  const [chosen, setChosen] = useState("");
  const target = postingId ?? (chosen || (open.length === 1 ? open[0]!.id : ""));
  const add = useAddApplicant(companyId, target);
  const refresh = useRefreshAfterAdding(companyId);
  const [items, setItems] = useState<Item[]>([]);
  const [confirmed, setConfirmed] = useState(false);
  const [running, setRunning] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const ids = { vacancy: useId(), files: useId(), photo: useId(), confirm: useId() };

  const take = (incoming: readonly File[]) => {
    if (!incoming.length || running) return;
    const kept = items.filter((i) => i.status !== "added");
    const { files, dropped } = mergeFiles(
      kept.map((i) => i.file),
      incoming,
    );
    const known = new Map(kept.map((i) => [i.file, i]));
    setItems(
      files.map((file) => {
        const before = known.get(file);
        if (before) return before;
        const problem = addedFileProblem(file);
        return { file, status: problem ? "failed" : "waiting", error: problem ? t(`errors.${problem}`) : null };
      }),
    );
    setNote(dropped ? t("employer.added.tooMany") : null);
  };

  const sendable = items.filter((i) => i.status === "waiting" || (i.status === "failed" && !addedFileProblem(i.file)));
  const update = (file: File, next: Partial<Item>) => setItems((all) => all.map((i) => (i.file === file ? { ...i, ...next } : i)));

  const submit = async () => {
    if (!target || !confirmed || !sendable.length) return;
    setRunning(true);
    onBusy(true);
    setNote(null);
    let added = 0;
    for (const item of sendable) {
      update(item.file, { status: "sending", error: null });
      try {
        await add.mutateAsync(item.file);
        added += 1;
        update(item.file, { status: "added" });
      } catch (error) {
        update(item.file, { status: "failed", error: errorMessage(i18n, error) });
      }
    }
    setRunning(false);
    onBusy(false);
    if (added) {
      await refresh();
      const done = t("employer.added.done", { count: added });
      setNote(done);
      announce(done);
    }
  };

  const noVacancy = !postingId && postings.isSuccess && open.length === 0;
  return (
    <div className="mt-5 space-y-5">
      {!postingId && (
        <div>
          <label htmlFor={ids.vacancy} className="block text-sm font-semibold">
            {t("employer.added.vacancy")}
          </label>
          {noVacancy ? (
            <p className="mt-2 text-[0.9375rem] text-ink-2">{t("employer.added.noVacancies")}</p>
          ) : (
            <select
              id={ids.vacancy}
              value={target}
              disabled={running || postings.isPending}
              onChange={(event) => setChosen(event.target.value)}
              className={cn(selectClass, "mt-2")}
            >
              <option value="" disabled>
                {t("employer.added.chooseVacancy")}
              </option>
              {open.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.content.title || t("employer.vacancies.untitled")}
                </option>
              ))}
            </select>
          )}
        </div>
      )}
      {!noVacancy && (
        <>
          {/* Dropping files is a shortcut for pointer users; the labels below are the accessible way in. */}
          <div
            role="presentation"
            onDragOver={(event) => {
              event.preventDefault();
              setOver(true);
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(event) => {
              event.preventDefault();
              setOver(false);
              take([...event.dataTransfer.files]);
            }}
            className={cn(
              "flex flex-col items-center gap-3 rounded-card border border-dashed border-ink/15 bg-canvas px-5 py-7 text-center transition-[background-color,box-shadow] duration-300",
              over && "bg-lime-soft shadow-[0_0_0_3px_var(--d09-lime)]",
            )}
          >
            <Icon name="upload" size={24} className="text-ink-2" aria-hidden="true" />
            <p className="hidden font-semibold sm:block">{t("employer.added.drop")}</p>
            <div className="flex flex-wrap justify-center gap-2">
              <label
                htmlFor={ids.files}
                className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-full bg-surface px-5 text-[0.9375rem] font-semibold hover:bg-lime-soft has-[:focus-visible]:shadow-[0_0_0_3px_var(--d09-lime)]"
              >
                <input
                  id={ids.files}
                  type="file"
                  multiple
                  accept={ADDED_ACCEPT}
                  className="sr-only"
                  disabled={running}
                  onChange={(event) => {
                    take([...(event.target.files ?? [])]);
                    event.target.value = "";
                  }}
                />
                <Icon name="document" size={18} aria-hidden="true" />
                {t("employer.added.choose")}
              </label>
              <label
                htmlFor={ids.photo}
                className={cn(
                  "inline-flex h-11 cursor-pointer items-center gap-2 rounded-full bg-surface px-5 text-[0.9375rem] font-semibold hover:bg-lime-soft has-[:focus-visible]:shadow-[0_0_0_3px_var(--d09-lime)]",
                  !isMiniApp() && "sm:hidden",
                )}
              >
                <input
                  id={ids.photo}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="sr-only"
                  disabled={running}
                  onChange={(event) => {
                    take([...(event.target.files ?? [])]);
                    event.target.value = "";
                  }}
                />
                <Icon name="camera" size={18} aria-hidden="true" />
                {t("employer.added.photo")}
              </label>
            </div>
            <p className="text-sm text-ink-3">{t("employer.added.types")}</p>
          </div>
          {items.length > 0 && (
            <ul className="space-y-2" aria-label={t("employer.added.title")}>
              {items.map((item) => (
                <li key={`${item.file.name}-${item.file.size}-${item.file.lastModified}`} className="rounded-panel bg-canvas px-4 py-3">
                  <div className="flex items-center gap-3">
                    <Icon name="document" size={18} className="shrink-0 text-ink-3" aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate text-[0.9375rem]">{item.file.name}</span>
                    <span
                      className={cn("shrink-0 rounded-full px-2.5 py-1 text-sm font-semibold", statusTone[item.status])}
                      aria-live="polite"
                    >
                      {t(`employer.added.status.${item.status}`)}
                    </span>
                    {(item.status === "waiting" || item.status === "failed") && !running && (
                      <button
                        type="button"
                        onClick={() => setItems((all) => all.filter((i) => i !== item))}
                        aria-label={t("employer.added.remove", { name: item.file.name })}
                        className="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-ink-3 hover:bg-surface hover:text-ink"
                      >
                        <Icon name="close" size={16} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                  {item.error && <p className="mt-1 pl-7 text-sm text-apricot-ink">{item.error}</p>}
                </li>
              ))}
            </ul>
          )}
          <label
            htmlFor={ids.confirm}
            className="flex min-h-11 cursor-pointer items-start gap-3 rounded-panel bg-canvas px-4 py-3 has-checked:bg-lime-soft"
          >
            <input
              id={ids.confirm}
              type="checkbox"
              checked={confirmed}
              disabled={running}
              onChange={(event) => setConfirmed(event.target.checked)}
              className="mt-0.5 size-4 shrink-0 accent-ink"
            />
            <span className="font-semibold">{t("employer.added.confirm")}</span>
          </label>
        </>
      )}
      {note && (
        <p role="status" className="flex items-start gap-2 text-[0.9375rem] font-semibold">
          <span aria-hidden="true" className="mt-2 size-2 shrink-0 rounded-full bg-lime" />
          {note}
        </p>
      )}
      {postings.isError && (
        <p role="alert" className="text-sm text-danger">
          {errorMessage(i18n, postings.error)}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {!noVacancy && (
          <Button busy={running} disabled={!target || !confirmed || !sendable.length} onClick={() => void submit()}>
            {t("employer.added.add", { count: sendable.length })}
          </Button>
        )}
        <Button variant="secondary" className="bg-canvas" disabled={running} onClick={onClose}>
          {t("employer.added.close")}
        </Button>
      </div>
    </div>
  );
}

/**
 * "Add applicants" (HIRING_PLAN.md H6): CVs people sent elsewhere become applicants, read and checked like anyone who
 * applied here. On a vacancy page the vacancy is known; on Applicants the member chooses a live or paused one.
 */
export function AddApplicants({ companyId, postingId }: { companyId: string; postingId?: string }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    // While files are being sent the dialog stays open: Escape and a click outside wait, and Close is disabled.
    <Dialog.Root open={open} onOpenChange={(next) => (next || !busy) && setOpen(next)}>
      <Dialog.Trigger asChild>
        <Button variant="secondary">
          <Icon name="plus" size={18} aria-hidden="true" />
          {t("employer.added.open")}
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-ink/60" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-card bg-surface p-6 shadow-menu sm:p-7">
          <Dialog.Title className="text-xl font-semibold">{t("employer.added.title")}</Dialog.Title>
          <Dialog.Description className="mt-2 leading-relaxed text-ink-2">{t("employer.added.lead")}</Dialog.Description>
          {open && <AddForm companyId={companyId} postingId={postingId} onClose={() => setOpen(false)} onBusy={setBusy} />}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
