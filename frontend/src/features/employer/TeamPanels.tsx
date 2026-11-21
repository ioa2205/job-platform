/**
 * Working as a team on the applicant and vacancy pages (HIRING_PLAN.md H12): who looks after an applicant, the team's
 * notes with @mentions, the interviewers on an interview, a vacancy's owner and team, and its activity. Each shows
 * only once the company has two or more members (the notes thread always shows: one person keeps notes too).
 */
import { useQuery } from "@tanstack/react-query";
import { useId, useRef, useState, type KeyboardEvent } from "react";
import { Button } from "@/components/Button";
import { EmptyState, QueryState, Skeleton } from "@/components/States";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { cn } from "@/lib/cn";
import { formatDay, formatTime } from "@/lib/dates";
import { errorMessage } from "@/lib/errorMessage";
import { fieldClass } from "./CompanyForm";
import type { Submission } from "./submissions";
import {
  activityLine,
  activityQueryOptions,
  isDeciding,
  isTeam,
  keptMentions,
  memberName,
  mentionAt,
  NOTE_MAX,
  suggestions,
  useAddNote,
  useAssign,
  useDeleteNote,
  useSetInterviewers,
  useMembers,
  useSetPostingTeam,
} from "./teamwork";
import type { Member } from "./types";

const selectClass = "min-h-11 w-full max-w-full cursor-pointer rounded-full bg-canvas px-4 text-[0.9375rem] font-semibold text-ink";

/** Who looks after this applicant: any colleague, chosen by owners and recruiters. */
export function AssigneePanel({
  companyId,
  submission,
  me,
  canEdit,
}: {
  companyId: string;
  submission: Submission;
  me: string;
  canEdit: boolean;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const id = useId();
  const members = useMembers(companyId).data;
  const assign = useAssign(companyId, submission.id);
  if (!isTeam(members)) return null;
  const label = (m: Member) =>
    m.userId === me
      ? t("teamwork.assignee.me", { name: memberName(m, t("employer.team.noName")) })
      : memberName(m, t("employer.team.noName"));
  const current = members!.find((m) => m.userId === submission.assigneeUserId);
  return (
    <section className="rounded-card bg-surface p-6">
      <h2 className="text-xl font-semibold">{t("teamwork.assignee.title")}</h2>
      {canEdit ? (
        <>
          <label htmlFor={id} className="mt-3 block text-sm text-ink-3">
            {t("teamwork.assignee.label")}
          </label>
          <select
            id={id}
            className={cn(selectClass, "mt-2")}
            value={submission.assigneeUserId ?? ""}
            disabled={assign.isPending}
            onChange={(event) => {
              const userId = event.target.value || null;
              const chosen = members!.find((m) => m.userId === userId);
              assign.mutate(userId, {
                onSuccess: () =>
                  announce(
                    chosen
                      ? t("teamwork.assignee.saved", { name: memberName(chosen, t("employer.team.noName")) })
                      : t("teamwork.assignee.cleared"),
                  ),
              });
            }}
          >
            <option value="">{t("teamwork.assignee.nobody")}</option>
            {members!.map((m) => (
              <option key={m.userId} value={m.userId}>
                {label(m)} · {t(`employer.roles.${m.role}`)}
              </option>
            ))}
          </select>
        </>
      ) : (
        <p className="mt-3 font-semibold">{current ? label(current) : t("teamwork.assignee.nobody")}</p>
      )}
      {assign.error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {errorMessage(i18n, assign.error)}
        </p>
      )}
    </section>
  );
}

/**
 * The team's notes, oldest first, and a box to add one. Typing `@` offers colleagues who can open this applicant
 * (owners, recruiters, and the interviewer it is given to); arrows choose, Enter or Tab inserts, Escape closes.
 */
