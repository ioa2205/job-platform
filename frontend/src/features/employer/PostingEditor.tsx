import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/Button";
import { buttonClass } from "@/components/buttonStyles";
import { Icon } from "@/components/Icon";
import { Skeleton } from "@/components/States";
import { placeLine } from "@/features/jobs/format";
import { JobCardHeader } from "@/features/jobs/JobCardHeader";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/errorMessage";
import { Field, fieldClass } from "./CompanyForm";
import {
  CRITERION_CHARS,
  CURRENCIES,
  contactLooksValid,
  contentOf,
  DUTY_CHARS,
  FORMATS,
  formOf,
  MAX_CRITERIA,
  MAX_DUTIES,
  PERIODS,
  sameChecklist,
  sameContent,
  SCHEDULES,
  type PostingForm,
} from "./posting-form";
import { AssistantPanel, LeftOutNote, ListEditor, PayHint } from "./PostingAssistant";
import {
  formIndex,
  MUST_HAVES_ADVISED,
  useAssistAction,
  useCheckPosting,
  type Assist,
  type Check,
  type SuggestedField,
  type Suggestion,
} from "./writing";
import { shownStatus, statusDot, statusLine } from "./posting-status";
import {
  closePreviewQueryOptions,
  postingPageQueryOptions,
  useCloseVacancy,
  usePostingAction,
  usePublishPosting,
  useSavePosting,
  useDeleteDraft,
  type ClosedReason,
  type CloseResult,
  type Posting,
  type PublishOutcome,
} from "./postings";
import { PostingTranslation, TranslationTabs, type TranslationTab } from "./PostingTranslation";
import { useTranslationTabs } from "./reach";
import { ReachLine } from "./ReachPanels";
import { QuestionsEditor } from "./ScreeningQuestions";
import { SharePosting } from "./SharePosting";
import type { CompanySummary } from "./types";

const AUTOSAVE_MS = 800;
const selectClass = cn(fieldClass, "cursor-pointer appearance-none");
const areaClass = cn(fieldClass, "h-auto py-3 leading-relaxed");

function Group({ title, anchor, children }: { title: string; anchor?: string; children: ReactNode }) {
  return (
    // H10: a diagnostic's action opens the editor at its section (`#posting-pay`, …).
    <section
      id={anchor}
      tabIndex={anchor ? -1 : undefined}
      className="min-w-0 scroll-mt-24 rounded-card bg-surface p-5 outline-none sm:p-7"
    >
      <h2 className="mb-5 text-lg font-semibold">{title}</h2>
      <div className="grid min-w-0 gap-5 sm:grid-cols-2">{children}</div>
    </section>
  );
}

/** "What candidates will see": the real job card header, the start of the description and (H10) who it reaches. */
function Preview({ form, company, posting, dirty }: { form: PostingForm; company: CompanySummary; posting: Posting; dirty: boolean }) {
  const { t } = useI18n();
  const c = contentOf(form);
  return (
    <section aria-labelledby="preview-title" className="rounded-card bg-surface p-5 sm:p-7">
      <h2 id="preview-title" className="mb-4 text-sm font-semibold text-ink-3">
        {t("employer.vacancies.preview.title")}
      </h2>
      <JobCardHeader
        vacancy={{
          title: c.title || t("employer.vacancies.preview.empty"),
          company: company.name,
          salaryMin: c.salaryMin ?? null,
          salaryMax: c.salaryMax ?? null,
          salaryCurrency: c.salaryCurrency ?? null,
          salaryPeriod: c.salaryPeriod ?? null,
          employer: { name: company.name, verified: company.verification === "verified" },
        }}
        heading={
          <>
            {c.title || <span className="text-ink-3">{t("employer.vacancies.preview.empty")}</span>}
            <span className="font-normal text-ink-2"> {t("jobs.at", { company: company.name })}</span>
          </>
        }
        meta={placeLine({ city: c.city ?? null, workFormat: c.workFormat ?? null }, t)}
        noPay={c.salaryNegotiable ? t("money.negotiable") : undefined}
      />
      {c.description && (
        <p className="mt-4 line-clamp-6 text-[0.9375rem] leading-relaxed wrap-break-word whitespace-pre-line text-ink-2">{c.description}</p>
      )}
      {posting.status !== "closed" && posting.status !== "rejected" && (
        <div className="mt-5">
          <ReachLine companyId={company.id} posting={posting} dirty={dirty} />
        </div>
      )}
    </section>
  );
}

type FieldsProps = {
  form: PostingForm;
  set: (patch: Partial<PostingForm>) => void;
  readOnly: boolean;
  companyId: string;
  suggested: Assist["suggested"];
  /** Keep a suggested line (or all of a list's with null); absent when the posting is not a draft. */
  onKeep?: (field: SuggestedField, text: string | null) => void;
  deciding: boolean;
};

