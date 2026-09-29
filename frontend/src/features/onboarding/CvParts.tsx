import { isMiniApp } from "@/features/telegram/webApp";
import { Link } from "@tanstack/react-router";
import { useEffect, useId, useState, type ReactNode } from "react";
import { Button } from "@/components/Button";
import { Icon } from "@/components/Icon";
import { QrCode } from "@/features/auth/parts";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/cn";
import { useReducedMotion } from "@/lib/motion";
import { CV_ACCEPT, MAX_CV_MB } from "./cvFile";

/** The big white drop target. The whole card is the file picker's label, so a click or a keypress opens it. */
export function DropZone({ onFile }: { onFile: (file: File) => void }) {
  const { t } = useI18n();
  const [over, setOver] = useState(false);
  const id = useId();
  return (
    // Dropping a file is a shortcut for pointer users; the label below is the accessible way in.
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
        const file = event.dataTransfer.files[0];
        if (file) onFile(file);
      }}
    >
      <label
        htmlFor={id}
        className={cn(
          "group flex cursor-pointer flex-col items-center justify-center gap-4 rounded-card bg-surface px-6 py-12 text-center transition-[background-color,box-shadow] duration-300 has-[:focus-visible]:shadow-[0_0_0_3px_var(--d09-lime)] sm:py-20",
          over && "bg-lime-soft shadow-[0_0_0_3px_var(--d09-lime)]",
        )}
      >
        <input
          id={id}
          type="file"
          accept={CV_ACCEPT}
          className="sr-only"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) onFile(file);
          }}
        />
        <span
          aria-hidden="true"
          className={cn(
            "flex size-16 items-center justify-center rounded-[1.25rem] bg-lime-soft text-ink transition-transform duration-300 ease-settle group-hover:-translate-y-1",
            over && "-translate-y-1 bg-lime",
          )}
        >
          <Icon name="upload" size={22} />
        </span>
        <span className="text-lg font-semibold text-ink sm:text-xl">
          {over ? (
            t("onboarding.cv.dropHere")
          ) : (
            <>
              <span className="hidden sm:inline">{t("onboarding.cv.drop")}</span>
              <span className="sm:hidden">{t("onboarding.cv.dropPhone")}</span>
            </>
          )}
        </span>
        <span className="text-[0.9375rem] text-ink-3">{t("onboarding.cv.types", { mb: MAX_CV_MB })}</span>
      </label>
    </div>
  );
}

const optionClass =
  "flex min-h-[5.5rem] w-full cursor-pointer flex-col items-start justify-center gap-1 rounded-panel bg-ink/6 px-6 py-4 text-left transition-colors duration-200 hover:bg-lime-soft has-[:focus-visible]:shadow-[0_0_0_3px_var(--d09-lime)]";

function OptionText({ title, body }: { title: string; body: ReactNode }) {
  return (
    <>
      <span className="font-semibold text-ink">{title}</span>
      <span className="text-[0.9375rem] text-ink-3">{body}</span>
    </>
  );
}

/** The other ways in: answer questions; on a phone, photograph a paper CV; on a computer, continue on the phone. */
export function CvOptions({ onFile, allowQuestions = true }: { onFile: (file: File) => void; allowQuestions?: boolean }) {
  const { t } = useI18n();
  const [qr, setQr] = useState(false);
  const photoId = useId();
  return (
    <>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {allowQuestions && (
          <Link to="/onboarding/questions" className={optionClass}>
            <OptionText title={t("onboarding.cv.questions")} body={t("onboarding.cv.questionsBody")} />
          </Link>
        )}
        <label htmlFor={photoId} className={cn(optionClass, !isMiniApp() && "sm:hidden")}>
          <input
            id={photoId}
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) onFile(file);
            }}
          />
          <OptionText title={t("onboarding.cv.photo")} body={t("onboarding.cv.photoBody")} />
        </label>
        {allowQuestions && !isMiniApp() && (
          <div className="hidden sm:block">
            <button type="button" aria-expanded={qr} onClick={() => setQr((open) => !open)} className={optionClass}>
              <OptionText title={t("onboarding.cv.onPhone")} body={t("onboarding.cv.onPhoneBody")} />
            </button>
          </div>
        )}
      </div>
      {qr && (
        <div className="mt-3 hidden animate-fade-in items-center gap-8 rounded-card bg-surface p-6 sm:flex">
          <QrCode value={`${window.location.origin}/onboarding/cv`} label={t("onboarding.cv.onPhoneQr")} className="w-36 shrink-0" />
          <p className="flex-1 text-[0.9375rem] leading-relaxed text-ink-2">{t("onboarding.cv.onPhoneHint")}</p>
          <Button variant="quiet" size="sm" onClick={() => setQr(false)}>
            {t("onboarding.cv.close")}
          </Button>
        </div>
      )}
    </>
  );
}