export function NotesThread({
  companyId,
  submission,
  me,
  readOnly,
}: {
  companyId: string;
  submission: Submission;
  me: string;
  readOnly: boolean;
}) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const id = useId();
  const members = useMembers(companyId).data ?? [];
  const add = useAddNote(companyId, submission.id);
  const remove = useDeleteNote(companyId, submission.id);
  const [text, setText] = useState("");
  const [chosen, setChosen] = useState<Member[]>([]);
  const [caret, setCaret] = useState(0);
  const [active, setActive] = useState(0);
  const [closed, setClosed] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const invited = new Set(
    submission.invites.filter((i) => i.status === "proposed" || i.status === "accepted").flatMap((i) => i.interviewerIds),
  );
  const canOpen = (m: Member) => isDeciding(m.role) || m.userId === submission.assigneeUserId || invited.has(m.userId);
  const at = isTeam(members) && !closed ? mentionAt(text, caret) : null;
  const options = at ? suggestions(members, at.query, me, canOpen) : [];
  const listId = `${id}-mentions`;

  function insert(member: Member) {
    if (!at) return;
    const name = member.displayName!.trim();
    const next = `${text.slice(0, at.start)}@${name} ${text.slice(caret)}`;
    const position = at.start + name.length + 2;
    setText(next);
    setChosen((list) => (list.some((m) => m.userId === member.userId) ? list : [...list, member]));
    setCaret(position);
    setActive(0);
    requestAnimationFrame(() => {
      box.current?.focus();
      box.current?.setSelectionRange(position, position);
    });
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (!options.length) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setActive((i) => (i + (event.key === "ArrowDown" ? 1 : options.length - 1)) % options.length);
    } else if (event.key === "Enter" || event.key === "Tab") {
      event.preventDefault();
      insert(options[Math.min(active, options.length - 1)]!);
    } else if (event.key === "Escape") {
      event.preventDefault();
      setClosed(true);
    }
  }

  function submit() {
    add.mutate(
      { body: text, mentions: keptMentions(text, chosen) },
      {
        onSuccess: () => {
          setText("");
          setChosen([]);
          announce(t("teamwork.notes.added"));
        },
      },
    );
  }

  const error = add.error ?? remove.error;
  return (
    <section className="rounded-card bg-surface p-6" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="text-xl font-semibold">
        {t("teamwork.notes.title")}
      </h2>
      <p className="mt-1 text-sm text-ink-3">{t("teamwork.notes.hint")}</p>
      {submission.notes.length ? (
        <ol className="mt-4 space-y-4">
          {submission.notes.map((note) => (
            <li key={note.id} className="rounded-panel bg-canvas px-4 py-3">
              <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
                <span className="font-semibold">
                  {note.authorName ?? t("teamwork.notes.formerColleague")}
                  {note.mine && <span className="font-normal text-ink-3"> · {t("teamwork.notes.you")}</span>}
                </span>
                <span className="text-ink-3">
                  {formatDay(note.createdAt, locale)} {formatTime(note.createdAt, locale)}
                </span>
              </p>
              <p className="mt-2 leading-relaxed wrap-break-word whitespace-pre-line">{note.body}</p>
              {note.mentions.length > 0 && (
                <p className="mt-2 text-sm text-ink-3">
                  {t("teamwork.notes.mentions", {
                    names: note.mentions.map((m) => m.name ?? t("teamwork.notes.formerColleague")).join(", "),
                  })}
                </p>
              )}
              {note.mine && !readOnly && (
                <button
                  type="button"
                  className="mt-1 min-h-11 cursor-pointer text-sm font-semibold text-ink-2 hover:text-danger disabled:opacity-50"
                  disabled={remove.isPending}
                  onClick={() => remove.mutate(note.id, { onSuccess: () => announce(t("teamwork.notes.deleted")) })}
                >
                  {t("teamwork.notes.delete")}
                </button>
              )}
            </li>
          ))}
        </ol>
      ) : (
        <p className="mt-4 text-ink-2">{t("teamwork.notes.empty")}</p>
      )}
      {!readOnly && (
        <div className="relative mt-4">
          <label htmlFor={id} className="sr-only">
            {t("teamwork.notes.label")}
          </label>
          <textarea
            ref={box}
            id={id}
            value={text}
            maxLength={NOTE_MAX}
            rows={3}
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={options.length > 0}
            aria-controls={options.length ? listId : undefined}
            aria-activedescendant={options.length ? `${listId}-${Math.min(active, options.length - 1)}` : undefined}
            onChange={(event) => {
              setText(event.target.value);
              setCaret(event.target.selectionStart);
              setClosed(false);
              setActive(0);
            }}
            onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
            onKeyDown={onKeyDown}
            className={cn(fieldClass, "min-h-24 py-3")}
          />
          {options.length > 0 && (
            <div
              id={listId}
              role="listbox"
              aria-label={t("teamwork.notes.suggestions")}
              className="absolute z-10 mt-1 w-full max-w-sm overflow-hidden rounded-panel bg-surface py-1 shadow-menu"
            >
              {options.map((m, index) => (
                <div
                  key={m.userId}
                  id={`${listId}-${index}`}
                  role="option"
                  tabIndex={-1}
                  aria-selected={index === Math.min(active, options.length - 1)}
                  onMouseDown={(event) => {
                    event.preventDefault();
                    insert(m);
                  }}
                  className={cn(
                    "flex min-h-11 cursor-pointer items-center justify-between gap-3 px-4 text-[0.9375rem]",
                    index === Math.min(active, options.length - 1) ? "bg-lime-soft text-lime-ink" : "text-ink",
                  )}
                >
                  <span className="truncate font-semibold">{m.displayName}</span>
                  <span className="shrink-0 text-sm text-ink-3">{t(`employer.roles.${m.role}`)}</span>
                </div>
              ))}
            </div>
          )}
          <Button className="mt-3" variant="secondary" disabled={!text.trim()} busy={add.isPending} onClick={submit}>
            {t("teamwork.notes.add")}
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {errorMessage(i18n, error)}
        </p>
      )}
    </section>
  );
}