function Fields({ form, set, readOnly, companyId, suggested, onKeep, deciding }: FieldsProps) {
  const { t } = useI18n();
  const id = useId();
  const suggestedIn = (field: SuggestedField) => new Set(suggested.filter((s) => s.field === field).map((s) => s.text));
  const list = (field: SuggestedField) => ({
    rows: form[field],
    onChange: (rows: string[]) => set({ [field]: rows }),
    suggested: suggestedIn(field),
    onKeep: onKeep ? (text: string | null) => onKeep(field, text) : undefined,
    deciding,
    readOnly,
  });
  const mustCount = form.mustHaves.filter((r) => r.trim()).length;
  const text = (key: "title" | "description" | "city" | "locationText" | "salaryMin" | "salaryMax" | "experience" | "deadline") => ({
    id: `${id}-${key}`,
    value: form[key],
    onChange: (e: { target: { value: string } }) => set({ [key]: e.target.value }),
    className: fieldClass,
  });
  const area = (key: "benefits") => ({
    id: `${id}-${key}`,
    value: form[key],
    rows: 4,
    onChange: (e: { target: { value: string } }) => set({ [key]: e.target.value }),
    className: areaClass,
  });
  return (
    <fieldset disabled={readOnly} className="min-w-0 space-y-6">
      <Group title={t("employer.vacancies.form.role")} anchor="posting-role">
        <div className="sm:col-span-2">
          <Field id={`${id}-title`} label={t("employer.vacancies.form.title")} help={t("employer.vacancies.form.titleHelp")}>
            <input {...text("title")} maxLength={120} />
          </Field>
        </div>
        <div className="sm:col-span-2">
          <Field
            id={`${id}-description`}
            label={t("employer.vacancies.form.description")}
            help={t("employer.vacancies.form.descriptionHelp")}
          >
            <textarea {...text("description")} rows={8} maxLength={8000} className={areaClass} />
          </Field>
        </div>
      </Group>

      <Group title={t("employer.vacancies.form.pay")} anchor="posting-pay">
        <Field id={`${id}-salaryMin`} label={t("employer.vacancies.form.salaryMin")}>
          <input {...text("salaryMin")} inputMode="numeric" maxLength={20} disabled={readOnly || form.salaryNegotiable} />
        </Field>
        <Field id={`${id}-salaryMax`} label={t("employer.vacancies.form.salaryMax")}>
          <input {...text("salaryMax")} inputMode="numeric" maxLength={20} disabled={readOnly || form.salaryNegotiable} />
        </Field>
        <Field id={`${id}-currency`} label={t("employer.vacancies.form.currency")}>
          <select
            id={`${id}-currency`}
            value={form.salaryCurrency}
            onChange={(e) => set({ salaryCurrency: e.target.value as PostingForm["salaryCurrency"] })}
            className={selectClass}
          >
            {CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </Field>
        <Field id={`${id}-period`} label={t("employer.vacancies.form.period")}>
          <select
            id={`${id}-period`}
            value={form.salaryPeriod}
            onChange={(e) => set({ salaryPeriod: e.target.value as PostingForm["salaryPeriod"] })}
            className={selectClass}
          >
            {PERIODS.map((p) => (
              <option key={p} value={p}>
                {t(`employer.vacancies.form.periods.${p}`)}
              </option>
            ))}
          </select>
        </Field>
        <Field id={`${id}-gross`} label={t("employer.vacancies.form.gross")}>
          <select
            id={`${id}-gross`}
            value={form.salaryGross}
            onChange={(e) => set({ salaryGross: e.target.value as PostingForm["salaryGross"] })}
            className={selectClass}
          >
            <option value="">{t("employer.vacancies.form.notStated")}</option>
            <option value="false">{t("employer.vacancies.form.grossNo")}</option>
            <option value="true">{t("employer.vacancies.form.grossYes")}</option>
          </select>
        </Field>
        <label className="flex min-h-12 cursor-pointer items-center gap-3 self-end rounded-panel bg-canvas px-4 py-3 text-[0.9375rem]">
          <input
            type="checkbox"
            checked={form.salaryNegotiable}
            onChange={(e) => set({ salaryNegotiable: e.target.checked, ...(e.target.checked ? { salaryMin: "", salaryMax: "" } : {}) })}
            className="size-4 accent-[var(--d09-ink)]"
          />
          {t("employer.vacancies.form.negotiable")}
        </label>
        <PayHint companyId={companyId} form={form} />
      </Group>

      <Group title={t("employer.vacancies.form.place")}>
        <Field id={`${id}-city`} label={t("employer.vacancies.form.city")}>
          <input {...text("city")} maxLength={80} autoComplete="address-level2" />
        </Field>
        <Field id={`${id}-locationText`} label={t("employer.vacancies.form.locationText")} optional>
          <input {...text("locationText")} maxLength={200} />
        </Field>
        <Field id={`${id}-format`} label={t("employer.vacancies.form.workFormat")}>
          <select
            id={`${id}-format`}
            value={form.workFormat}
            onChange={(e) => set({ workFormat: e.target.value as PostingForm["workFormat"] })}
            className={selectClass}
          >
            <option value="">{t("employer.vacancies.form.notStated")}</option>
            {FORMATS.map((f) => (
              <option key={f} value={f}>
                {t(`employer.vacancies.form.formats.${f}`)}
              </option>
            ))}
          </select>
        </Field>
        <Field id={`${id}-schedule`} label={t("employer.vacancies.form.schedule")} optional>
          <select
            id={`${id}-schedule`}
            value={form.schedule}
            onChange={(e) => set({ schedule: e.target.value as PostingForm["schedule"] })}
            className={selectClass}
          >
            <option value="">{t("employer.vacancies.form.notStated")}</option>
            {SCHEDULES.map((s) => (
              <option key={s} value={s}>
                {t(`employer.vacancies.form.schedules.${s}`)}
              </option>
            ))}
          </select>
        </Field>
      </Group>

      <Group title={t("employer.vacancies.form.work")}>
        <ListEditor
          {...list("responsibilities")}
          label={t("employer.vacancies.form.responsibilities")}
          help={t("employer.writing.form.dutiesHelp")}
          max={MAX_DUTIES}
          maxLength={DUTY_CHARS}
          addLabel={t("employer.writing.form.addDuty")}
        />
        <div className="sm:col-span-2">
          <Field id={`${id}-benefits`} label={t("employer.vacancies.form.benefits")} help={t("employer.vacancies.form.listHelp")} optional>
            <textarea {...area("benefits")} />
          </Field>
        </div>
      </Group>

      <Group title={t("employer.vacancies.form.need")} anchor="posting-need">
        <ListEditor
          {...list("mustHaves")}
          label={t("employer.writing.form.mustHaves")}
          help={t("employer.writing.form.mustHelp")}
          max={MAX_CRITERIA}
          maxLength={CRITERION_CHARS}
          addLabel={t("employer.writing.form.addMust")}
          warning={mustCount > MUST_HAVES_ADVISED ? t("employer.writing.form.manyMust") : null}
        />
        <ListEditor
          {...list("niceToHaves")}
          label={t("employer.writing.form.niceToHaves")}
          help={t("employer.writing.form.niceHelp")}
          max={MAX_CRITERIA}
          maxLength={CRITERION_CHARS}
          addLabel={t("employer.writing.form.addNice")}
        />
        <Field id={`${id}-skills`} label={t("employer.vacancies.form.skills")} help={t("employer.vacancies.form.skillsHelp")} optional>
          <input
            id={`${id}-skills`}
            value={form.skills}
            onChange={(e) => set({ skills: e.target.value })}
            className={fieldClass}
            maxLength={1000}
          />
        </Field>
        <Field
          id={`${id}-languages`}
          label={t("employer.vacancies.form.languages")}
          help={t("employer.vacancies.form.languagesHelp")}
          optional
        >
          <input
            id={`${id}-languages`}
            value={form.languages}
            onChange={(e) => set({ languages: e.target.value })}
            className={fieldClass}
            maxLength={300}
          />
        </Field>
        <Field id={`${id}-experience`} label={t("employer.vacancies.form.experience")} optional>
          <input {...text("experience")} inputMode="decimal" maxLength={4} />
        </Field>
      </Group>

      <QuestionsEditor rows={form.questions} onChange={(questions) => set({ questions })} readOnly={readOnly} />

      <Group title={t("employer.vacancies.form.time")}>
        <Field
          id={`${id}-deadline`}
          label={t("employer.vacancies.form.deadline")}
          help={t("employer.vacancies.form.deadlineHelp")}
          optional
        >
          <input {...text("deadline")} type="date" />
        </Field>
        <div className="min-w-0 space-y-3 sm:col-span-2">
          <p className="text-sm font-semibold">
            {t("employer.vacancies.form.contacts")}
            <span className="font-normal text-ink-3"> · {t("employer.form.optional")}</span>
          </p>
          <p className="text-[0.8125rem] leading-relaxed text-ink-3">{t("employer.vacancies.form.contactsHelp")}</p>
          {form.contacts.map((contact, index) => (
            <div key={index} className="grid gap-2 sm:grid-cols-[10rem_minmax(0,1fr)_auto]">
              <select
                aria-label={t("employer.vacancies.form.contactType")}
                value={contact.type}
                onChange={(e) =>
                  set({ contacts: form.contacts.map((c, i) => (i === index ? { ...c, type: e.target.value as "phone" | "telegram" } : c)) })
                }
                className={selectClass}
              >
                <option value="phone">{t("employer.vacancies.form.phone")}</option>
                <option value="telegram">{t("employer.vacancies.form.telegram")}</option>
              </select>
              <input
                aria-label={t("employer.vacancies.form.contactValue")}
                aria-invalid={contact.value.trim() !== "" && !contactLooksValid(contact)}
                value={contact.value}
                maxLength={60}
                onChange={(e) => set({ contacts: form.contacts.map((c, i) => (i === index ? { ...c, value: e.target.value } : c)) })}
                className={cn(fieldClass, "aria-invalid:shadow-[0_0_0_2px_var(--d09-apricot)]")}
              />
              <Button
                variant="quiet"
                aria-label={t("employer.vacancies.form.removeContact")}
                onClick={() => set({ contacts: form.contacts.filter((_, i) => i !== index) })}
              >
                <Icon name="close" />
              </Button>
            </div>
          ))}
          {form.contacts.length < 2 && !readOnly && (
            <Button variant="secondary" onClick={() => set({ contacts: [...form.contacts, { type: "phone", value: "" }] })}>
              <Icon name="plus" />
              {t("employer.vacancies.form.addContact")}
            </Button>
          )}
        </div>
      </Group>
    </fieldset>
  );
}

/** Step 3: "Live" or "Being checked". */
function Result({ posting, outcome, company }: { posting: Posting; outcome: PublishOutcome; company: CompanySummary }) {
  const { t } = useI18n();
  const live = outcome === "published";
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <div className={cn("rounded-card p-6 sm:p-10", live ? "bg-lime-soft" : "bg-apricot-soft")}>
      <p className="text-sm text-ink-3">{t("employer.vacancies.step", { step: 3 })}</p>
      <h2 ref={ref} tabIndex={-1} className="mt-2 font-display text-display-sm font-medium outline-none sm:text-display-md">
        {t(live ? "employer.vacancies.result.liveTitle" : "employer.vacancies.result.pendingTitle")}
      </h2>
      <p className={cn("mt-4 max-w-2xl text-lg leading-relaxed", live ? "text-lime-ink" : "text-apricot-ink")}>
        {live
          ? t("employer.vacancies.result.liveBody")
          : t(posting.reviewReason === "risk_flags" ? "employer.vacancies.result.riskBody" : "employer.vacancies.result.pendingBody")}
      </p>
      <div className="mt-8 flex flex-wrap gap-3">
        <Link to="/employer/vacancies" className={buttonClass({ size: "lg" })}>
          {t("employer.vacancies.result.toList")}
        </Link>
        {!live && posting.reviewReason === "first_check" && company.role === "owner" && (
          <Link
            to="/employer/company"
            className="inline-flex min-h-12 items-center text-base font-semibold underline underline-offset-4 hover:text-ink-2"
          >
            {t("employer.vacancies.result.verify")}
          </Link>
        )}
      </div>
    </div>
  );
}

