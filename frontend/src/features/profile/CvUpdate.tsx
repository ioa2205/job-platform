import { useId, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { api, unwrap } from "@/api/client";
import type { CvDocument, Fact, Profile } from "@/api/types";
import type { paths } from "@/api/schema";
import { Button } from "@/components/Button";
import { buttonClass } from "@/components/buttonStyles";
import { Icon } from "@/components/Icon";
import { EmptyState, ErrorState, QueryState, Skeleton } from "@/components/States";
import { CvOptions, DropZone, FailedCard, ReadingCard } from "@/features/onboarding/CvParts";
import { checkCvFile, documentName, MAX_CV_MB } from "@/features/onboarding/cvFile";
import { isReading, latestDocument, profileKeys, useDocument, useSendCvText, useUploadCv } from "@/features/onboarding/queries";
import { useI18n } from "@/i18n";
import { formatDay } from "@/lib/dates";
import { errorMessage } from "@/lib/errorMessage";
import { announce } from "@/lib/announce";
import { visibleWebLink, webLink } from "@/lib/cv-links";
import { periodDisplay } from "@/features/applications/cv";
import { sessionKeys } from "@/features/session/queries";

type Review = paths["/api/v1/profile/documents/{id}/changes"]["get"]["responses"][200]["content"]["application/json"];
type Result = NonNullable<Review["applied"]>;
const reviewKey = (id: string) => ["profile", "cv-update", id] as const;

export function CvUpdate({
  profile,
  documentId,
  openDocument,
}: {
  profile: Profile;
  documentId?: string;
  openDocument: (id: string) => void;
}) {
  const { t, locale } = useI18n();
  const latest = latestDocument(profile);
  const pending =
    latest &&
    (isReading(latest) ||
      (latest.status === "processed" && profile.facts.some((fact) => fact.source === "cv" && fact.status === "suggested")));
  return (
    <>
      <ol aria-label={t("cvUpdate.action")} className="mb-6 flex flex-wrap gap-2 text-sm font-semibold">
        <li
          aria-current={!documentId ? "step" : undefined}
          className={`rounded-full px-4 py-2 ${!documentId ? "bg-ink text-white" : "bg-surface text-ink-3"}`}
        >
          {t("cvUpdate.uploadStep")}
        </li>
        <li
          aria-current={documentId ? "step" : undefined}
          className={`rounded-full px-4 py-2 ${documentId ? "bg-ink text-white" : "bg-surface text-ink-3"}`}
        >
          {t("cvUpdate.reviewStep")}
        </li>
      </ol>
      {documentId ? (
        <DocumentUpdate key={documentId} id={documentId} />
      ) : (
        <>
          {pending && (
            <section className="mb-5 flex flex-wrap items-center justify-between gap-4 rounded-card bg-apricot-soft p-5 sm:p-6">
              <div className="min-w-0">
                <h2 className="font-semibold text-apricot-ink">{t("cvUpdate.resumeTitle")}</h2>
                <p className="mt-1 text-sm wrap-anywhere text-ink-2">{documentName(latest, t("onboarding.cv.yourAnswers"))}</p>
              </div>
              <Button variant="secondary" onClick={() => openDocument(latest.id)}>
                {t("cvUpdate.resume")}
              </Button>
            </section>
          )}
          {latest && (
            <p className="mb-4 text-sm wrap-anywhere text-ink-3">
              {t("cvUpdate.currentFile", {
                name: documentName(latest, t("onboarding.cv.yourAnswers")),
                day: formatDay(latest.createdAt, locale),
              })}
            </p>
          )}
          <UploadCv openDocument={openDocument} />
        </>
      )}
    </>
  );
}

function UploadCv({ openDocument }: { openDocument: (id: string) => void }) {
  const i18n = useI18n();
  const { t } = i18n;
  const client = useQueryClient();
  const upload = useUploadCv();
  const paste = useSendCvText();
  const [problem, setProblem] = useState<string | null>(null);
  const [text, setText] = useState("");
  const id = useId();
  const uploaded = (doc: CvDocument) => {
    client.setQueryData<Profile>(profileKeys.profile, (profile) =>
      profile ? { ...profile, documents: [doc, ...profile.documents.filter((item) => item.id !== doc.id)].slice(0, 5) } : profile,
    );
    openDocument(doc.id);
  };
  const send = (file: File) => {
    if (upload.isPending || paste.isPending) return;
    const reason = checkCvFile(file);
    if (reason) return setProblem(t(`onboarding.cv.${reason}`, { mb: MAX_CV_MB }));
    setProblem(null);
    upload.mutate(file, { onSuccess: uploaded, onError: (error) => setProblem(errorMessage(i18n, error)) });
  };
  if (upload.isPending || paste.isPending)
    return <ReadingCard phase="uploading" name={upload.variables?.name ?? t("cvUpdate.pasteLabel")} />;
  return (
    <>
      <DropZone onFile={send} />
      <CvOptions onFile={send} allowQuestions={false} />
      {problem && (
        <p role="alert" className="mt-4 text-sm text-danger">
          {problem}
        </p>
      )}
      <details className="mt-5 rounded-card bg-surface p-5 sm:p-6">
        <summary className="min-h-11 cursor-pointer py-2 font-semibold">{t("cvUpdate.paste")}</summary>
        <form
          className="mt-3"
          onSubmit={(event) => {
            event.preventDefault();
            setProblem(null);
            paste.mutate(text.trim(), { onSuccess: uploaded, onError: (error) => setProblem(errorMessage(i18n, error)) });
          }}
        >
          <label htmlFor={`${id}-text`} className="text-sm font-semibold">
            {t("cvUpdate.pasteLabel")}
          </label>
          <textarea
            id={`${id}-text`}
            value={text}
            minLength={50}
            maxLength={50000}
            required
            rows={7}
            onChange={(event) => setText(event.target.value)}
            className="mt-2 w-full min-w-0 rounded-panel bg-canvas p-4"
          />
          <Button type="submit" className="mt-3">
            {t("cvUpdate.readText")}
          </Button>
        </form>
      </details>
    </>
  );
}

function DocumentUpdate({ id }: { id: string }) {
  const navigate = useNavigate();
  const i18n = useI18n();
  const { t } = i18n;
  const doc = useDocument(id);
  const query = useQuery({
    queryKey: reviewKey(id),
    queryFn: () => unwrap(api.GET("/api/v1/profile/documents/{id}/changes", { params: { path: { id } } })),
    enabled: doc.data?.status === "processed",
    retry: false,
  });
  if (!doc.data)
    return (
      <QueryState query={doc} loading={<Skeleton className="h-64" />}>
        {() => null}
      </QueryState>
    );
  if (doc.data.status === "failed")
    return (
      <FailedCard
        message={t("onboarding.cv.failed")}
        onRetry={() => void navigate({ to: "/profile/update-cv", search: {} })}
        allowQuestions={false}
      />
    );
  if (isReading(doc.data))
    return (
      <>
        <ReadingCard phase="reading" name={documentName(doc.data, t("onboarding.cv.yourAnswers"))} />
        <p className="mt-4 text-sm leading-relaxed text-ink-3">{t("cvUpdate.waiting")}</p>
        {doc.error && <ErrorState error={doc.error} onRetry={() => void doc.refetch()} />}
      </>
    );
  return (
    <QueryState query={query} loading={<Skeleton className="h-80" />}>
      {(review) =>
        review.applied ? (
          <Updated result={review.applied} />
        ) : (
          <ReviewChanges key={review.revision} review={review} reload={() => void query.refetch()} />
        )
      }
    </QueryState>
  );
}

function Updated({ result }: { result: Result }) {
  const { t } = useI18n();
  return (
    <section role="status" className="rounded-card bg-lime-soft p-6 sm:p-9">
      <span aria-hidden="true" className="mb-5 flex size-12 items-center justify-center rounded-full bg-lime">
        <Icon name="check" size={24} />
      </span>
      <h2 className="text-2xl font-semibold">{t("cvUpdate.doneTitle")}</h2>
      <p className="mt-3 text-ink-2">{t("cvUpdate.doneBody", { added: result.added, updated: result.updated })}</p>
      <p className="mt-3 max-w-2xl text-sm leading-relaxed text-ink-3">{t("cvUpdate.snapshots")}</p>
      <Link to="/profile" className={`${buttonClass()} mt-6`}>
        {t("cvUpdate.back")}
      </Link>
    </section>
  );
}

function ReviewChanges({ review, reload }: { review: Review; reload: () => void }) {
  const i18n = useI18n();
  const { t } = i18n;
  const client = useQueryClient();
  const [selected, setSelected] = useState(
    () => new Set(review.changes.filter((change) => change.selected).map((change) => change.incoming.id)),
  );
  const apply = useMutation({
    mutationFn: () =>
      unwrap(
        api.POST("/api/v1/profile/documents/{id}/changes", {
          params: { path: { id: review.document.id } },
          body: { revision: review.revision, acceptedIds: [...selected] },
        }),
      ),
    onSuccess: async (result) => {
      client.setQueryData<Review>(reviewKey(review.document.id), (previous) => (previous ? { ...previous, applied: result } : previous));
      await Promise.all([
        client.invalidateQueries({ queryKey: sessionKeys.me }),
        client.invalidateQueries({ queryKey: profileKeys.profile }),
        client.invalidateQueries({ queryKey: ["feed"] }),
        client.invalidateQueries({ queryKey: ["applications"] }),
        client.invalidateQueries({ queryKey: profileKeys.today }),
        client.invalidateQueries({ queryKey: ["daily-plan"] }),
      ]);
      announce(t("cvUpdate.doneTitle"));
    },
  });
  const changes = review.changes.filter((change) => change.change !== "unchanged");
  const unchanged = review.changes.filter((change) => change.change === "unchanged");
  return (
    <div>
      <h2 className="text-2xl font-semibold">{t("cvUpdate.reviewTitle")}</h2>
      <p className="mt-2 text-sm leading-relaxed text-ink-2">{t("cvUpdate.reviewLead")}</p>
      <div className="my-5 flex flex-wrap gap-2 text-sm">
        <span className="rounded-full bg-lime-soft px-4 py-2">
          {t("cvUpdate.addedCount", { count: changes.filter((change) => change.change === "add").length })}
        </span>
        <span className="rounded-full bg-apricot-soft px-4 py-2">
          {t("cvUpdate.updatedCount", { count: changes.filter((change) => change.change === "update").length })}
        </span>
        <span className="rounded-full bg-surface px-4 py-2">{t("cvUpdate.unchangedCount", { count: unchanged.length })}</span>
      </div>
      {!review.changes.length && (
        <EmptyState
          title={t("cvUpdate.emptyTitle")}
          body={t("cvUpdate.emptyBody")}
          action={
            <Link to="/profile/update-cv" search={{}} className={buttonClass({ variant: "secondary" })}>
              {t("cvUpdate.another")}
            </Link>
          }
        />
      )}
      <fieldset disabled={apply.isPending} className="space-y-4">
        {changes.map((change) => (
          <article key={change.incoming.id} className="min-w-0 rounded-card bg-surface p-5 sm:p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <span
                className={`rounded-full px-3 py-1 text-xs font-semibold ${change.change === "add" ? "bg-lime-soft text-lime-ink" : "bg-apricot-soft text-apricot-ink"}`}
              >
                {t(`cvUpdate.${change.change}`)}
              </span>
              <label className="inline-flex min-h-11 cursor-pointer items-center gap-3 text-sm font-semibold">
                <input
                  type="checkbox"
                  className="size-5 accent-[var(--d09-ink)]"
                  checked={selected.has(change.incoming.id)}
                  onChange={(event) =>
                    setSelected((previous) => {
                      const next = new Set(previous);
                      if (event.target.checked) next.add(change.incoming.id);
                      else next.delete(change.incoming.id);
                      return next;
                    })
                  }
                  aria-label={`${t("cvUpdate.useChange")}: ${change.incoming.text.split("\n")[0]}`}
                />
                {t("cvUpdate.useChange")}
              </label>
            </div>
            {change.current && change.current.source !== "cv" && (
              <p className="mb-3 text-sm font-medium text-apricot-ink">{t("cvUpdate.manual")}</p>
            )}
            {change.ambiguous && <p className="mb-3 text-sm text-apricot-ink">{t("cvUpdate.ambiguous")}</p>}
            <div className={`grid min-w-0 gap-3 ${change.current ? "sm:grid-cols-2" : ""}`}>
              {change.current && (
                <div className="min-w-0 rounded-panel bg-canvas p-4">
                  <p className="mb-2 text-xs font-semibold text-ink-3">{t("cvUpdate.current")}</p>
                  <FactText fact={change.current} />
                </div>
              )}
              <div className="min-w-0 rounded-panel bg-lime-soft/60 p-4">
                <p className="mb-2 text-xs font-semibold text-lime-ink">{t("cvUpdate.incoming")}</p>
                <FactText fact={change.incoming} />
              </div>
            </div>
          </article>
        ))}
      </fieldset>
      {unchanged.length > 0 && (
        <details className="mt-5 rounded-card bg-surface p-5 sm:p-6">
          <summary className="min-h-11 cursor-pointer py-2 font-semibold">
            {t("cvUpdate.unchangedCount", { count: unchanged.length })}
          </summary>
          <ul className="mt-3 space-y-3">
            {unchanged.map((change) => (
              <li key={change.incoming.id} className="rounded-panel bg-canvas p-4">
                <FactText fact={change.incoming} />
              </li>
            ))}
          </ul>
        </details>
      )}
      {review.retained.length > 0 && (
        <details className="mt-5 rounded-card bg-surface p-5 sm:p-6">
          <summary className="min-h-11 cursor-pointer py-2 font-semibold">{t("cvUpdate.retainedTitle")}</summary>
          <p className="mt-2 text-sm leading-relaxed text-ink-3">{t("cvUpdate.retainedHelp")}</p>
          <ul className="mt-4 space-y-3">
            {review.retained.map((fact) => (
              <li key={fact.id} className="rounded-panel bg-canvas p-4">
                <FactText fact={fact} />
              </li>
            ))}
          </ul>
        </details>
      )}
      {apply.error && (
        <div className="mt-5">
          <ErrorState error={apply.error} onRetry={reload} />
        </div>
      )}
      {review.changes.length > 0 && (
        <div className="sticky bottom-[calc(6rem+var(--safe-bottom))] mt-6 flex flex-wrap items-center justify-between gap-3 rounded-card bg-ink p-5 text-white shadow-lg md:bottom-5">
          <div className="min-w-0 flex-1 basis-48">
            <p className="font-semibold">{t("cvUpdate.selected", { count: selected.size })}</p>
            <p className="mt-1 text-sm leading-relaxed text-white/75">{t("cvUpdate.skipped")}</p>
          </div>
          <Button variant="lime" busy={apply.isPending} onClick={() => apply.mutate()}>
            {t(selected.size ? "cvUpdate.apply" : "cvUpdate.finish")}
          </Button>
        </div>
      )}
    </div>
  );
}

function FactText({ fact }: { fact: Fact }) {
  const { t, locale } = useI18n();
  const detail = (value: unknown) => (typeof value === "string" && value.trim() && !fact.text.includes(value.trim()) ? value.trim() : null);
  const description = detail(fact.data.description);
  const bullets = [
    ...(Array.isArray(fact.data.bullets) ? fact.data.bullets : []),
    ...(Array.isArray(fact.data.details) ? fact.data.details : []),
  ].flatMap((value) => (detail(value) ? [String(value)] : []));
  const href = typeof fact.data.url === "string" ? webLink(fact.data.url) : null;
  const dates = [fact.data.start, fact.data.current === true ? "…" : fact.data.end]
    .filter((value): value is string => typeof value === "string" && !!value)
    .join(" – ");
  const label =
    fact.kind === "skill"
      ? t("onboarding.facts.skills")
      : fact.kind === "language"
        ? t("onboarding.facts.languages")
        : fact.kind === "experience"
          ? t("onboarding.facts.experience")
          : null;
  return (
    <>
      <p className="text-xs font-medium text-ink-3">{label}</p>
      <p className="mt-1 text-sm leading-relaxed wrap-anywhere whitespace-pre-line text-ink">{fact.text}</p>
      {dates && <p className="mt-2 text-xs text-ink-3">{periodDisplay(dates, locale)}</p>}
      {description && <p className="mt-2 text-sm leading-relaxed wrap-anywhere whitespace-pre-line text-ink-2">{description}</p>}
      {bullets.length > 0 && (
        <ul className="mt-2 list-inside list-disc space-y-1 text-sm leading-relaxed text-ink-2">
          {[...new Set(bullets)].map((bullet) => (
            <li key={bullet} className="wrap-anywhere">
              {bullet}
            </li>
          ))}
        </ul>
      )}
      {detail(fact.data.category) && <p className="mt-2 text-xs text-ink-3">{String(fact.data.category)}</p>}
      {typeof fact.data.totalYears === "number" && (
        <p className="mt-2 text-sm text-ink-3">{t("profile.years", { count: fact.data.totalYears })}</p>
      )}
      {href && (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-3 inline-flex min-h-11 max-w-full items-center gap-2 text-sm font-medium text-lime-ink underline"
        >
          <Icon name="external" className="shrink-0" />
          <span className="min-w-0 wrap-anywhere">{visibleWebLink(href)}</span>
        </a>
      )}
    </>
  );
}