/** The interviewers on one invitation: names for everyone, a checklist for owners and recruiters. */
export function InviteInterviewers({
  companyId,
  submissionId,
  invite,
  canEdit,
}: {
  companyId: string;
  submissionId: string;
  invite: Submission["invites"][number];
  canEdit: boolean;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const id = useId();
  const members = useMembers(companyId).data;
  const save = useSetInterviewers(companyId, submissionId);
  const [editing, setEditing] = useState(false);
  const [picked, setPicked] = useState<string[]>(invite.interviewerIds);
  if (!isTeam(members)) return null;
  const names = invite.interviewerIds
    .map((uid) => members!.find((m) => m.userId === uid))
    .filter((m): m is Member => !!m)
    .map((m) => memberName(m, t("employer.team.noName")));
  return (
    <div className="mt-4 rounded-panel bg-canvas px-4 py-3">
      <p className="text-sm font-semibold">{t("teamwork.interviewers.title")}</p>
      {!editing && <p className="mt-1 text-[0.9375rem] text-ink-2">{names.length ? names.join(", ") : t("teamwork.interviewers.none")}</p>}
      {canEdit && !editing && (
        <button
          type="button"
          className="mt-1 min-h-11 cursor-pointer text-sm font-semibold text-ink-2 hover:text-ink"
          onClick={() => {
            setPicked(invite.interviewerIds);
            setEditing(true);
          }}
        >
          {t("teamwork.interviewers.edit")}
        </button>
      )}
      {editing && (
        <fieldset className="mt-2 min-w-0">
          <legend className="text-sm text-ink-3">{t("teamwork.interviewers.help")}</legend>
          <div className="mt-2 space-y-1">
            {members!.map((m) => (
              <label key={m.userId} htmlFor={`${id}-${m.userId}`} className="flex min-h-11 cursor-pointer items-center gap-3">
                <input
                  id={`${id}-${m.userId}`}
                  type="checkbox"
                  className="size-5 accent-ink"
                  checked={picked.includes(m.userId)}
                  onChange={(event) =>
                    setPicked((list) => (event.target.checked ? [...list, m.userId] : list.filter((x) => x !== m.userId)))
                  }
                />
                <span className="min-w-0 truncate">{memberName(m, t("employer.team.noName"))}</span>
                <span className="shrink-0 text-sm text-ink-3">{t(`employer.roles.${m.role}`)}</span>
              </label>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              size="sm"
              busy={save.isPending}
              onClick={() =>
                save.mutate(
                  { inviteId: invite.id, userIds: picked },
                  {
                    onSuccess: () => {
                      setEditing(false);
                      announce(t("teamwork.interviewers.saved"));
                    },
                  },
                )
              }
            >
              {t("teamwork.interviewers.save")}
            </Button>
            <Button size="sm" variant="quiet" onClick={() => setEditing(false)}>
              {t("teamwork.interviewers.cancel")}
            </Button>
          </div>
        </fieldset>
      )}
      {save.error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {errorMessage(i18n, save.error)}
        </p>
      )}
    </div>
  );
}

/** A vacancy's owner and team, among owners and recruiters. Nobody chosen means every owner and recruiter hears. */
export function VacancyTeam({
  companyId,
  postingId,
  ownerUserId,
  team,
  canEdit,
}: {
  companyId: string;
  postingId: string;
  ownerUserId: string | null;
  team: readonly string[];
  canEdit: boolean;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const id = useId();
  const members = useMembers(companyId).data;
  const save = useSetPostingTeam(companyId, postingId);
  const [editing, setEditing] = useState(false);
  const [owner, setOwner] = useState<string>(ownerUserId ?? "");
  const [picked, setPicked] = useState<string[]>([...team]);
  if (!isTeam(members)) return null;
  const deciders = members!.filter((m) => isDeciding(m.role));
  const name = (uid: string | null) => {
    const m = members!.find((x) => x.userId === uid);
    return m && isDeciding(m.role) ? memberName(m, t("employer.team.noName")) : null;
  };
  const ownerName = name(ownerUserId);
  const teamNames = team.map(name).filter((n): n is string => !!n);
  return (
    <section aria-labelledby={`${id}-title`} className="rounded-card bg-surface p-6">
      <h2 id={`${id}-title`} className="text-xl font-semibold">
        {t("teamwork.vacancy.title")}
      </h2>
      <p className="mt-1 text-sm leading-relaxed text-ink-3">{t("teamwork.vacancy.lead")}</p>
      {!editing ? (
        <>
          {ownerName || teamNames.length ? (
            <dl className="mt-4 space-y-2 text-[0.9375rem]">
              <div className="flex flex-wrap gap-x-2">
                <dt className="text-ink-3">{t("teamwork.vacancy.owner")}:</dt>
                <dd className="font-semibold">{ownerName ?? t("teamwork.vacancy.nobody")}</dd>
              </div>
              {teamNames.length > 0 && (
                <div className="flex flex-wrap gap-x-2">
                  <dt className="text-ink-3">{t("teamwork.vacancy.team")}:</dt>
                  <dd className="font-semibold wrap-break-word">{teamNames.join(", ")}</dd>
                </div>
              )}
            </dl>
          ) : (
            <p className="mt-4 text-ink-2">{t("teamwork.vacancy.everyone")}</p>
          )}
          {canEdit && (
            <Button
              className="mt-4"
              size="sm"
              variant="secondary"
              onClick={() => {
                setOwner(ownerUserId ?? "");
                setPicked([...team]);
                setEditing(true);
              }}
            >
              {t("teamwork.vacancy.edit")}
            </Button>
          )}
        </>
      ) : (
        <div className="mt-4 space-y-4">
          <div>
            <label htmlFor={`${id}-owner`} className="text-sm font-semibold">
              {t("teamwork.vacancy.owner")}
            </label>
            <select id={`${id}-owner`} className={cn(selectClass, "mt-2")} value={owner} onChange={(e) => setOwner(e.target.value)}>
              <option value="">{t("teamwork.vacancy.nobody")}</option>
              {deciders.map((m) => (
                <option key={m.userId} value={m.userId}>
                  {memberName(m, t("employer.team.noName"))}
                </option>
              ))}
            </select>
          </div>
          <fieldset className="min-w-0">
            <legend className="text-sm font-semibold">{t("teamwork.vacancy.team")}</legend>
            <div className="mt-2 space-y-1">
              {deciders
                .filter((m) => m.userId !== owner)
                .map((m) => (
                  <label key={m.userId} htmlFor={`${id}-${m.userId}`} className="flex min-h-11 cursor-pointer items-center gap-3">
                    <input
                      id={`${id}-${m.userId}`}
                      type="checkbox"
                      className="size-5 accent-ink"
                      checked={picked.includes(m.userId)}
                      onChange={(e) => setPicked((list) => (e.target.checked ? [...list, m.userId] : list.filter((x) => x !== m.userId)))}
                    />
                    <span className="min-w-0 truncate">{memberName(m, t("employer.team.noName"))}</span>
                  </label>
                ))}
            </div>
          </fieldset>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              busy={save.isPending}
              onClick={() =>
                save.mutate(
                  { ownerUserId: owner || null, team: picked.filter((x) => x !== owner) },
                  {
                    onSuccess: () => {
                      setEditing(false);
                      announce(t("teamwork.vacancy.saved"));
                    },
                  },
                )
              }
            >
              {t("teamwork.vacancy.save")}
            </Button>
            <Button size="sm" variant="quiet" onClick={() => setEditing(false)}>
              {t("teamwork.vacancy.cancel")}
            </Button>
          </div>
        </div>
      )}
      {save.error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {errorMessage(i18n, save.error)}
        </p>
      )}
    </section>
  );
}

/** What the team did on this vacancy, newest first. Owners and recruiters only; never a note's text. */
export function VacancyActivity({ companyId, postingId }: { companyId: string; postingId: string }) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const id = useId();
  const members = useMembers(companyId).data;
  const query = useQuery({ ...activityQueryOptions(companyId, postingId), enabled: isTeam(members) });
  if (!isTeam(members)) return null;
  return (
    <section aria-labelledby={`${id}-title`} className="rounded-card bg-surface p-6">
      <h2 id={`${id}-title`} className="text-xl font-semibold">
        {t("teamwork.activity.title")}
      </h2>
      <p className="mt-1 text-sm text-ink-3">{t("teamwork.activity.lead")}</p>
      <QueryState query={query} loading={<Skeleton className="mt-4 h-24" />}>
        {(items) =>
          items.length ? (
            <ol className="mt-4 space-y-3">
              {items.slice(0, 30).map((item) => (
                <li key={item.id} className="text-[0.9375rem]">
                  <span className="wrap-break-word">{activityLine(item, i18n)}</span>
                  <span className="block text-sm text-ink-3">
                    {formatDay(item.at, locale)} {formatTime(item.at, locale)}
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <div className="mt-4">
              <EmptyState title={t("teamwork.activity.empty")} />
            </div>
          )
        }
      </QueryState>
    </section>
  );
}
