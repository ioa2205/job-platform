import { DownloadLink } from "@/features/telegram/DownloadLink";
import { useState } from "react";
import type { Application } from "@/api/types";
import { Button } from "@/components/Button";
import { Icon } from "@/components/Icon";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { errorMessage } from "@/lib/errorMessage";
import { CvPreview } from "./CvPreview";
import { cvHref } from "./links";
import { usePatchApplication } from "./queries";

export function MessageCard({
  application,
  readOnly = false,
  gmail,
}: {
  application: Application;
  readOnly?: boolean;
  gmail?: string | null;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const materials = application.materials;
  const [editing, setEditing] = useState(false);
  const [subject, setSubject] = useState(materials?.message.subject ?? "");
  const [body, setBody] = useState(materials?.message.body ?? "");
  const [validation, setValidation] = useState("");
  const patch = usePatchApplication(application.id);
  if (!materials) return null;
  const name = materials.cv.fullName?.trim().replace(/\s+/g, "_");
  const fileName = name ? `${name}_CV.pdf` : t("applications.cvFile");
  const submit = () => {
    if (!body.trim()) return setValidation(t("applications.bodyRequired"));
    if (body.length > 5000) return setValidation(t("applications.bodyTooLong"));
    if (subject.length > 300) return setValidation(t("applications.subjectTooLong"));
    setValidation("");
    patch.mutate(
      { message: { subject: subject.trim() || null, body } },
      {
        onSuccess: () => {
          setEditing(false);
          announce(t("applications.savedWording"));
        },
      },
    );
  };
  return (
    <section className="min-w-0 rounded-card bg-surface p-6 shadow-card sm:p-10">
      <div className="flex items-start justify-between gap-4">
        <dl className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-2 text-[0.9375rem]">
          <dt className="text-ink-3">{t("applications.to")}</dt>
          <dd className="font-semibold wrap-break-word">{application.instructions.target}</dd>
          {application.channel === "email" && gmail && (
            <>
              <dt className="text-ink-3">{t("applications.from")}</dt>
              <dd className="font-semibold wrap-break-word">
                {gmail} <span className="font-normal text-ink-3">· {t("applications.yourGmail")}</span>
              </dd>
            </>
          )}
          {(materials.message.subject || editing) && (
            <>
              <dt className="text-ink-3">{t("applications.subject")}</dt>
              <dd className="font-semibold wrap-break-word">
                {editing ? (
                  <input
                    aria-label={t("applications.subject")}
                    className="w-full rounded-panel bg-canvas px-3 py-2"
                    value={subject}
                    maxLength={300}
                    onChange={(event) => setSubject(event.target.value)}
                  />
                ) : (
                  materials.message.subject
                )}
              </dd>
            </>
          )}
        </dl>
        <div className="flex shrink-0 flex-col items-end gap-2">
          <span className="rounded-full bg-canvas px-3 py-1.5 text-xs text-ink-2">
            {t("applications.inLanguage", { language: i18n.tCode("languages", application.language) ?? t("languages.fallback") })}
          </span>
          {!readOnly && !editing && (
            <Button variant="quiet" onClick={() => setEditing(true)}>
              {t("applications.edit")}
            </Button>
          )}
        </div>
      </div>
      <div className="mt-8 text-[1.0625rem] leading-relaxed">
        {editing ? (
          <textarea
            aria-label={t("applications.messageBody")}
            className="min-h-64 w-full rounded-panel bg-canvas p-4"
            value={body}
            onChange={(event) => setBody(event.target.value)}
          />
        ) : (
          <p className="whitespace-pre-line">{materials.message.body}</p>
        )}
      </div>
      {editing && (
        <div className="mt-4 flex gap-2">
          <Button busy={patch.isPending} onClick={submit}>
            {t("applications.save")}
          </Button>
          <Button
            variant="secondary"
            disabled={patch.isPending}
            onClick={() => {
              setEditing(false);
              setBody(materials.message.body);
              setSubject(materials.message.subject ?? "");
              setValidation("");
            }}
          >
            {t("applications.cancel")}
          </Button>
        </div>
      )}
      {(validation || patch.error) && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {validation || errorMessage(i18n, patch.error)}
        </p>
      )}
      <div className="mt-8 flex flex-wrap gap-3">
        {!readOnly && application.profileChanged ? (
          <p className="text-sm text-ink-3">{t("cvExports.staleDownload")}</p>
        ) : (
          <DownloadLink
            href={cvHref(application.id)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-12 max-w-full items-center gap-3 rounded-panel bg-canvas px-4 py-3 font-semibold"
          >
            <Icon name="document" />
            <span className="truncate">{fileName}</span>
            <span className="rounded-full bg-lime-soft px-2 py-1 text-xs text-lime-ink">{t("applications.tailored")}</span>
          </DownloadLink>
        )}
        <CvPreview cv={materials.cv} language={application.language} />
      </div>
    </section>
  );
}
