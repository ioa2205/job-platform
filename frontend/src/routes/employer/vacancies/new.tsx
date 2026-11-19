import { useQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useId, useRef, useState } from "react";
import { isApiError } from "@/api/errors";
import { Button } from "@/components/Button";
import { Icon } from "@/components/Icon";
import { fieldClass } from "@/features/employer/CompanyForm";
import { SetupSteps } from "@/features/employer/SetupSteps";
import { postingsQueryOptions, useCreatePosting, useParsePost, type Posting, type PostingInput } from "@/features/employer/postings";
import {
  MAX_PHOTOS,
  NOTES_MAX,
  NOTES_MIN,
  PHOTO_TYPES,
  photoProblem,
  useDraftFromNotes,
  useDuplicatePosting,
} from "@/features/employer/writing";
import { useWorkspace } from "@/features/employer/workspace";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { cn } from "@/lib/cn";
import { formatDate } from "@/lib/dates";
import { errorMessage } from "@/lib/errorMessage";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

const MAX_TEXT = 20_000;
const AGAIN_SHOWN = 5;
const WAYS = ["notes", "paste", "blank"] as const;
type Way = (typeof WAYS)[number];

/**
 * Step 1 (HIRING_PLAN.md H2): tell the assistant in a few words (with photos of a notice), paste a post already
 * written, or start blank; or post a closed vacancy again. Every way creates a draft at once and opens the editor
 * on it, so nothing typed is lost.
 */
export const Route = createFileRoute("/employer/vacancies/new")({
  // `setup`: arrived from a new company's guided setup (step 3 of 3).
  validateSearch: (search: Record<string, unknown>): { setup?: true } =>
    search.setup === true || search.setup === "true" ? { setup: true } : {},
  component: NewPostingPage,
});

const areaClass = cn(fieldClass, "mt-2 h-auto py-3 leading-relaxed");

