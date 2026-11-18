import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useId, useState } from "react";
import { Button } from "@/components/Button";
import { fieldClass } from "@/features/employer/CompanyForm";
import { SetupSteps } from "@/features/employer/SetupSteps";
import { useCreatePosting, useParsePost, type PostingContent } from "@/features/employer/postings";
import { useWorkspace } from "@/features/employer/workspace";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/errorMessage";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

const MAX_TEXT = 20_000;

/**
 * Step 1: paste a post the employer already wrote (one AI call fills the form) or start blank. Either way a draft is
 * created at once and the editor opens on it, so nothing typed is lost.
 */
export const Route = createFileRoute("/employer/vacancies/new")({
  // `setup`: arrived from a new company's guided setup (step 3 of 3).
  validateSearch: (search: Record<string, unknown>): { setup?: true } =>
    search.setup === true || search.setup === "true" ? { setup: true } : {},
  component: NewPostingPage,
});

function NewPostingPage() {
  const i18n = useI18n();
  const { t } = i18n;
  const navigate = useNavigate();
  const { selected } = useWorkspace();
  const { setup } = Route.useSearch();
  useDocumentTitle(t("employer.vacancies.start.title"));
  const id = useId();
  const [text, setText] = useState("");
  const parse = useParsePost(selected?.id ?? "");
  const create = useCreatePosting(selected?.id ?? "");
  if (!selected) return null;

  const open = (content: PostingContent, sourceText: string | null) =>
    create.mutate(
      { content, sourceText },
      { onSuccess: (posting) => void navigate({ to: "/employer/vacancies/$postingId/edit", params: { postingId: posting.id } }) },
    );

  const fill = () => {
    const source = text.trim();
    if (!source) return;
    parse.mutate(source, {
      onSuccess: ({ content, more }) => {
        if (!content) announce(t("employer.vacancies.start.notFound"));
        else if (more > 0) announce(t("employer.vacancies.start.more", { count: more }));
        open(content ?? { description: source.slice(0, 8000) }, source);
      },
    });
  };

  const busy = parse.isPending || create.isPending;
  const error = parse.error ?? create.error;
  return (
    <div className="max-w-3xl pt-2 lg:pt-6">
      {setup && <SetupSteps step={3} className="mb-6" />}
      <p className="text-sm text-ink-3">{t("employer.vacancies.step", { step: 1 })}</p>
      <h1 className="mt-2 font-display text-display-md font-medium lg:text-display-lg">{t("employer.vacancies.start.title")}</h1>
      <p className="mt-4 text-lg leading-relaxed text-ink-2">{t("employer.vacancies.start.lead")}</p>
      {selected.suspended ? null : (
        <div className="mt-10 rounded-card bg-surface p-5 sm:p-7">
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
            className={cn(fieldClass, "mt-2 h-auto py-3 leading-relaxed")}
          />
          <p id={`${id}-help`} className="mt-2 text-[0.8125rem] text-ink-3">
            {t("employer.vacancies.start.pasteHelp")}
          </p>
          {parse.isPending && (
            <p aria-live="polite" className="mt-4 text-[0.9375rem] text-ink-2">
              {t("employer.vacancies.start.reading")}
            </p>
          )}
          {error && (
            <p role="alert" className="mt-4 text-[0.9375rem] text-danger">
              {errorMessage(i18n, error)}
            </p>
          )}
          <div className="mt-6 flex flex-wrap gap-3">
            <Button size="lg" busy={busy} disabled={!text.trim()} onClick={fill}>
              {t("employer.vacancies.start.fill")}
            </Button>
            <Button size="lg" variant="secondary" disabled={busy} onClick={() => open({}, null)}>
              {t("employer.vacancies.start.blank")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
