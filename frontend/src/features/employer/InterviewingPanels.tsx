/**
 * The applicant page's interview follow-up (HIRING_PLAN.md H7 frontend 3): "How did it go?", the interview kit
 * (print-friendly), each interviewer's feedback and the team's summary, and the offer with its state. All of it comes
 * from one `…/interviewing` request; only the team sees it.
 */
import { useQuery } from "@tanstack/react-query";
import { useId, useState, type FormEvent } from "react";
import { Button } from "@/components/Button";
import { Skeleton } from "@/components/States";
import { ConfirmAction } from "@/features/interviews/ConfirmAction";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { cn } from "@/lib/cn";
import { formatDay } from "@/lib/dates";
import { errorMessage } from "@/lib/errorMessage";
import { useNow } from "@/lib/useNow";
import { fieldClass } from "./CompanyForm";
import {
  dayIso,
  interviewingOptions,
  localDay,
  needsOutcome,
  offerPay,
  offerProblem,
  OUTCOMES,
  OVERALLS,
  RATINGS,
  useBuildKit,
  useRecordOutcome,
  useSaveFeedback,
  useSendOffer,
  useWithdrawOffer,
  type Feedback,
  type Interviewing,
  type Kit,
  type Offer,
  type OfferInput,
  type Outcome,
  type Overall,
  type Rating,
} from "./interviewing";
import { isFinal, type Submission } from "./submissions";
import "./kit-print.css";

type Invite = Submission["invites"][number];
const DAY = 86_400_000;
const label = "text-[0.9375rem] font-semibold";
const chip = (on: boolean) =>
  cn(
    "inline-flex min-h-11 cursor-pointer items-center rounded-full px-4 text-[0.9375rem] font-semibold transition-colors duration-200 disabled:cursor-default disabled:opacity-60",
    on ? "bg-ink text-white" : "bg-canvas text-ink-2 hover:bg-lime-soft hover:text-ink",
  );
const selectClass = "min-h-11 w-full max-w-full cursor-pointer rounded-full bg-canvas px-4 text-[0.9375rem] font-semibold text-ink";

// ── How did it go? ──────────────────────────────────────────────────────────

/** Asked once an agreed interview has started; the answer stays with the company ("Didn't come" included). */
function OutcomePrompt({ companyId, submission, readOnly }: { companyId: string; submission: Submission; readOnly: boolean }) {
  const i18n = useI18n();
  const { t } = i18n;
  const record = useRecordOutcome(companyId, submission.id);
  const [saved, setSaved] = useState<{ inviteId: string; outcome: Outcome } | null>(null);
  const now = useNow(60_000);
  const invite = submission.invites.find((i) => needsOutcome(i, now));
  if (readOnly || isFinal(submission.stage) || (!invite && !saved)) return null;
  return (
    <section aria-live="polite" className="rounded-card bg-apricot-soft p-6 text-apricot-ink">
      <h2 className="text-xl font-semibold">{t("employer.interviewing.outcome.title")}</h2>
      {saved ? (
        <>
          <p className="mt-3 font-semibold">
            {t("employer.interviewing.outcome.saved", { outcome: t(`employer.interviewing.outcome.${saved.outcome}`) })}
          </p>
          <p className="mt-1 text-[0.9375rem]">{t(`employer.interviewing.outcome.next.${saved.outcome}`)}</p>
        </>
      ) : (
        invite && (
          <>
            <div className="mt-4 flex flex-wrap gap-2">
              {OUTCOMES.map((outcome) => (
                <Button
                  key={outcome}
                  variant="secondary"
                  className="bg-surface"
                  busy={record.isPending && record.variables?.outcome === outcome}
                  disabled={record.isPending}
                  onClick={() =>
                    record.mutate(
                      { inviteId: invite.id, outcome },
                      {
                        onSuccess: () => {
                          setSaved({ inviteId: invite.id, outcome });
                          announce(t("employer.interviewing.outcome.saved", { outcome: t(`employer.interviewing.outcome.${outcome}`) }));
                        },
                      },
                    )
                  }
                >
                  {t(`employer.interviewing.outcome.${outcome}`)}
                </Button>
              ))}
            </div>
            <p className="mt-3 text-sm">{t("employer.interviewing.outcome.noShowHint")}</p>
          </>
        )
      )}
      {record.error && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {errorMessage(i18n, record.error)}
        </p>
      )}
    </section>
  );
}