function NewPostingPage() {
  const i18n = useI18n();
  const { t } = i18n;
  const navigate = useNavigate();
  const { selected } = useWorkspace();
  const { setup } = Route.useSearch();
  useDocumentTitle(t("employer.vacancies.start.title"));
  const id = useId();
  const [way, setWay] = useState<Way>("notes");
  const [text, setText] = useState("");
  const [notes, setNotes] = useState("");
  const [photos, setPhotos] = useState<File[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const companyId = selected?.id ?? "";
  const parse = useParsePost(companyId);
  const create = useCreatePosting(companyId);
  const write = useDraftFromNotes(companyId);
  const again = useDuplicatePosting(companyId);
  const list = useQuery({ ...postingsQueryOptions(companyId), enabled: !!selected && !selected.suspended });
  if (!selected) return null;

  const edit = (posting: Posting, written?: "ok" | "fallback") =>
    void navigate({ to: "/employer/vacancies/$postingId/edit", params: { postingId: posting.id }, search: written ? { written } : {} });

  const open = (content: PostingInput, sourceText: string | null) => create.mutate({ content, sourceText }, { onSuccess: (p) => edit(p) });

  const fill = () => {
    const source = text.trim();
    if (!source) return;
    parse.mutate(source, {
      onSuccess: ({ content, more }) => {
        if (!content) announce(t("employer.vacancies.start.notFound"));
        else if (more > 0) announce(t("employer.vacancies.start.more", { count: more }));
        const { requirements: _derived, ...input } = content ?? {};
        open(content ? input : { description: source.slice(0, 8000) }, source);
      },
    });
  };

  const writeIt = () => {
    const words = notes.trim();
    if (words.length < NOTES_MIN) return setProblem(t("employer.writing.start.tooShort"));
    setProblem(null);
    announce(t("employer.writing.start.writing"));
    write.mutate(
      { notes: words, photos },
      {
        onSuccess: (result) => {
          announce(t(result.drafted ? "employer.writing.start.written" : "employer.writing.start.notDrafted"));
          edit(result.posting, result.drafted ? "ok" : "fallback");
        },
      },
    );
  };

  const addPhotos = (files: FileList | null) => {
    if (!files) return;
    const chosen = [...photos, ...Array.from(files)];
    const bad = chosen.map(photoProblem).find(Boolean);
    if (chosen.length > MAX_PHOTOS) setProblem(t("employer.writing.start.tooManyPhotos"));
    else if (bad === "photo_too_large") setProblem(t("employer.writing.start.photoTooLarge"));
    else if (bad) setProblem(t("employer.writing.start.photoType"));
    else {
      setProblem(null);
      setPhotos(chosen);
    }
    if (fileInput.current) fileInput.current.value = "";
  };

  const busy = parse.isPending || create.isPending || write.isPending || again.isPending;
  const error = parse.error ?? create.error ?? write.error ?? again.error;
  const errorText = error
    ? isApiError(error) && error.code === "rate_limited"
      ? t("employer.writing.start.tooMany")
      : errorMessage(i18n, error)
    : null;
  const closed = (list.data ?? [])
    .filter((p) => p.status === "closed" && p.origin === "direct")
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, AGAIN_SHOWN);
  const notesLength = notes.trim().length;

  return (
    <div className="max-w-3xl pt-2 lg:pt-6">
      {setup && <SetupSteps step={3} className="mb-6" />}
      <p className="text-sm text-ink-3">{t("employer.vacancies.step", { step: 1 })}</p>
      <h1 className="mt-2 font-display text-display-md font-medium lg:text-display-lg">{t("employer.vacancies.start.title")}</h1>
      <p className="mt-4 text-lg leading-relaxed text-ink-2">{t("employer.writing.start.lead")}</p>
      {selected.suspended ? null : (
        <>
          <fieldset className="mt-10">
            <legend className="text-sm font-semibold">{t("employer.writing.start.ways")}</legend>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              {WAYS.map((w) => (
                <label
                  key={w}
                  className={cn(
                    "flex min-h-24 cursor-pointer flex-col gap-1 rounded-panel p-4 transition-colors has-focus-visible:outline-2 has-focus-visible:outline-ink",
                    way === w ? "bg-ink text-white" : "bg-surface hover:bg-lime-soft",
                  )}
                >
                  <input type="radio" name={`${id}-way`} value={w} checked={way === w} onChange={() => setWay(w)} className="sr-only" />
                  <span className="font-semibold">{t(`employer.writing.start.${w}`)}</span>
                  <span className={cn("text-[0.875rem] leading-snug", way === w ? "text-white/80" : "text-ink-3")}>
                    {t(`employer.writing.start.${w}Body`)}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="mt-4 rounded-card bg-surface p-5 sm:p-7">
            {way === "notes" && (
              <>
                <label htmlFor={`${id}-notes`} className="block text-sm font-semibold">
                  {t("employer.writing.start.notesLabel")}
                </label>
                <textarea
                  id={`${id}-notes`}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  maxLength={NOTES_MAX}
                  rows={6}
                  placeholder={t("employer.writing.start.notesPlaceholder")}
                  aria-describedby={`${id}-notes-help`}
                  className={areaClass}
                />
                <p id={`${id}-notes-help`} className="mt-2 flex flex-wrap justify-between gap-2 text-[0.8125rem] text-ink-3">
                  <span>{t("employer.writing.start.notesHelp")}</span>
                  <span aria-hidden="true">
                    {i18n.formatNumber(notesLength)} / {i18n.formatNumber(NOTES_MAX)}
                  </span>
                </p>

                <div className="mt-6">
                  <p className="text-sm font-semibold">
                    {t("employer.writing.start.photos")}
                    <span className="font-normal text-ink-3"> · {t("employer.form.optional")}</span>
                  </p>
                  <p id={`${id}-photos-help`} className="mt-1 text-[0.8125rem] text-ink-3">
                    {t("employer.writing.start.photosHelp")}
                  </p>
                  {photos.length > 0 && (
                    <ul className="mt-3 space-y-2">
                      {photos.map((photo, index) => (
                        <li
                          key={`${photo.name}-${index}`}
                          className="flex min-w-0 items-center gap-2 rounded-panel bg-canvas px-4 py-2 text-[0.9375rem]"
                        >
                          <Icon name="camera" size={18} aria-hidden="true" className="shrink-0 text-ink-3" />
                          <span className="min-w-0 flex-1 truncate">{photo.name}</span>
                          <Button
                            variant="quiet"
                            aria-label={t("employer.writing.start.removePhoto", { name: photo.name })}
                            onClick={() => setPhotos(photos.filter((_, i) => i !== index))}
                          >
                            <Icon name="close" />
                          </Button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {photos.length < MAX_PHOTOS && (
                    <>
                      <input
                        ref={fileInput}
                        id={`${id}-photos`}
                        type="file"
                        accept={PHOTO_TYPES.join(",")}
                        multiple
                        aria-describedby={`${id}-photos-help`}
                        onChange={(e) => addPhotos(e.target.files)}
                        className="sr-only"
                      />
                      <Button variant="secondary" className="mt-3 bg-canvas" onClick={() => fileInput.current?.click()}>
                        <Icon name="plus" />
                        {t("employer.writing.start.addPhotos")}
                      </Button>
                    </>
                  )}
                </div>
                {write.isPending && (
                  <p aria-live="polite" className="mt-4 text-[0.9375rem] text-ink-2">
                    {t("employer.writing.start.writing")}
                  </p>
                )}
                {(problem || errorText) && (
                  <p role="alert" className="mt-4 text-[0.9375rem] text-danger">
                    {problem ?? errorText}
                  </p>
                )}
                <div className="mt-6">
                  <Button size="lg" busy={write.isPending} disabled={busy || notesLength === 0} onClick={writeIt}>
                    {t("employer.writing.start.write")}
                  </Button>
                </div>
              </>
            )}

            {way === "paste" && (
              <>
                <label htmlFor={`${id}-text`} className="block text-sm font-semibold">
                  {t("employer.vacancies.start.paste")}
                </label>
                <textarea
                  id={`${id}-text`}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  maxLength={MAX_TEXT}
                  rows={12}
                  aria-describedby={`${id}-help`}
                  className={areaClass}
                />
                <p id={`${id}-help`} className="mt-2 text-[0.8125rem] text-ink-3">
                  {t("employer.vacancies.start.pasteHelp")}
                </p>
                {parse.isPending && (
                  <p aria-live="polite" className="mt-4 text-[0.9375rem] text-ink-2">
                    {t("employer.vacancies.start.reading")}
                  </p>
                )}
                {errorText && (
                  <p role="alert" className="mt-4 text-[0.9375rem] text-danger">
                    {errorText}
                  </p>
                )}
                <div className="mt-6">
                  <Button size="lg" busy={parse.isPending || create.isPending} disabled={busy || !text.trim()} onClick={fill}>
                    {t("employer.vacancies.start.fill")}
                  </Button>
                </div>
              </>
            )}

            {way === "blank" && (
              <>
                <p className="text-[0.9375rem] leading-relaxed text-ink-2">{t("employer.writing.start.blankBody")}</p>
                {errorText && (
                  <p role="alert" className="mt-4 text-[0.9375rem] text-danger">
                    {errorText}
                  </p>
                )}
                <div className="mt-6">
                  <Button size="lg" busy={create.isPending} disabled={busy} onClick={() => open({}, null)}>
                    {t("employer.vacancies.start.blank")}
                  </Button>
                </div>
              </>
            )}
          </div>

          {closed.length > 0 && (
            <section aria-labelledby={`${id}-again`} className="mt-10">
              <h2 id={`${id}-again`} className="text-lg font-semibold">
                {t("employer.writing.start.again")}
              </h2>
              <p className="mt-1 text-[0.9375rem] text-ink-2">{t("employer.writing.start.againLead")}</p>
              <ul className="mt-4 space-y-2">
                {closed.map((p) => {
                  const title = p.content.title || t("employer.vacancies.untitled");
                  return (
                    <li key={p.id} className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-panel bg-surface px-4 py-3">
                      <div className="min-w-0">
                        <p className="font-semibold wrap-break-word">{title}</p>
                        <p className="text-sm text-ink-3">
                          {t("employer.writing.start.closedOn", {
                            date: formatDate(p.updatedAt, i18n.locale, { day: "numeric", month: "long" }),
                          })}
                        </p>
                      </div>
                      <Button
                        variant="secondary"
                        className="bg-canvas"
                        busy={again.isPending && again.variables === p.id}
                        disabled={busy}
                        aria-label={t("employer.writing.start.againLabel", { title })}
                        onClick={() => again.mutate(p.id, { onSuccess: (posting) => edit(posting) })}
                      >
                        {t("employer.writing.start.againAction")}
                      </Button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}
