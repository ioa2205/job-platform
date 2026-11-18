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
import {
  INVITE_DURATIONS,
  inviteTimeProblem,
  isHttpsLink,
  liveInvite,
  useCancelInvite,
  useCreateInvite,
  type EmployerInvite,
  type InviteFormat,
} from "./invites";
import { isFinal, type Submission } from "./submissions";

const FORMATS: readonly InviteFormat[] = ["online", "in_person", "phone"];

function InviteLine({ invite }: { invite: EmployerInvite }) {
  const { t, locale } = useI18n();
  const status =
    invite.status === "declined"
      ? t("employer.invites.status.declined", {
          reason: t(`employer.invites.declineReason.${invite.declineReason ?? "time"}`),
        })
      : t(`employer.invites.status.${invite.status}`);
  const open = invite.status === "proposed" || invite.status === "accepted";
  return (
    <div>
      <p className="font-semibold wrap-break-word">
        {t("employer.invites.when", {
          day: formatDay(invite.startsAt, locale),
          time: formatTime(invite.startsAt, locale),
          format: t(`interviews.format.${invite.format}`),
        })}
      </p>
      <p className={cn("mt-1 inline-flex items-center gap-2 text-[0.9375rem]", open ? "text-apricot-ink" : "text-ink-3")}>
        <span aria-hidden="true" className={cn("size-1.5 shrink-0 rounded-full", open ? "bg-apricot" : "bg-ink-4")} />
        {status}
      </p>
    </div>
  );
}

/** The fields and checks of the candidate's own interview form, for the employer's invitation. */
function InviteForm({
  companyId,
  submissionId,
  replacing,
  onDone,
}: {
  companyId: string;
  submissionId: string;
  replacing: EmployerInvite | undefined;
  onDone: () => void;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const create = useCreateInvite(companyId, submissionId);
  const cancel = useCancelInvite(companyId, submissionId);
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [duration, setDuration] = useState<number>(45);
  const [format, setFormat] = useState<InviteFormat>("online");
  const [meetingUrl, setMeetingUrl] = useState("");
  const [location, setLocation] = useState("");
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const ids = { date: useId(), time: useId(), duration: useId(), url: useId(), location: useId(), note: useId(), format: useId() };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setProblem(null);
    const startsAt = toStartsAt(date, time);
    const timeProblem = inviteTimeProblem(startsAt, Date.now());
    if (timeProblem) return setProblem(t(`employer.invites.errors.${timeProblem}`));
    const url = meetingUrl.trim();
    if (format === "online" && url && !isHttpsLink(url)) return setProblem(t("employer.invites.errors.url"));
    try {
      // "Suggest another time" is the waiting (or accepted) invitation cancelled and a new one sent.
      if (replacing) await cancel.mutateAsync(replacing.id);
      await create.mutateAsync({
        startsAt,
        durationMinutes: duration,
        format,
        meetingUrl: format === "online" ? url || null : null,
        location: format === "in_person" ? location.trim() || null : null,
        note: note.trim() || null,
      });
      announce(t("employer.invites.sent"));
      onDone();
    } catch (error) {
      setProblem(errorMessage(i18n, error));
    }
  };

  const label = "text-[0.9375rem] font-semibold";
  return (
    <form onSubmit={(event) => void submit(event)} className="mt-4 space-y-4">
      <h3 className="text-lg font-semibold">{replacing ? t("employer.invites.another") : t("employer.invites.formTitle")}</h3>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="min-w-0">
          <label htmlFor={ids.date} className={label}>
            {t("interviews.form.date")}
          </label>
          <input
            id={ids.date}
            type="date"
            required
            value={date}
            onChange={(e) => setDate(e.target.value)}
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
            value={time}
            onChange={(e) => setTime(e.target.value)}
            className={cn(fieldClass, "mt-2")}
          />
        </div>
      </div>
      <div>
        <label htmlFor={ids.duration} className={label}>
          {t("interviews.form.duration")}
        </label>
        <select
          id={ids.duration}
          value={duration}
          onChange={(e) => setDuration(Number(e.target.value))}
          className={cn(fieldClass, "mt-2")}
        >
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
          {t("employer.invites.send")}
        </Button>
        <button type="button" onClick={onDone} className="min-h-11 px-2 font-semibold text-ink-2 hover:text-ink">
          {t("employer.invites.close")}
        </button>
      </div>
      <p className="text-sm text-ink-3">{t("employer.invites.told")}</p>
    </form>
  );
}

/** The applicant's interview: the invitation in play and its answer, invite, cancel, or suggest another time. */
export function InvitePanel({ companyId, submission, readOnly }: { companyId: string; submission: Submission; readOnly: boolean }) {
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
      <div className="mt-4">{shown ? <InviteLine invite={shown} /> : <p className="text-ink-2">{t("employer.invites.none")}</p>}</div>
      {live?.meetingUrl && <p className="mt-2 text-sm break-all text-ink-3">{live.meetingUrl}</p>}
      {live?.location && <p className="mt-2 text-sm wrap-break-word text-ink-3">{live.location}</p>}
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
            <Button onClick={() => setForm("new")}>{t("employer.invites.invite")}</Button>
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
          onDone={() => setForm("closed")}
        />
      )}
      {earlier.length > 0 && (
        <details className="mt-5">
          <summary className="min-h-11 cursor-pointer py-2 text-[0.9375rem] font-semibold text-ink-2">{t("employer.invites.earlier")}</summary>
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
