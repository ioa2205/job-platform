import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import type { Interview } from "@/api/types";
import { Button } from "@/components/Button";
import { applicationsListOptions } from "@/features/applications/queries";
import { FormRow, ToggleChip } from "@/features/onboarding/parts";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { errorMessage } from "@/lib/errorMessage";
import { toStartsAt } from "./interviews";
import { useCreateInterview, useUpdateInterview } from "./queries";

const dateInput = (iso: string) => {
  const date = new Date(iso);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};
const timeInput = (iso: string) => {
  const date = new Date(iso);
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
};

export function InterviewForm({
  interview,
  applicationId,
  onSaved,
}: {
  interview?: Interview;
  applicationId?: string;
  onSaved?: () => void;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const navigate = useNavigate();
  const applications = useQuery(applicationsListOptions);
  const create = useCreateInterview();
  const update = useUpdateInterview(interview?.id ?? "");
  const [linked, setLinked] = useState(interview?.applicationId ?? applicationId ?? "");
  const [title, setTitle] = useState(interview?.title ?? "");
  const [company, setCompany] = useState(interview?.company ?? "");
  const [date, setDate] = useState(interview ? dateInput(interview.startsAt) : "");
  const [time, setTime] = useState(interview ? timeInput(interview.startsAt) : "");
  const [duration, setDuration] = useState(interview?.durationMinutes ?? 45);
  const [format, setFormat] = useState<Interview["format"]>(interview?.format ?? "online");
  const [meetingUrl, setMeetingUrl] = useState(interview?.meetingUrl ?? "");
  const [location, setLocation] = useState(interview?.location ?? "");
  const [contactName, setContactName] = useState(interview?.contactName ?? "");
  const [notes, setNotes] = useState(interview?.notes ?? "");
  const [problem, setProblem] = useState<string | null>(null);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!linked && !title.trim()) return setProblem(t("errors.title_required"));
    const input = {
      startsAt: toStartsAt(date, time),
      durationMinutes: duration,
      format,
      meetingUrl: format === "online" ? meetingUrl.trim() || null : null,
      location: format === "in_person" ? location.trim() || null : null,
      contactName: contactName.trim() || null,
      notes: notes.trim() || null,
    };
    const onError = (error: unknown) => setProblem(errorMessage(i18n, error));
    if (interview)
      update.mutate(
        { ...input, title: title.trim(), company: company.trim() || null },
        {
          onSuccess: () => {
            announce(t("interviews.saved"));
            onSaved?.();
            void navigate({ to: "/interviews/$interviewId", params: { interviewId: interview.id } });
          },
          onError,
        },
      );
    else
      create.mutate(
        {
          ...input,
          title: linked ? undefined : title.trim(),
          company: linked ? undefined : company.trim() || null,
          applicationId: linked || null,
        },
        {
          onSuccess: ({ interview: created }) => {
            announce(t("interviews.added"));
            void navigate({ to: "/interviews/$interviewId", params: { interviewId: created.id } });
          },
          onError,
        },
      );
  };
  return (
    <form onSubmit={submit} className="mx-auto max-w-4xl">
      {!interview && (
        <FormRow label={t("interviews.form.application")}>
          <select
            aria-label={t("interviews.form.application")}
            value={linked}
            onChange={(e) => setLinked(e.target.value)}
            className="h-12 w-full rounded-panel bg-surface px-4"
          >
            <option value="">{t("interviews.form.notLinked")}</option>
            {applications.data?.items
              .filter((item) => ["submitted", "viewed", "responded", "interview"].includes(item.status))
              .map((item) => (
                <option key={item.id} value={item.id}>
                  {item.vacancy.title} · {item.vacancy.company}
                </option>
              ))}
          </select>
          {applications.error && (
            <p role="alert" className="mt-2 text-sm text-danger">
              {errorMessage(i18n, applications.error)}{" "}
              <button type="button" className="min-h-11 font-semibold underline" onClick={() => void applications.refetch()}>
                {t("states.retry")}
              </button>
            </p>
          )}
        </FormRow>
      )}
      {!linked && (
        <>
          <FormRow label={t("interviews.form.title")}>
            <input
              aria-label={t("interviews.form.title")}
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={200}
              className="h-12 w-full rounded-panel bg-surface px-4"
            />
          </FormRow>
          <FormRow label={t("interviews.form.company")}>
            <input
              aria-label={t("interviews.form.company")}
              value={company}
              onChange={(e) => setCompany(e.target.value)}
              maxLength={200}
              className="h-12 w-full rounded-panel bg-surface px-4"
            />
          </FormRow>
        </>
      )}
      <FormRow label={t("interviews.form.date")}>
        <input
          aria-label={t("interviews.form.date")}
          type="date"
          required
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className="h-12 w-full rounded-panel bg-surface px-4"
        />
      </FormRow>
      <FormRow label={t("interviews.form.time")}>
        <input
          aria-label={t("interviews.form.time")}
          type="time"
          required
          value={time}
          onChange={(e) => setTime(e.target.value)}
          className="h-12 w-full rounded-panel bg-surface px-4"
        />
      </FormRow>
      <FormRow label={t("interviews.form.duration")}>
        <select
          aria-label={t("interviews.form.duration")}
          value={duration}
          onChange={(e) => setDuration(Number(e.target.value))}
          className="h-12 w-full rounded-panel bg-surface px-4"
        >
          {[15, 30, 45, 60, 90].map((n) => (
            <option key={n} value={n}>
              {t("interviews.minutes", { count: n })}
            </option>
          ))}
        </select>
      </FormRow>
      <FormRow label={t("interviews.form.format")}>
        <div className="flex flex-wrap gap-2">
          {(["online", "in_person", "phone"] as const).map((name) => (
            <ToggleChip key={name} pressed={format === name} onChange={() => setFormat(name)}>
              {t(`interviews.format.${name}`)}
            </ToggleChip>
          ))}
        </div>
      </FormRow>
      {format === "online" && (
        <FormRow label={t("interviews.form.meetingUrl")}>
          <input
            aria-label={t("interviews.form.meetingUrl")}
            type="url"
            value={meetingUrl}
            onChange={(e) => setMeetingUrl(e.target.value)}
            className="h-12 w-full rounded-panel bg-surface px-4"
          />
        </FormRow>
      )}
      {format === "in_person" && (
        <FormRow label={t("interviews.form.location")}>
          <input
            aria-label={t("interviews.form.location")}
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            className="h-12 w-full rounded-panel bg-surface px-4"
          />
        </FormRow>
      )}
      <FormRow label={t("interviews.form.contact")}>
        <input
          aria-label={t("interviews.form.contact")}
          value={contactName}
          onChange={(e) => setContactName(e.target.value)}
          className="h-12 w-full rounded-panel bg-surface px-4"
        />
      </FormRow>
      <FormRow label={t("interviews.form.notes")}>
        <textarea
          aria-label={t("interviews.form.notes")}
          rows={4}
          maxLength={3000}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          className="w-full rounded-panel bg-surface p-4"
        />
      </FormRow>
      {problem && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {problem}
        </p>
      )}
      <div className="sticky bottom-0 mt-8 flex items-center justify-between gap-3 bg-canvas py-4 sm:static">
        <Link
          to={interview ? "/interviews/$interviewId" : "/interviews"}
          params={interview ? { interviewId: interview.id } : undefined}
          className="min-h-11 py-3 font-semibold text-ink-2"
        >
          {t("onboarding.facts.cancel")}
        </Link>
        <Button type="submit" busy={create.isPending || update.isPending}>
          {t("onboarding.facts.save")}
        </Button>
      </div>
    </form>
  );
}
