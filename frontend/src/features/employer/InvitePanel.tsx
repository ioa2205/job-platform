import { useId, useState, type FormEvent } from "react";
import { Button } from "@/components/Button";
import { ConfirmAction } from "@/features/interviews/ConfirmAction";
import { toStartsAt } from "@/features/interviews/interviews";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { cn } from "@/lib/cn";
import { formatDay, formatTime } from "@/lib/dates";
import { errorMessage } from "@/lib/errorMessage";
import { fieldClass } from "./CompanyForm";
import { calendarFileUrl } from "./interviewing";
import {
  INVITE_DURATIONS,
  isHttpsLink,
  liveInvite,
  SLOTS_MAX,
  slotsProblem,
  useCancelInvite,
  useCreateInvite,
  type EmployerInvite,
  type InviteFormat,
} from "./invites";
import { isFinal, type Submission } from "./submissions";
import { InviteInterviewers } from "./TeamPanels";

const FORMATS: readonly InviteFormat[] = ["online", "in_person", "phone"];

function InviteLine({ invite, companyId }: { invite: EmployerInvite; companyId?: string }) {
  const { t, locale } = useI18n();
  const status =
    invite.status === "declined"
      ? t("employer.invites.status.declined", {
          reason: t(`employer.invites.declineReason.${invite.declineReason ?? "time"}`),
        })
      : invite.kind === "scheduled" && invite.status === "accepted"
        ? t("employer.interviewing.page.scheduled")
        : t(`employer.invites.status.${invite.status}`);
  const open = invite.status === "proposed" || invite.status === "accepted";
  const when = (at: string) =>
    t("employer.invites.when", {
      day: formatDay(at, locale),
      time: formatTime(at, locale),
      format: t(`interviews.format.${invite.format}`),
    });
  // H7: a waiting invitation lists every offered time; an answered one names the time they chose.
  const offered = invite.status === "proposed" && invite.slots.length > 1;
  const chosen =
    invite.kind === "invite" && invite.chosenSlot !== null && invite.slots.length > 1 ? invite.slots[invite.chosenSlot] : undefined;
  return (
    <div>
      {offered ? (
        <>
          <p className="text-[0.9375rem] font-semibold text-ink-2">{t("employer.interviewing.slots.offered")}</p>
          <ul className="mt-1 space-y-1">
            {invite.slots.map((slot) => (
              <li key={slot.startsAt} className="font-semibold wrap-break-word">
                {when(slot.startsAt)}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="font-semibold wrap-break-word">{when(invite.startsAt)}</p>
      )}
      {chosen && (
        <p className="mt-1 text-[0.9375rem] text-ink-2">
          {t("employer.interviewing.slots.chosen", { day: formatDay(chosen.startsAt, locale), time: formatTime(chosen.startsAt, locale) })}
        </p>
      )}
      <p className={cn("mt-1 inline-flex items-center gap-2 text-[0.9375rem]", open ? "text-apricot-ink" : "text-ink-3")}>
        <span aria-hidden="true" className={cn("size-1.5 shrink-0 rounded-full", open ? "bg-apricot" : "bg-ink-4")} />
        {status}
      </p>
      {invite.outcome && (
        <p className="mt-1 text-[0.9375rem] text-ink-2">
          {t("employer.interviewing.outcome.recorded", { outcome: t(`employer.interviewing.outcome.${invite.outcome}`) })}
        </p>
      )}
      {companyId && invite.status === "accepted" && (
        <a
          href={calendarFileUrl(companyId, invite.id)}
          download
          className="mt-2 flex min-h-11 w-fit items-center text-[0.9375rem] font-semibold text-ink underline decoration-lime underline-offset-4 hover:decoration-ink"
        >
          {t("employer.interviewing.calendarFile")}
        </a>
      )}
    </div>
  );
}

type SlotRow = { key: number; date: string; time: string };

/** One offered time: a date and a time, with "Remove" when there is more than one. */
function SlotFields({
  row,
  n,
  labelled,
  onChange,
  onRemove,
}: {
  row: SlotRow;
  n: number;
  labelled: boolean;
  onChange: (patch: Partial<SlotRow>) => void;
  onRemove: (() => void) | undefined;
}) {
  const { t } = useI18n();
  const ids = { date: useId(), time: useId() };
  const label = "text-[0.9375rem] font-semibold";
  return (
    <div className={cn(labelled && "rounded-2xl bg-canvas p-3")}>
      {labelled && (
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-semibold text-ink-2">{t("employer.interviewing.slots.time", { n })}</p>
          {onRemove && (
            <button
              type="button"
              onClick={onRemove}
              aria-label={t("employer.interviewing.slots.remove", { n })}
              className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-full text-ink-3 hover:bg-surface hover:text-ink"
            >
              <span aria-hidden="true">✕</span>
            </button>
          )}
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="min-w-0">
          <label htmlFor={ids.date} className={label}>
            {t("interviews.form.date")}
          </label>
          <input
            id={ids.date}
            type="date"
            required
            value={row.date}
            onChange={(e) => onChange({ date: e.target.value })}
            className={cn(fieldClass, "mt-2")}
          />
        </div>
        <div className="min-w-0">
          <label htmlFor={ids.time} className={label}>
            {t("interviews.form.time")}
          </label>
          <input
            id={ids.time}
            type="time"
            required
            value={row.time}
            onChange={(e) => onChange({ time: e.target.value })}
            className={cn(fieldClass, "mt-2")}
          />
        </div>
      </div>
    </div>
  );
}

/**
 * The fields and checks of the candidate's own interview form, for the employer's invitation: up to three times to
 * offer (H7). For someone the team added (`scheduled`) it books the one time agreed with them, from now on.
 */
function InviteForm({
  companyId,
  submissionId,
  replacing,
  scheduled,
  onDone,
}: {
  companyId: string;
  submissionId: string;
  replacing: EmployerInvite | undefined;
  scheduled: boolean;
  onDone: () => void;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const create = useCreateInvite(companyId, submissionId);
  const cancel = useCancelInvite(companyId, submissionId);
  const [rows, setRows] = useState<SlotRow[]>([{ key: 0, date: "", time: "" }]);
  const [nextKey, setNextKey] = useState(1);
  const [duration, setDuration] = useState<number>(45);
  const [format, setFormat] = useState<InviteFormat>("online");
  const [meetingUrl, setMeetingUrl] = useState("");
  const [location, setLocation] = useState("");
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const ids = { slots: useId(), duration: useId(), url: useId(), location: useId(), note: useId(), format: useId() };
  const setRow = (key: number, patch: Partial<SlotRow>) =>
    setRows((all) => all.map((row) => (row.key === key ? { ...row, ...patch } : row)));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setProblem(null);
    const startsAts = rows.map((row) => toStartsAt(row.date, row.time));
    const timeProblem = slotsProblem(startsAts, Date.now(), scheduled ? 0 : undefined);
    if (timeProblem === "tooClose") return setProblem(t("employer.interviewing.slots.tooClose"));
    if (timeProblem === "soon" && scheduled) return setProblem(t("employer.interviewing.schedule.soon"));
    if (timeProblem) return setProblem(t(`employer.invites.errors.${timeProblem}`));
    const url = meetingUrl.trim();
    if (format === "online" && url && !isHttpsLink(url)) return setProblem(t("employer.invites.errors.url"));
    try {
      // "Suggest another time" is the waiting (or accepted) invitation cancelled and a new one sent.
      if (replacing) await cancel.mutateAsync(replacing.id);
      await create.mutateAsync({
        slots: startsAts.map((startsAt) => ({ startsAt, durationMinutes: duration })),
        format,
        meetingUrl: format === "online" ? url || null : null,
        location: format === "in_person" ? location.trim() || null : null,
        note: note.trim() || null,
      });
      announce(scheduled ? t("employer.interviewing.schedule.saved") : t("employer.invites.sent"));
      onDone();
    } catch (error) {
      setProblem(errorMessage(i18n, error));
    }
  };

  const label = "text-[0.9375rem] font-semibold";
  return (
    <form onSubmit={(event) => void submit(event)} className="mt-4 space-y-4">
      <h3 className="text-lg font-semibold">
        {scheduled
          ? t("employer.interviewing.schedule.title")
          : replacing
            ? t("employer.invites.another")
            : t("employer.invites.formTitle")}
      </h3>
      {scheduled && <p className="text-[0.9375rem] text-ink-2">{t("employer.interviewing.schedule.lead")}</p>}
      <fieldset aria-describedby={scheduled ? undefined : ids.slots} className="space-y-3">
        <legend className={label}>{scheduled ? t("interviews.form.time") : t("employer.interviewing.slots.title")}</legend>
        {!scheduled && (
          <p id={ids.slots} className="text-sm text-ink-3">
            {t("employer.interviewing.slots.hint")}
          </p>
        )}
        {rows.map((row, index) => (
          <SlotFields
            key={row.key}
            row={row}
            n={index + 1}
            labelled={rows.length > 1}
            onChange={(patch) => setRow(row.key, patch)}
            onRemove={rows.length > 1 ? () => setRows((all) => all.filter((r) => r.key !== row.key)) : undefined}
          />
        ))}
        {!scheduled && rows.length < SLOTS_MAX && (
          <button
            type="button"
            onClick={() => {
              setRows((all) => [...all, { key: nextKey, date: all.at(-1)?.date ?? "", time: "" }]);
              setNextKey((k) => k + 1);
            }}
            className="inline-flex min-h-11 cursor-pointer items-center rounded-full bg-canvas px-4 text-[0.9375rem] font-semibold text-ink-2 transition-colors duration-200 hover:bg-lime-soft hover:text-ink"
          >
            <span aria-hidden="true" className="mr-1">
              +
            </span>
            {t("employer.interviewing.slots.add")}
          </button>
        )}
      </fieldset>
      <div>
        <label htmlFor={ids.duration} className={label}>
          {t("interviews.form.duration")}
        </label>
        <select id={ids.duration} value={duration} onChange={(e) => setDuration(Number(e.target.value))} className={cn(fieldClass, "mt-2")}>
          {INVITE_DURATIONS.map((n) => (
            <option key={n} value={n}>
              {t("interviews.minutes", { count: n })}
            </option>
          ))}
        </select>
      </div>
      <div role="group" aria-labelledby={ids.format}>
        <p id={ids.format} className={label}>
          {t("interviews.form.format")}
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          {FORMATS.map((name) => (
            <button
              key={name}
              type="button"
              aria-pressed={format === name}
              onClick={() => setFormat(name)}
              className={cn(
                "inline-flex min-h-11 cursor-pointer items-center rounded-full px-4 text-[0.9375rem] font-semibold transition-colors duration-200",
                format === name ? "bg-ink text-white" : "bg-canvas text-ink-2 hover:bg-lime-soft hover:text-ink",
              )}
            >
              {t(`interviews.format.${name}`)}
            </button>
          ))}
        </div>
      </div>
      {format === "online" && (
        <div>
          <label htmlFor={ids.url} className={label}>
            {t("interviews.form.meetingUrl")}
          </label>
          <input
            id={ids.url}
            type="url"
            inputMode="url"
            maxLength={500}
            placeholder="https://"
            value={meetingUrl}
            onChange={(e) => setMeetingUrl(e.target.value)}
            className={cn(fieldClass, "mt-2")}
          />
        </div>
      )}
      {format === "in_person" && (
        <div>
          <label htmlFor={ids.location} className={label}>
            {t("interviews.form.location")}
          </label>
          <input
            id={ids.location}
            maxLength={300}
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            className={cn(fieldClass, "mt-2")}
          />
        </div>
      )}
      <div>
        <label htmlFor={ids.note} className={label}>
          {t("employer.invites.note")}
        </label>
        <textarea
          id={ids.note}
          rows={3}
          maxLength={500}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          className={cn(fieldClass, "mt-2 min-h-24 py-3")}
        />
        <p className="mt-1 text-sm text-ink-3">{t("employer.invites.noteHint")}</p>
      </div>
      {problem && (
        <p role="alert" className="text-sm text-danger">
          {problem}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" busy={create.isPending || cancel.isPending}>
          {scheduled ? t("employer.interviewing.schedule.save") : t("employer.invites.send")}
        </Button>
        <button type="button" onClick={onDone} className="min-h-11 px-2 font-semibold text-ink-2 hover:text-ink">
          {t("employer.invites.close")}
        </button>
      </div>
      {!scheduled && <p className="text-sm text-ink-3">{t("employer.invites.told")}</p>}
    </form>
  );
}

/** The applicant's interview: the invitation in play and its answer, invite, cancel, or suggest another time. */
export function InvitePanel({
  companyId,
  submission,
  readOnly,
  canChooseInterviewers = !readOnly,
}: {
  companyId: string;
  submission: Submission;
  readOnly: boolean;
  /** H12: owners and recruiters choose who takes part. */
  canChooseInterviewers?: boolean;
}) {
  // H7: for someone the team added, the interview is booked here at the time agreed with them; nobody is messaged.
  const scheduled = submission.source === "added";
  const i18n = useI18n();
  const { t } = i18n;
  const cancel = useCancelInvite(companyId, submission.id);
  const [form, setForm] = useState<"closed" | "new" | "replace">("closed");
  const live = liveInvite(submission.invites);
  const shown = live ?? submission.invites[0];
  const earlier = submission.invites.filter((invite) => invite !== shown);
  const canAct = !readOnly && !isFinal(submission.stage);
  return (
    <section className="rounded-card bg-surface p-6">
      <h2 className="text-xl font-semibold">{t("employer.invites.title")}</h2>
      <div className="mt-4">
        {shown ? <InviteLine invite={shown} companyId={companyId} /> : <p className="text-ink-2">{t("employer.invites.none")}</p>}
      </div>
      {live?.meetingUrl && <p className="mt-2 text-sm break-all text-ink-3">{live.meetingUrl}</p>}
      {live?.location && <p className="mt-2 text-sm wrap-break-word text-ink-3">{live.location}</p>}
      {live && (
        <InviteInterviewers
          key={live.id}
          companyId={companyId}
          submissionId={submission.id}
          invite={live}
          canEdit={canChooseInterviewers && !isFinal(submission.stage)}
        />
      )}
      {canAct && form === "closed" && (
        <div className="mt-4 flex flex-wrap gap-2">
          {live ? (
            <>
              <Button variant="secondary" className="bg-canvas" onClick={() => setForm("replace")}>
                {t("employer.invites.another")}
              </Button>
              <ConfirmAction
                trigger={
                  <Button variant="secondary" className="bg-canvas">
                    {live.status === "accepted" ? t("employer.invites.cancelInterview") : t("employer.invites.cancelInvite")}
                  </Button>
                }
                title={t("employer.invites.confirmTitle")}
                body={t("employer.invites.confirmBody")}
                action={t("employer.invites.confirmAction")}
                busy={cancel.isPending}
                onConfirm={() => cancel.mutate(live.id, { onSuccess: () => announce(t("employer.invites.cancelled")) })}
              />
            </>
          ) : (
            <Button onClick={() => setForm("new")}>
              {scheduled ? t("employer.interviewing.schedule.open") : t("employer.invites.invite")}
            </Button>
          )}
        </div>
      )}
      {cancel.error && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {errorMessage(i18n, cancel.error)}
        </p>
      )}
      {canAct && form !== "closed" && (
        <InviteForm
          key={form}
          companyId={companyId}
          submissionId={submission.id}
          replacing={form === "replace" ? live : undefined}
          scheduled={scheduled}
          onDone={() => setForm("closed")}
        />
      )}
      {earlier.length > 0 && (
        <details className="mt-5">
          <summary className="min-h-11 cursor-pointer py-2 text-[0.9375rem] font-semibold text-ink-2">
            {t("employer.invites.earlier")}
          </summary>
          <ul className="mt-2 space-y-3">
            {earlier.slice(0, 5).map((invite) => (
              <li key={invite.id}>
                <InviteLine invite={invite} />
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