/**
 * Closing a vacancy asks why: a code the employer picks, never free text; focus moves to the reason (H4): the reason, "Tell the N people still waiting" (on by default), the people at
 * interview or offer (never changed automatically, listed with links) and "Cancel the N planned interviews". Turning
 * "tell them" off says what happens instead: they are marked "vacancy closed" 14 days later.
 */
export function CloseDialog({
  posting,
  onClose,
  onDone,
}: {
  posting: Posting;
  onClose: () => void;
  onDone: (result: CloseResult) => void;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const close = useCloseVacancy(posting.companyId);
  const preview = useQuery(closePreviewQueryOptions(posting.companyId, posting.id));
  const [reason, setReason] = useState<ClosedReason | "">("");
  const [tell, setTell] = useState(true);
  const [cancelInterviews, setCancelInterviews] = useState(false);
  const id = useId();
  const first = useRef<HTMLSelectElement>(null);
  useEffect(() => first.current?.focus(), []);
  const waiting = preview.data?.waiting ?? 0;
  // H6: people the employer added move with "tell them" too, but hear nothing from us.
  const added = preview.data?.added ?? 0;
  const interviews = preview.data?.interviews ?? 0;
  const kept = preview.data?.kept ?? [];
  return (
    <div role="dialog" aria-modal="false" aria-labelledby={`${id}-title`} className="rounded-card bg-surface p-5 sm:p-7">
      <h2 id={`${id}-title`} className="text-lg font-semibold wrap-break-word">
        {t("employer.vacancies.close.title", { title: posting.content.title ?? t("employer.vacancies.untitled") })}
      </h2>
      <p className="mt-2 text-[0.9375rem] text-ink-2">{t("employer.vacancies.close.body")}</p>
      <label className="mt-4 block text-sm font-semibold" htmlFor={`${id}-reason`}>
        {t("employer.vacancies.close.reason")}
      </label>
      <select
        ref={first}
        id={`${id}-reason`}
        value={reason}
        onChange={(e) => setReason(e.target.value as ClosedReason)}
        className={cn(selectClass, "mt-2")}
      >
        <option value="" disabled>
          {t("employer.vacancies.close.choose")}
        </option>
        <option value="filled">{t("employer.vacancies.closedReasons.filled")}</option>
        <option value="cancelled">{t("employer.vacancies.closedReasons.cancelled")}</option>
        <option value="other">{t("employer.vacancies.closedOther")}</option>
      </select>
      {preview.isPending ? (
        <Skeleton className="mt-5 h-20" />
      ) : preview.isError ? (
        <p role="alert" className="mt-4 text-[0.9375rem] text-danger">
          {errorMessage(i18n, preview.error)}
        </p>
      ) : (
        <div className="mt-5 space-y-4">
          {waiting > 0 || added > 0 ? (
            <div>
              <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-panel bg-canvas px-4 py-3 has-checked:bg-lime-soft">
                <input
                  type="checkbox"
                  checked={tell}
                  onChange={(e) => setTell(e.target.checked)}
                  className="mt-0.5 size-4 shrink-0 accent-ink"
                />
                <span className="font-semibold">
                  {waiting > 0 ? t("employer.answering.close.tell", { count: waiting }) : t("employer.added.closeMove")}
                </span>
              </label>
              {added > 0 && (
                <p className="mt-2 text-sm font-semibold text-apricot-ink">{t("employer.added.closeAdded", { count: added })}</p>
              )}
              <p className="mt-2 text-sm leading-relaxed text-ink-2" aria-live="polite">
                {!tell
                  ? t("employer.answering.close.tellOff")
                  : waiting === 0
                    ? null
                    : reason === "filled"
                      ? t("employer.answering.close.tellFilled")
                      : reason
                        ? t("employer.answering.close.tellCancelled")
                        : null}
              </p>
            </div>
          ) : (
            <p className="text-sm text-ink-2">{t("employer.answering.close.nobodyWaiting")}</p>
          )}
          {kept.length > 0 && (
            <div className="rounded-panel bg-apricot-soft px-4 py-3 text-apricot-ink">
              <p className="text-sm font-semibold">{t("employer.answering.close.kept")}</p>
              <ul className="mt-2 space-y-1">
                {kept.map((person) => (
                  <li key={person.id}>
                    <Link
                      to="/employer/applicants/$submissionId"
                      params={{ submissionId: person.id }}
                      className="inline-flex min-h-11 items-center gap-2 text-[0.9375rem] font-semibold wrap-anywhere underline underline-offset-4"
                    >
                      {person.fullName ?? t("employer.applicants.withdrawnName")}
                      <span className="font-normal no-underline">· {t(`employer.applicants.stage.${person.stage}`)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {interviews > 0 && (
            <div>
              <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-panel bg-canvas px-4 py-3 has-checked:bg-lime-soft">
                <input
                  type="checkbox"
                  checked={cancelInterviews}
                  onChange={(e) => setCancelInterviews(e.target.checked)}
                  className="mt-0.5 size-4 shrink-0 accent-ink"
                />
                <span className="font-semibold">{t("employer.answering.close.cancelInterviews", { count: interviews })}</span>
              </label>
              <p className="mt-2 text-sm text-ink-2">{t("employer.answering.close.cancelHow")}</p>
            </div>
          )}
        </div>
      )}
      {close.error && (
        <p role="alert" className="mt-3 text-[0.9375rem] text-danger">
          {errorMessage(i18n, close.error)}
        </p>
      )}
      <div className="mt-5 flex flex-wrap gap-3">
        <Button
          busy={close.isPending}
          disabled={!reason || preview.isPending}
          onClick={() =>
            close.mutate(
              {
                postingId: posting.id,
                reason: reason as ClosedReason,
                tellWaiting: waiting + added > 0 && tell,
                cancelInterviews: interviews > 0 && cancelInterviews,
              },
              { onSuccess: onDone },
            )
          }
        >
          {t("employer.vacancies.close.confirm")}
        </Button>
        <Button variant="secondary" onClick={onClose}>
          {t("employer.vacancies.close.cancel")}
        </Button>
      </div>
    </div>
  );
}

/**
 * Step 2 and the page of an existing posting. A draft saves itself shortly after each change ("Saving…" /
 * "Saved"), so leaving loses nothing. A live, paused or waiting posting has explicit Save and Discard, because every
 * save changes what candidates see (or what the reviewer reads).
 */
export function PostingEditor({ posting, company }: { posting: Posting; company: CompanySummary }) {
  const i18n = useI18n();
  const { t, tCode } = i18n;
  const navigate = useNavigate();
  const save = useSavePosting(company.id, posting.id);
  const publish = usePublishPosting(company.id, posting.id);
  const action = usePostingAction(company.id);
  const remove = useDeleteDraft(company.id);
  const assist = useAssistAction(company.id, posting.id);
  const check = useCheckPosting(company.id, posting.id);
  const [baseline, setBaseline] = useState(() => formOf(posting.content));
  const [form, setForm] = useState(baseline);
  const [outcome, setOutcome] = useState<PublishOutcome | null>(null);
  const [closing, setClosing] = useState(false);
  // Suggestions applied in this visit stay hidden until the next check; `notice` explains a stopped publish.
  const [applied, setApplied] = useState<ReadonlySet<string>>(new Set());
  const [notice, setNotice] = useState<string | null>(null);
  const panel = useRef<HTMLHeadingElement>(null);
  // H10: the original and each language version, as tabs once the vacancy has been live.
  const languages = useTranslationTabs(posting);
  const [tab, setTab] = useState<TranslationTab>("original");
  const draft = posting.status === "draft";
  const readOnly = posting.status === "closed" || posting.status === "rejected" || company.suspended;
  const dirty = !sameContent(form, baseline);
  // A live posting's open applicants are read again when the checklist changes (HIRING_PLAN.md H3).
  const reviewable =
    useQuery({ ...postingPageQueryOptions(company.id, posting.id), enabled: !draft && !readOnly, select: (page) => page.reviewable })
      .data ?? 0;
  const recheck = !draft && !readOnly && reviewable > 0 && !sameChecklist(form, baseline);

  const set = (patch: Partial<PostingForm>) => setForm((f) => ({ ...f, ...patch }));
  const reset = (next: Posting) => {
    const fresh = formOf(next.content);
    setBaseline(fresh);
    setForm(fresh);
  };

  /** Saves a draft's pending changes first, so the assistant reads (and indexes) what is on screen. */
  const flush = async (): Promise<Posting> => {
    if (!draft || !dirty) return posting;
    const sent = form;
    const next = await save.mutateAsync(contentOf(sent));
    setBaseline(sent);
    return next;
  };

  const keepSuggested = async (field: SuggestedField, text: string | null) => {
    const latest = await flush();
    const line = text === null ? null : latest.assist.suggested.find((s) => s.field === field && s.text === text);
    if (text !== null && !line) return;
    const next = await assist.mutateAsync(line ? { action: "keep", field, index: line.index } : { action: "keep", field });
    reset(next);
    announce(t("employer.writing.suggested.kept"));
  };

  const runCheck = async (): Promise<Check> => {
    await flush();
    setApplied(new Set());
    const result = await check.run.mutateAsync();
    announce(t("employer.writing.check.done", { count: result.suggestions.length }));
    return result;
  };

  /** Applies a rewrite to the form; the employer still saves (or the draft saves itself). */
  const applySuggestion = (s: Suggestion) => {
    const field = s.field as keyof PostingForm;
    if (s.code === "soft_skill_must_have" && field === "mustHaves" && s.index != null) {
      const at = formIndex(form.mustHaves, s.index);
      if (at < 0) return;
      set({
        mustHaves: form.mustHaves.filter((_, i) => i !== at),
        niceToHaves: [...form.niceToHaves, form.mustHaves[at]!].slice(0, MAX_CRITERIA),
      });
    } else if (s.replacement != null && (field === "title" || field === "description")) {
      if (!s.replacement) return;
      set({ [field]: s.replacement });
    } else if (
      s.replacement != null &&
      s.index != null &&
      (field === "responsibilities" || field === "mustHaves" || field === "niceToHaves")
    ) {
      const rows = form[field];
      const at = formIndex(rows, s.index);
      if (at < 0) return;
      set({ [field]: s.replacement ? rows.map((r, i) => (i === at ? s.replacement! : r)) : rows.filter((_, i) => i !== at) });
    } else return;
    setApplied((ids) => new Set([...ids, s.id]));
    announce(t("employer.writing.check.applied"));
  };

  // H10: opened from a diagnostic card at one section (`#posting-pay`): bring it into view once.
  useEffect(() => {
    const target = window.location.hash.slice(1);
    if (!target.startsWith("posting-")) return;
    const section = document.getElementById(target);
    section?.scrollIntoView({ block: "start" });
    section?.focus({ preventScroll: true });
  }, []);

  // Drafts save themselves shortly after each change.
  // `mutate` keeps its identity across renders (TanStack Query), so the timer restarts only when the form changes.
  const saveDraft = save.mutate;
  useEffect(() => {
    if (!draft || readOnly || !dirty) return;
    const timer = window.setTimeout(() => saveDraft(contentOf(form), { onSuccess: () => setBaseline(form) }), AUTOSAVE_MS);
    return () => window.clearTimeout(timer);
  }, [form, draft, readOnly, dirty, saveDraft]);

  if (outcome) return <Result posting={posting} outcome={outcome} company={company} />;

  const publishNow = async () => {
    setNotice(null);
    let latest = posting;
    if (dirty) {
      const sent = form;
      latest = await save.mutateAsync(contentOf(sent));
      setBaseline(sent);
    }
    // Every draft is read by the assistant before it goes live. A fresh check with something important stops here
    // once, so the employer sees it; publishing again goes ahead.
    if (draft && !latest.assist.check) {
      const result = await runCheck();
      if (result.suggestions.some((s) => s.severity === "important")) {
        setNotice(t("employer.writing.check.beforePublish"));
        announce(t("employer.writing.check.beforePublish"));
        panel.current?.focus();
        return;
      }
    }
    const result = await publish.mutateAsync(posting.status === "paused" ? "resume" : "publish");
    setOutcome(result.outcome);
    announce(t(result.outcome === "published" ? "employer.vacancies.result.liveTitle" : "employer.vacancies.result.pendingTitle"));
  };

  const saveLive = () =>
    save.mutate(contentOf(form), {
      onSuccess: (next) => {
        reset(next);
        announce(t("employer.vacancies.saved"));
        if (posting.status === "published" && next.status === "pending_review") setOutcome("pending_review");
      },
    });

  const error = save.error ?? publish.error ?? action.error ?? remove.error ?? assist.error;
  const missing = posting.missing
    .map((code) => (code === "suggested" ? t("employer.writing.missingSuggested") : tCode("employer.vacancies.missing", code)))
    .filter(Boolean);
  const suggested = posting.assist.suggested;

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)] lg:gap-10">
      <div className="min-w-0 space-y-6">
        {posting.status === "published" && (
          <p className="rounded-panel bg-apricot-soft px-4 py-3 text-[0.9375rem] leading-relaxed text-apricot-ink">
            {t("employer.vacancies.liveNote")}
          </p>
        )}
        {readOnly && !company.suspended && (
          <p className="rounded-panel bg-canvas px-4 py-3 text-[0.9375rem] text-ink-2">{t("employer.vacancies.readOnly")}</p>
        )}
        {draft && !readOnly && (
          <LeftOutNote
            items={posting.assist.leftOut}
            busy={assist.isPending}
            onDismiss={() =>
              assist.mutate({ action: "clear_left_out" }, { onSuccess: () => announce(t("employer.writing.leftOut.dismiss")) })
            }
          />
        )}
        {draft && !readOnly && suggested.length > 0 && (
          <p className="rounded-panel bg-lime-soft px-4 py-3 text-[0.9375rem] leading-relaxed text-lime-ink">
            {t("employer.writing.suggested.lead")}
          </p>
        )}
        {languages.length > 0 && <TranslationTabs tabs={languages} current={tab} onChange={setTab} />}
        {tab !== "original" && languages.includes(tab) ? (
          <PostingTranslation posting={posting} language={tab} readOnly={readOnly} />
        ) : (
          <Fields
            form={form}
            set={set}
            readOnly={readOnly}
            companyId={company.id}
            suggested={suggested}
            onKeep={draft ? (field, text) => void keepSuggested(field, text).catch(() => undefined) : undefined}
            deciding={assist.isPending || save.isPending}
          />
        )}
      </div>

      <aside className="min-w-0 space-y-4 lg:sticky lg:top-24 lg:self-start">
        <div className="rounded-card bg-surface p-5 sm:p-7">
          <p className="flex items-center gap-2 font-semibold">
            <span aria-hidden="true" className={cn("size-2.5 rounded-full", statusDot[shownStatus(posting)])} />
            {t(`employer.vacancies.status.${shownStatus(posting)}`)}
          </p>
          <p className="mt-1 text-[0.9375rem] text-ink-2">{statusLine(posting, i18n)}</p>
          {draft && !readOnly && (
            <p aria-live="polite" className="mt-3 text-sm text-ink-3">
              {save.isPending
                ? t("employer.vacancies.saving")
                : save.isError
                  ? ""
                  : dirty
                    ? t("employer.vacancies.unsaved")
                    : t("employer.vacancies.saved")}
            </p>
          )}
          {!draft && !readOnly && dirty && <p className="mt-3 text-sm text-apricot-ink">{t("employer.vacancies.unsaved")}</p>}
          {recheck && (
            <p className="mt-3 rounded-panel bg-canvas px-4 py-3 text-sm leading-relaxed text-ink-2">
              {t("employer.review.editor.recheck", { count: reviewable })}
            </p>
          )}

          {(draft || posting.status === "paused") && !readOnly && missing.length > 0 && (
            <div className="mt-4 rounded-panel bg-canvas p-4 text-[0.9375rem]">
              <p className="font-semibold">{t("employer.vacancies.missingLead")}</p>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-ink-2">
                {missing.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            </div>
          )}

          {error && (
            <p role="alert" className="mt-4 text-[0.9375rem] text-danger">
              {save.isError ? t("employer.vacancies.saveFailed") : errorMessage(i18n, error)}
            </p>
          )}

          {!readOnly && (
            <div className="mt-5 flex flex-wrap gap-2">
              {draft && (
                <>
                  <Button
                    busy={publish.isPending || check.run.isPending}
                    disabled={missing.length > 0 || save.isPending}
                    onClick={() => void publishNow().catch(() => undefined)}
                  >
                    {t("employer.vacancies.actions.publish")}
                  </Button>
                  <Button
                    variant="quiet"
                    busy={remove.isPending}
                    onClick={() => {
                      if (window.confirm(t("employer.vacancies.deleteConfirm")))
                        remove.mutate(posting.id, { onSuccess: () => void navigate({ to: "/employer/vacancies" }) });
                    }}
                  >
                    {t("employer.vacancies.actions.deleteDraft")}
                  </Button>
                </>
              )}
              {!draft && dirty && (
                <>
                  <Button busy={save.isPending} onClick={saveLive}>
                    {t("employer.vacancies.actions.save")}
                  </Button>
                  <Button variant="secondary" onClick={() => setForm(baseline)}>
                    {t("employer.vacancies.actions.discard")}
                  </Button>
                </>
              )}
              {!dirty && posting.status === "paused" && (
                <Button busy={publish.isPending} disabled={missing.length > 0} onClick={() => void publishNow().catch(() => undefined)}>
                  {t("employer.vacancies.actions.resume")}
                </Button>
              )}
              {!dirty && posting.status === "published" && (
                <>
                  <Button
                    variant="secondary"
                    busy={action.isPending}
                    onClick={() => action.mutate({ postingId: posting.id, action: "pause" })}
                  >
                    {t("employer.vacancies.actions.pause")}
                  </Button>
                  <Button
                    variant="secondary"
                    busy={action.isPending}
                    onClick={() => action.mutate({ postingId: posting.id, action: "extend" })}
                  >
                    {t("employer.vacancies.actions.extend")}
                  </Button>
                </>
              )}
              {!draft && !dirty && (
                <Button variant="quiet" className="text-danger" onClick={() => setClosing(true)}>
                  {t("employer.vacancies.actions.close")}
                </Button>
              )}
            </div>
          )}
          {readOnly && posting.canExtend && !company.suspended && (
            <div className="mt-5">
              <Button busy={action.isPending} onClick={() => action.mutate({ postingId: posting.id, action: "extend" })}>
                {t("employer.vacancies.actions.extend")}
              </Button>
            </div>
          )}
        </div>
        {closing && <CloseDialog posting={posting} onClose={() => setClosing(false)} onDone={() => setClosing(false)} />}
        {shownStatus(posting) === "published" && posting.vacancyId && (
          <SharePosting
            companyId={company.id}
            postingId={posting.id}
            vacancyId={posting.vacancyId}
            title={posting.content.title ?? ""}
            writable={!company.suspended}
          />
        )}
        <Preview form={form} company={company} posting={posting} dirty={dirty} />
        <AssistantPanel
          ref={panel}
          check={posting.assist.check}
          applied={applied}
          running={check.run.isPending}
          dismissing={check.dismiss.isPending}
          error={check.run.error ?? check.dismiss.error}
          readOnly={readOnly}
          canApply={!dirty}
          notice={notice}
          onRun={() => void runCheck().catch(() => undefined)}
          onApply={applySuggestion}
          onDismiss={(s) => check.dismiss.mutate(s.id)}
        />
      </aside>
    </div>
  );
}
