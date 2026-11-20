import { useId, useState } from "react";
import { Button } from "@/components/Button";
import { buttonClass } from "@/components/buttonStyles";
import { Icon } from "@/components/Icon";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/errorMessage";
import { fieldClass } from "./CompanyForm";
import {
  contactLinks,
  MESSAGE_DETAILS_MAX,
  MESSAGE_PURPOSES,
  useChangeStage,
  useDraftMessage,
  type MessagePurpose,
  type Submission,
} from "./submissions";

/**
 * "Write a message" on an applicant's page (HIRING_PLAN.md H4 frontend 5): a purpose chip writes a draft in the
 * applicant's language into an editable box, with Copy, Open Telegram (when the CV has a handle) and Call. The app
 * never sends it. After Copy it asks whether they made contact, and offers "Mark as contacted" when that step is open.
 */
export function MessagePanel({ companyId, submission }: { companyId: string; submission: Submission }) {
  const i18n = useI18n();
  const { t } = i18n;
  const draft = useDraftMessage(companyId, submission.id);
  const change = useChangeStage(companyId);
  const [purpose, setPurpose] = useState<MessagePurpose | null>(null);
  const [details, setDetails] = useState("");
  const [text, setText] = useState("");
  const [source, setSource] = useState<"ai" | "template" | null>(null);
  const [copied, setCopied] = useState(false);
  const detailsId = useId();
  const draftId = useId();
  const titleId = useId();
  const contacts = contactLinks(submission.contacts);
  const telegram = contacts.find((c) => c.kind === "telegram");
  const call = contacts.find((c) => c.kind === "call");
  // Only before contact: someone at interview or offer was already contacted.
  const canMark = ["new", "viewed", "shortlisted"].includes(submission.stage);

  const write = (next: MessagePurpose) => {
    setPurpose(next);
    setCopied(false);
    draft.mutate(
      { purpose: next, details },
      {
        onSuccess: (result) => {
          setText(result.text);
          setSource(result.source);
          announce(t("employer.answering.message.draft"));
        },
      },
    );
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      announce(t("employer.answering.message.copied"));
    } catch {
      // Clipboard blocked (an old browser or the Mini App): the text stays selectable in the box.
      setCopied(true);
    }
  };

  return (
    <section aria-labelledby={titleId} className="rounded-card bg-surface p-6">
      <h2 id={titleId} className="text-xl font-semibold">
        {t("employer.answering.message.title")}
      </h2>
      <p className="mt-1 text-sm leading-relaxed text-ink-3">{t("employer.answering.message.lead")}</p>
      <label htmlFor={detailsId} className="mt-4 block text-[0.9375rem] font-semibold">
        {t("employer.answering.message.details")}
      </label>
      <input
        id={detailsId}
        value={details}
        maxLength={MESSAGE_DETAILS_MAX}
        onChange={(event) => setDetails(event.target.value)}
        className={cn(fieldClass, "mt-2")}
      />
      <div className="mt-4 flex flex-wrap gap-2">
        {MESSAGE_PURPOSES.map((code) => (
          <button
            key={code}
            type="button"
            aria-pressed={purpose === code}
            disabled={draft.isPending}
            onClick={() => write(code)}
            className={cn(
              "min-h-11 rounded-full px-4 text-[0.9375rem] font-semibold transition-colors disabled:cursor-wait",
              purpose === code ? "bg-ink text-canvas" : "bg-canvas text-ink hover:bg-lime-soft",
            )}
          >
            {t(`employer.answering.message.purposes.${code}`)}
          </button>
        ))}
      </div>
      {draft.isPending && (
        <p role="status" className="mt-4 text-sm text-ink-3">
          {t("employer.answering.message.writing")}
        </p>
      )}
      {draft.error && (
        <p role="alert" className="mt-4 text-sm text-danger">
          {errorMessage(i18n, draft.error)}
        </p>
      )}
      {text && !draft.isPending && (
        <div className="mt-5">
          <label htmlFor={draftId} className="text-[0.9375rem] font-semibold">
            {t("employer.answering.message.draft")}
          </label>
          <textarea
            id={draftId}
            value={text}
            rows={7}
            maxLength={2000}
            onChange={(event) => setText(event.target.value)}
            className={cn(fieldClass, "mt-2 min-h-40 py-3 leading-relaxed")}
          />
          {source === "template" && <p className="mt-2 text-sm text-ink-3">{t("employer.answering.message.template")}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button onClick={() => void copy()} disabled={!text.trim()}>
              <Icon name={copied ? "check" : "document"} size={18} aria-hidden="true" />
              {t(copied ? "employer.answering.message.copied" : "employer.answering.message.copy")}
            </Button>
            {telegram && (
              <a
                href={telegram.href}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(buttonClass({ variant: "secondary" }), "bg-canvas")}
              >
                <Icon name="telegram" size={18} aria-hidden="true" />
                {t("employer.answering.message.telegram")}
              </a>
            )}
            {call && (
              <a href={call.href} className={cn(buttonClass({ variant: "secondary" }), "bg-canvas")}>
                <Icon name="phone" size={18} aria-hidden="true" />
                {t("employer.answering.message.call")}
              </a>
            )}
          </div>
          {copied && canMark && (
            <div className="mt-4 flex flex-wrap items-center gap-3 rounded-panel bg-lime-soft px-4 py-3 text-lime-ink">
              <p className="font-semibold">{t("employer.answering.message.markPrompt")}</p>
              <Button
                variant="secondary"
                className="bg-surface"
                busy={change.isPending}
                onClick={() =>
                  change.mutate(
                    { submissionId: submission.id, stage: "contacted" },
                    {
                      onSuccess: () => announce(t("employer.applicants.detail.saved", { stage: t("employer.applicants.stage.contacted") })),
                    },
                  )
                }
              >
                {t("employer.answering.message.mark")}
              </Button>
              {change.error && (
                <p role="alert" className="w-full text-sm text-danger">
                  {errorMessage(i18n, change.error)}
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