// ── Interview kit ───────────────────────────────────────────────────────────

function Questions({ title, questions }: { title: string; questions: Kit["role"] }) {
  const { t } = useI18n();
  if (!questions.length) return null;
  return (
    <div className="mt-5">
      <h3 className="text-[0.9375rem] font-semibold text-ink-3">{title}</h3>
      <ol className="mt-2 list-decimal space-y-3 pl-5">
        {questions.map((q) => (
          <li key={q.id} className="wrap-break-word">
            <span className="font-semibold">{q.text}</span>
            {q.goodAnswer && (
              <span className="mt-1 block text-[0.9375rem] text-ink-2">{t("employer.interviewing.kit.good", { text: q.goodAnswer })}</span>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}

function printKit() {
  const root = document.documentElement;
  root.dataset.printing = "kit";
  const done = () => {
    delete root.dataset.printing;
    window.removeEventListener("afterprint", done);
  };
  window.addEventListener("afterprint", done);
  window.print();
}

function KitPanel({
  companyId,
  submission,
  kit,
  canBuild,
}: {
  companyId: string;
  submission: Submission;
  kit: Kit | null;
  canBuild: boolean;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const build = useBuildKit(companyId, submission.id);
  const templated = kit && (kit.roleSource === "template" || kit.personSource === "template");
  return (
    <section className="print-kit rounded-card bg-surface p-6">
      <h2 className="text-xl font-semibold">{t("employer.interviewing.kit.title")}</h2>
      {kit && submission.fullName && <p className="mt-1 hidden text-ink-2 print:block">{submission.fullName}</p>}
      {!kit && <p className="mt-2 text-[0.9375rem] text-ink-2">{t("employer.interviewing.kit.lead")}</p>}
      {build.isPending && !kit && <Skeleton className="mt-4 h-24" />}
      {kit && (
        <>
          <Questions title={t("employer.interviewing.kit.role")} questions={kit.role} />
          <Questions title={t("employer.interviewing.kit.person")} questions={kit.person} />
          {templated && <p className="no-print mt-4 text-sm text-ink-3">{t("employer.interviewing.kit.template")}</p>}
        </>
      )}
      <p className="no-print mt-4 text-sm text-ink-3">{t("employer.interviewing.kit.fair")}</p>
      <div className="no-print mt-4 flex flex-wrap gap-2">
        {canBuild && (
          <Button
            variant={kit ? "secondary" : "primary"}
            className={kit ? "bg-canvas" : undefined}
            busy={build.isPending}
            onClick={() => build.mutate(undefined, { onSuccess: () => announce(t("employer.interviewing.kit.ready")) })}
          >
            {kit ? t("employer.interviewing.kit.rebuild") : t("employer.interviewing.kit.build")}
          </Button>
        )}
        {kit && (
          <Button variant="secondary" className="bg-canvas" onClick={printKit}>
            {t("employer.interviewing.kit.print")}
          </Button>
        )}
      </div>
      {build.error && (
        <p role="alert" className="no-print mt-3 text-sm text-danger">
          {errorMessage(i18n, build.error)}
        </p>
      )}
    </section>
  );
}

// ── Feedback ────────────────────────────────────────────────────────────────

type Item = { id: string; text: string };

function FeedbackEntry({ entry, items }: { entry: Feedback; items: Item[] }) {
  const { t } = useI18n();
  const rated = items.filter((item) => entry.ratings[item.id]);
  return (
    <div className="rounded-panel bg-canvas p-4">
      <p className="font-semibold wrap-break-word">
        {entry.mine ? t("employer.interviewing.feedback.you") : (entry.authorName ?? t("employer.interviewing.feedback.colleague"))}
        <span className="font-normal text-ink-2">
          {" · "}
          {t("employer.interviewing.feedback.overall")} {t(`employer.interviewing.feedback.overalls.${entry.overall}`)}
        </span>
      </p>
      {rated.length > 0 && (
        <ul className="mt-2 space-y-1 text-[0.9375rem]">
          {rated.map((item) => (
            <li key={item.id} className="wrap-break-word">
              <span className="text-ink-2">{item.text}:</span> {t(`employer.interviewing.feedback.ratings.${entry.ratings[item.id]!}`)}
            </li>
          ))}
        </ul>
      )}
      {entry.notes && <p className="mt-2 text-[0.9375rem] wrap-break-word whitespace-pre-line text-ink-2">{entry.notes}</p>}
    </div>
  );
}

function FeedbackForm({
  companyId,
  submissionId,
  invite,
  items,
  mine,
  onDone,
}: {
  companyId: string;
  submissionId: string;
  invite: Invite;
  items: Item[];
  mine: Feedback | undefined;
  onDone: () => void;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const save = useSaveFeedback(companyId, submissionId);
  const [ratings, setRatings] = useState<Record<string, Rating>>(mine?.ratings ?? {});
  const [overall, setOverall] = useState<Overall | null>(mine?.overall ?? null);
  const [notes, setNotes] = useState(mine?.notes ?? "");
  const [problem, setProblem] = useState<string | null>(null);
  const ids = { rate: useId(), overall: useId(), notes: useId() };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setProblem(null);
    if (!overall) return setProblem(t("employer.interviewing.feedback.overall"));
    save.mutate(
      { inviteId: invite.id, ratings, overall, notes: notes.trim() || null },
      {
        onSuccess: () => {
          announce(t("employer.interviewing.feedback.saved"));
          onDone();
        },
        onError: (error) => setProblem(errorMessage(i18n, error)),
      },
    );
  };
  return (
    <form onSubmit={submit} className="space-y-4">
      {items.length > 0 && (
        <fieldset>
          <legend id={ids.rate} className={label}>
            {t("employer.interviewing.feedback.rate")}
          </legend>
          <ul className="mt-2 space-y-3">
            {items.map((item) => (
              <li key={item.id}>
                <p className="text-[0.9375rem] wrap-break-word text-ink-2">{item.text}</p>
                <div role="group" aria-label={item.text} className="mt-1 flex flex-wrap gap-2">
                  {RATINGS.map((rating) => (
                    <button
                      key={rating}
                      type="button"
                      aria-pressed={ratings[item.id] === rating}
                      onClick={() =>
                        setRatings((all) => {
                          const next = { ...all };
                          if (next[item.id] === rating) delete next[item.id];
                          else next[item.id] = rating;
                          return next;
                        })
                      }
                      className={chip(ratings[item.id] === rating)}
                    >
                      {t(`employer.interviewing.feedback.ratings.${rating}`)}
                    </button>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </fieldset>
      )}
      <div role="group" aria-labelledby={ids.overall}>
        <p id={ids.overall} className={label}>
          {t("employer.interviewing.feedback.overall")}
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          {OVERALLS.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={overall === value}
              onClick={() => setOverall(value)}
              className={chip(overall === value)}
            >
              {t(`employer.interviewing.feedback.overalls.${value}`)}
            </button>
          ))}
        </div>
      </div>
      <div>
        <label htmlFor={ids.notes} className={label}>
          {t("employer.interviewing.feedback.notes")}
        </label>
        <textarea
          id={ids.notes}
          rows={4}
          maxLength={4000}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          className={cn(fieldClass, "mt-2 min-h-28 py-3")}
        />
      </div>
      {problem && (
        <p role="alert" className="text-sm text-danger">
          {problem}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" busy={save.isPending}>
          {t("employer.interviewing.feedback.save")}
        </Button>
        {mine && (
          <button type="button" onClick={onDone} className="min-h-11 px-2 font-semibold text-ink-2 hover:text-ink">
            {t("employer.invites.close")}
          </button>
        )}
      </div>
    </form>
  );
}

function InterviewFeedback({
  companyId,
  submission,
  invite,
  entries,
  items,
  readOnly,
}: {
  companyId: string;
  submission: Submission;
  invite: Invite;
  entries: Feedback[];
  items: Item[];
  readOnly: boolean;
}) {
  const { t, locale } = useI18n();
  const mine = entries.find((e) => e.mine);
  const [editing, setEditing] = useState(false);
  const now = useNow(60_000);
  const started = Date.parse(invite.startsAt) <= now;
  const canWrite = !readOnly && !!submission.cv && started;
  return (
    <div className="mt-5">
      <h3 className="font-semibold">{t("employer.interviewing.feedback.forInterview", { day: formatDay(invite.startsAt, locale) })}</h3>
      <div className="mt-3 space-y-3">
        {entries.map((entry) => (entry.mine && editing ? null : <FeedbackEntry key={entry.id} entry={entry} items={items} />))}
        {canWrite && (!mine || editing) && (
          <FeedbackForm
            companyId={companyId}
            submissionId={submission.id}
            invite={invite}
            items={items}
            mine={mine}
            onDone={() => setEditing(false)}
          />
        )}
        {canWrite && mine && !editing && (
          <Button variant="secondary" className="bg-canvas" onClick={() => setEditing(true)}>
            {t("employer.interviewing.feedback.edit")}
          </Button>
        )}
      </div>
    </div>
  );
}

function FeedbackPanel({
  companyId,
  submission,
  data,
  readOnly,
}: {
  companyId: string;
  submission: Submission;
  data: Interviewing;
  readOnly: boolean;
}) {
  const { t } = useI18n();
  const agreed = submission.invites.filter((i) => i.status === "accepted" || data.feedback.some((f) => f.inviteId === i.id)).slice(0, 3);
  // H9: rating is for what the CV claims; a screening answer is already given, so its line is not rated.
  const items: Item[] = (submission.review?.items ?? [])
    .filter((item) => item.source !== "question")
    .map((item) => ({ id: item.id, text: item.text }));
  const { yes, maybe, no } = data.summary;
  return (
    <section className="rounded-card bg-surface p-6">
      <h2 className="text-xl font-semibold">{t("employer.interviewing.feedback.title")}</h2>
      <p className="mt-2 text-sm text-ink-3">{t("employer.interviewing.feedback.lead")}</p>
      {yes + maybe + no > 0 && (
        <p className="mt-3 inline-flex rounded-full bg-lime-soft px-3 py-1.5 text-[0.9375rem] font-semibold text-lime-ink">
          {t("employer.interviewing.feedback.summary", { yes, maybe, no })}
        </p>
      )}
      {agreed.length === 0 ? (
        <p className="mt-3 text-ink-2">{t("employer.interviewing.feedback.after")}</p>
      ) : (
        agreed.map((invite) => (
          <InterviewFeedback
            key={invite.id}
            companyId={companyId}
            submission={submission}
            invite={invite}
            entries={data.feedback.filter((f) => f.inviteId === invite.id)}
            items={items}
            readOnly={readOnly}
          />
        ))
      )}
    </section>
  );
}

// ── Offer ───────────────────────────────────────────────────────────────────

const CURRENCIES = ["UZS", "USD", "EUR", "RUB"] as const;
const PERIODS = ["month", "hour", "day", "week", "year", "project"] as const;
type Tax = "unknown" | "gross" | "net";

function OfferForm({ companyId, submissionId, onDone }: { companyId: string; submissionId: string; onDone: () => void }) {
  const i18n = useI18n();
  const { t } = i18n;
  const send = useSendOffer(companyId, submissionId);
  const [now] = useState(() => Date.now());
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState<OfferInput["currency"]>("UZS");
  const [period, setPeriod] = useState<OfferInput["period"]>("month");
  const [tax, setTax] = useState<Tax>("unknown");
  const [startDate, setStartDate] = useState("");
  const [answerBy, setAnswerBy] = useState(localDay(now + 7 * DAY));
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const ids = { amount: useId(), currency: useId(), period: useId(), tax: useId(), start: useId(), answerBy: useId(), note: useId() };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setProblem(null);
    const value = Number(amount.replace(/\D/g, ""));
    const issue = offerProblem({ amount: value, answerBy }, Date.now());
    if (issue) return setProblem(t(`employer.interviewing.offer.${issue}`));
    send.mutate(
      {
        amount: value,
        currency,
        period,
        gross: tax === "unknown" ? null : tax === "gross",
        startDate: startDate || null,
        answerBy,
        note: note.trim() || null,
      },
      {
        onSuccess: () => {
          announce(t("employer.interviewing.offer.sent"));
          onDone();
        },
        onError: (error) => setProblem(errorMessage(i18n, error)),
      },
    );
  };
  return (
    <form onSubmit={submit} className="mt-4 space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="min-w-0 sm:col-span-2">
          <label htmlFor={ids.amount} className={label}>
            {t("employer.interviewing.offer.amount")}
          </label>
          <input
            id={ids.amount}
            inputMode="numeric"
            autoComplete="off"
            required
            maxLength={16}
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(/[^\d\s]/g, ""))}
            className={cn(fieldClass, "mt-2 tabular-nums")}
          />
        </div>
        <div className="min-w-0">
          <label htmlFor={ids.currency} className={label}>
            {t("employer.interviewing.offer.currency")}
          </label>
          <select
            id={ids.currency}
            value={currency}
            onChange={(e) => setCurrency(e.target.value as OfferInput["currency"])}
            className={cn(selectClass, "mt-2")}
          >
            {CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
        <div className="min-w-0">
          <label htmlFor={ids.period} className={label}>
            {t("employer.interviewing.offer.period")}
          </label>
          <select
            id={ids.period}
            value={period}
            onChange={(e) => setPeriod(e.target.value as OfferInput["period"])}
            className={cn(selectClass, "mt-2")}
          >
            {PERIODS.map((p) => (
              <option key={p} value={p}>
                {t(`employer.interviewing.offer.periods.${p}`)}
              </option>
            ))}
          </select>
        </div>
        <div className="min-w-0 sm:col-span-2">
          <label htmlFor={ids.tax} className={label}>
            {t("employer.interviewing.offer.tax")}
          </label>
          <select id={ids.tax} value={tax} onChange={(e) => setTax(e.target.value as Tax)} className={cn(selectClass, "mt-2")}>
            {(["unknown", "gross", "net"] as const).map((x) => (
              <option key={x} value={x}>
                {t(`employer.interviewing.offer.taxes.${x}`)}
              </option>
            ))}
          </select>
        </div>
        <div className="min-w-0">
          <label htmlFor={ids.start} className={label}>
            {t("employer.interviewing.offer.startDate")}
          </label>
          <input
            id={ids.start}
            type="date"
            min={localDay(now)}
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className={cn(fieldClass, "mt-2")}
          />
        </div>
        <div className="min-w-0">
          <label htmlFor={ids.answerBy} className={label}>
            {t("employer.interviewing.offer.answerBy")}
          </label>
          <input
            id={ids.answerBy}
            type="date"
            required
            min={localDay(now + DAY)}
            max={localDay(now + 14 * DAY)}
            value={answerBy}
            onChange={(e) => setAnswerBy(e.target.value)}
            className={cn(fieldClass, "mt-2")}
          />
        </div>
      </div>
      <div>
        <label htmlFor={ids.note} className={label}>
          {t("employer.interviewing.offer.note")}
        </label>
        <textarea
          id={ids.note}
          rows={3}
          maxLength={1000}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          className={cn(fieldClass, "mt-2 min-h-24 py-3")}
        />
      </div>
      {problem && (
        <p role="alert" className="text-sm text-danger">
          {problem}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" busy={send.isPending}>
          {t("employer.interviewing.offer.send")}
        </Button>
        <button type="button" onClick={onDone} className="min-h-11 px-2 font-semibold text-ink-2 hover:text-ink">
          {t("employer.interviewing.offer.cancel")}
        </button>
      </div>
    </form>
  );
}

function OfferLine({ offer }: { offer: Offer }) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const open = offer.status === "sent" || offer.status === "discuss";
  return (
    <div>
      <p className="font-semibold wrap-break-word tabular-nums">{offerPay(offer, i18n)}</p>
      {offer.startDate && (
        <p className="mt-1 text-[0.9375rem] text-ink-2">
          {t("employer.interviewing.offer.start", { day: formatDay(dayIso(offer.startDate), locale) })}
        </p>
      )}
      <p className={cn("mt-1 inline-flex items-center gap-2 text-[0.9375rem]", open ? "text-apricot-ink" : "text-ink-3")}>
        <span
          aria-hidden="true"
          className={cn("size-1.5 shrink-0 rounded-full", open ? "bg-apricot" : offer.status === "accepted" ? "bg-ink" : "bg-ink-4")}
        />
        {t(`employer.interviewing.offer.status.${offer.status}`, { day: formatDay(dayIso(offer.answerBy), locale) })}
      </p>
      {offer.note && <p className="mt-2 text-sm wrap-break-word whitespace-pre-line text-ink-3">{offer.note}</p>}
    </div>
  );
}

function OfferPanel({
  companyId,
  submission,
  offers,
  readOnly,
  onHired,
}: {
  companyId: string;
  submission: Submission;
  offers: Offer[];
  readOnly: boolean;
  onHired: () => void;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const withdraw = useWithdrawOffer(companyId, submission.id);
  const [form, setForm] = useState(false);
  const latest = offers[0];
  const open = latest && (latest.status === "sent" || latest.status === "discuss") ? latest : undefined;
  const earlier = offers.slice(1);
  const added = submission.source === "added";
  const canAct = !readOnly && !isFinal(submission.stage) && !!submission.cv;
  if (added) {
    return (
      <section className="rounded-card bg-surface p-6">
        <h2 className="text-xl font-semibold">{t("employer.interviewing.offer.title")}</h2>
        <p className="mt-2 text-[0.9375rem] text-ink-2">{t("employer.interviewing.offer.added")}</p>
      </section>
    );
  }
  return (
    <section className="rounded-card bg-surface p-6">
      <h2 className="text-xl font-semibold">{t("employer.interviewing.offer.title")}</h2>
      {latest ? (
        <div className="mt-4">
          <OfferLine offer={latest} />
        </div>
      ) : (
        !form && <p className="mt-2 text-[0.9375rem] text-ink-2">{t("employer.interviewing.offer.lead")}</p>
      )}
      {canAct && !form && (
        <div className="mt-4 flex flex-wrap gap-2">
          {open ? (
            <ConfirmAction
              trigger={
                <Button variant="secondary" className="bg-canvas">
                  {t("employer.interviewing.offer.withdraw")}
                </Button>
              }
              title={t("employer.interviewing.offer.withdrawTitle")}
              body={t("employer.interviewing.offer.withdrawBody")}
              action={t("employer.interviewing.offer.withdraw")}
              busy={withdraw.isPending}
              onConfirm={() => withdraw.mutate(open.id, { onSuccess: () => announce(t("employer.interviewing.offer.withdrawn")) })}
            />
          ) : (
            latest?.status !== "accepted" && <Button onClick={() => setForm(true)}>{t("employer.interviewing.offer.open")}</Button>
          )}
          {latest?.status === "accepted" && submission.stage !== "hired" && (
            <Button onClick={onHired}>{t("employer.interviewing.offer.hired")}</Button>
          )}
        </div>
      )}
      {withdraw.error && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {errorMessage(i18n, withdraw.error)}
        </p>
      )}
      {canAct && form && <OfferForm companyId={companyId} submissionId={submission.id} onDone={() => setForm(false)} />}
      {earlier.length > 0 && (
        <details className="mt-5">
          <summary className="min-h-11 cursor-pointer py-2 text-[0.9375rem] font-semibold text-ink-2">
            {t("employer.interviewing.offer.earlier")}
          </summary>
          <ul className="mt-2 space-y-3">
            {earlier.slice(0, 5).map((offer) => (
              <li key={offer.id}>
                <OfferLine offer={offer} />
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

// ── Together ────────────────────────────────────────────────────────────────

export function InterviewingPanels({
  companyId,
  submission,
  readOnly,
  onHired,
  deciding = true,
}: {
  companyId: string;
  submission: Submission;
  readOnly: boolean;
  onHired: () => void;
  /** H12: interviewers build the kit and write feedback; outcomes and offers are for owners and recruiters. */
  deciding?: boolean;
}) {
  const i18n = useI18n();
  const query = useQuery(interviewingOptions(companyId, submission.id));
  return (
    <>
      {deciding && <OutcomePrompt companyId={companyId} submission={submission} readOnly={readOnly} />}
      {query.data ? (
        <>
          {(query.data.kit || submission.cv) && (
            <KitPanel companyId={companyId} submission={submission} kit={query.data.kit} canBuild={!readOnly && !!submission.cv} />
          )}
          <FeedbackPanel companyId={companyId} submission={submission} data={query.data} readOnly={readOnly} />
          {deciding && (
            <OfferPanel companyId={companyId} submission={submission} offers={query.data.offers} readOnly={readOnly} onHired={onHired} />
          )}
        </>
      ) : query.isError ? (
        <section className="rounded-card bg-surface p-6">
          <p role="alert" className="text-[0.9375rem] text-danger">
            {errorMessage(i18n, query.error)}
          </p>
          <Button variant="secondary" className="mt-3 bg-canvas" onClick={() => void query.refetch()}>
            {i18n.t("states.retry")}
          </Button>
        </section>
      ) : (
        <Skeleton className="h-40 rounded-card" />
      )}
    </>
  );
}