const LOOKING_FOR = ["lookJobs", "lookSkills", "lookLanguages", "lookMissing"] as const;

/**
 * While the CV is sent and read: a page with a lime band reading it top to bottom, and what the
 * assistant is looking for, lit one after another. Only the heading is announced.
 */
export function ReadingCard({ name, phase }: { name: string; phase: "uploading" | "reading" }) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const [lit, setLit] = useState(0);

  useEffect(() => {
    if (reduced) return;
    const timer = window.setInterval(() => setLit((index) => (index + 1) % LOOKING_FOR.length), 1600);
    return () => window.clearInterval(timer);
  }, [reduced]);

  return (
    <div className="flex flex-col items-start gap-8 rounded-card bg-surface p-6 sm:flex-row sm:items-center sm:p-10">
      <div aria-hidden="true" className="relative h-44 w-36 shrink-0 overflow-hidden rounded-tile bg-canvas p-4">
        <span className="block h-2.5 w-2/3 rounded-full bg-ink/20" />
        {[92, 78, 85, 60, 88, 70, 80, 52].map((width, index) => (
          <span
            key={index}
            style={{ width: `${width}%` }}
            className={cn("mt-2.5 block h-1.5 rounded-full bg-ink/10", index === 3 && "mb-4")}
          />
        ))}
        <span className="absolute inset-x-0 top-0 h-1/4 animate-read bg-linear-to-b from-transparent via-lime/70 to-transparent" />
      </div>
      <div className="min-w-0">
        <p role="status" className="font-display text-[1.375rem] leading-tight font-medium tracking-[-0.02em] sm:text-[1.625rem]">
          {phase === "uploading" ? t("onboarding.cv.uploading") : t("onboarding.cv.reading")}
        </p>
        <p className="mt-2 truncate text-[0.9375rem] text-ink-3">{name}</p>
        <p className="mt-1 text-[0.9375rem] text-ink-3">{t("onboarding.cv.readingBody")}</p>
        <ul aria-label={t("onboarding.cv.lookingFor")} className="mt-6 flex flex-wrap gap-2">
          {LOOKING_FOR.map((key, index) => (
            <li
              key={key}
              className={cn(
                "rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors duration-500",
                !reduced && index === lit ? "bg-lime text-ink" : "bg-canvas text-ink-2",
              )}
            >
              {t(`onboarding.cv.${key}`)}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export function ReadCard({ name, count, onReplace }: { name: string; count: number; onReplace: () => void }) {
  const { t } = useI18n();
  return (
    <div className="flex flex-col items-start gap-6 rounded-card bg-surface p-6 sm:flex-row sm:items-center sm:p-10">
      <span aria-hidden="true" className="flex size-16 shrink-0 animate-pop items-center justify-center rounded-full bg-lime text-ink">
        <Icon name="check" size={26} strokeWidth={2.2} />
      </span>
      <div className="min-w-0 flex-1">
        <p role="status" className="font-display text-[1.375rem] leading-tight font-medium tracking-[-0.02em] sm:text-[1.625rem]">
          {t("onboarding.cv.read", { count })}
        </p>
        <p className="mt-2 flex items-center gap-2 text-[0.9375rem] text-ink-3">
          <Icon name="document" className="shrink-0" />
          <span className="truncate">{name}</span>
        </p>
      </div>
      <Button variant="secondary" className="bg-canvas" onClick={onReplace}>
        {t("onboarding.cv.another")}
      </Button>
    </div>
  );
}

export function FailedCard({
  message,
  onRetry,
  allowQuestions = true,
}: {
  message: string;
  onRetry: () => void;
  allowQuestions?: boolean;
}) {
  const { t } = useI18n();
  return (
    <div role="alert" className="flex flex-col items-start gap-5 rounded-card bg-apricot-soft p-6 text-apricot-ink sm:p-10">
      <div>
        <p className="text-lg font-semibold">{message}</p>
        <p className="mt-1.5">{t("onboarding.cv.failedBody")}</p>
      </div>
      <div className="flex flex-wrap gap-3">
        <Button onClick={onRetry}>
          <Icon name="upload" />
          {t("onboarding.cv.tryAgain")}
        </Button>
        {allowQuestions && (
          <Link to="/onboarding/questions" className="inline-flex min-h-11 items-center px-2 font-semibold hover:underline">
            {t("onboarding.cv.questions")}
          </Link>
        )}
      </div>
    </div>
  );
}
