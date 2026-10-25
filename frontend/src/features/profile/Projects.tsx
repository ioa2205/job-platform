import { useId, useState, type ReactNode } from "react";
import type { Fact } from "@/api/types";
import { Button } from "@/components/Button";
import { Icon } from "@/components/Icon";
import { periodDisplay } from "@/features/applications/cv";
import { useAddFact, useEditFact } from "@/features/onboarding/queries";
import { useI18n } from "@/i18n";
import { visibleWebLink, webLink } from "@/lib/cv-links";
import { errorMessage } from "@/lib/errorMessage";
import { projectOf, type profilePortfolio } from "./profile";

type Project = ReturnType<typeof profilePortfolio>["projects"][number];
export function Projects({
  projects,
  adding,
  onAdd,
  onClose,
  editId,
  source,
}: {
  projects: Project[];
  adding: boolean;
  onAdd: () => void;
  onClose: () => void;
  editId: string | null;
  source: (fact: Fact) => ReactNode;
}) {
  const { t } = useI18n();
  return (
    <section id="projects-section" className="mt-9 scroll-mt-8" aria-label={t("refinement.portfolio")}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id="projects-heading" className="text-2xl font-semibold tracking-tight">
            {t("refinement.portfolio")}
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-ink-3">{t("refinement.portfolioHelp")}</p>
        </div>
        <Button variant="secondary" onClick={onAdd}>
          <Icon name="plus" />
          {t("refinement.addProject")}
        </Button>
      </div>
      {adding && (
        <div className="mb-4 rounded-card bg-surface p-5 sm:p-7">
          <ProjectEditor onDone={onClose} />
        </div>
      )}
      {!projects.length && !adding && (
        <p className="rounded-card bg-surface p-6 text-sm leading-relaxed text-ink-3">{t("refinement.noProjects")}</p>
      )}
      <div className="space-y-4">
        {projects.map((project) => (
          <ProjectCard
            key={`${project.fact.id}-${editId === project.fact.id}`}
            project={project}
            startEditing={editId === project.fact.id}
            source={source(project.fact)}
          />
        ))}
      </div>
    </section>
  );
}

function ProjectCard({ project, source, startEditing }: { project: Project; source: ReactNode; startEditing: boolean }) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const [editing, setEditing] = useState(startEditing);
  const remove = useEditFact();
  return (
    <article id={`fact-${project.fact.id}`} className="min-w-0 rounded-card bg-surface p-5 sm:p-7">
      {editing ? (
        <ProjectEditor project={project} onDone={() => setEditing(false)} />
      ) : (
        <>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="mb-2 text-xs font-medium text-ink-3">{periodDisplay(project.period, locale)}</p>
              <h3 className="text-xl leading-snug font-semibold wrap-anywhere">{project.title}</h3>
            </div>
            <button
              type="button"
              onClick={() => setEditing(true)}
              aria-label={t("refinement.editProject", { name: project.title })}
              className="flex size-11 shrink-0 items-center justify-center rounded-full bg-canvas"
            >
              <Icon name="edit" size={18} />
            </button>
          </div>
          {project.description && (
            <p className="mt-3 text-[0.9375rem] leading-relaxed whitespace-pre-line text-ink-2">{project.description}</p>
          )}
          {project.url && (
            <a
              href={project.url}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-4 inline-flex min-h-11 max-w-full items-center gap-2 rounded-panel bg-lime-soft px-4 py-2 text-sm font-semibold text-lime-ink"
            >
              <Icon name="external" className="shrink-0" />
              <span className="min-w-0 wrap-anywhere">{visibleWebLink(project.url)}</span>
            </a>
          )}
          <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
            {source}
            <Button
              variant="quiet"
              size="sm"
              busy={remove.isPending}
              aria-label={t("onboarding.facts.removeLabel", { name: project.title })}
              onClick={() => remove.mutate({ id: project.fact.id, status: "rejected" })}
            >
              {t("onboarding.facts.remove")}
            </Button>
          </div>
          {remove.error && (
            <p role="alert" className="mt-3 text-sm text-danger">
              {errorMessage(i18n, remove.error)}
            </p>
          )}
        </>
      )}
    </article>
  );
}

function ProjectEditor({ project, onDone }: { project?: Project; onDone: () => void }) {
  const i18n = useI18n();
  const { t } = i18n;
  const id = useId();
  const original = project ? projectOf(project.fact) : null;
  const [title, setTitle] = useState(original?.title ?? "");
  const [description, setDescription] = useState(original?.description ?? "");
  const [url, setUrl] = useState(project?.url ?? "");
  const [attempted, setAttempted] = useState(false);
  const add = useAddFact();
  const edit = useEditFact();
  const invalid = !!url.trim() && !webLink(url);
  const field = "mt-2 w-full min-w-0 rounded-panel border-0 bg-canvas px-4 py-3 font-normal";
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        setAttempted(true);
        if (!title.trim() || invalid) return;
        const data = {
          ...project?.fact.data,
          title: title.trim(),
          description: description.trim() || null,
          url: url.trim() ? webLink(url) : null,
          textOnly: false,
          bullets: [],
        };
        const body = { text: [title.trim(), description.trim()].filter(Boolean).join("\n"), data };
        if (project) edit.mutate({ id: project.fact.id, ...body }, { onSuccess: onDone });
        else add.mutate({ kind: "project", ...body }, { onSuccess: onDone });
      }}
      className="space-y-4"
    >
      <label htmlFor={`${id}-title`} className="block text-sm font-semibold">
        {t("refinement.projectTitle")}
        <input
          id={`${id}-title`}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          maxLength={200}
          required
          className={field}
        />
      </label>
      <div>
        <label htmlFor={`${id}-description`} className="block text-sm font-semibold">
          {t("refinement.projectDescription")}
        </label>
        <textarea
          id={`${id}-description`}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          rows={4}
          maxLength={3000}
          className={field}
        />
      </div>
      <label htmlFor={`${id}-url`} className="block text-sm font-semibold">
        {t("refinement.projectLink")}
        <input
          id={`${id}-url`}
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          inputMode="url"
          maxLength={2000}
          placeholder="https://…"
          aria-invalid={attempted && invalid}
          aria-describedby={attempted && invalid ? `${id}-url-error` : undefined}
          className={field}
        />
      </label>
      {attempted && invalid && (
        <p id={`${id}-url-error`} role="alert" className="text-sm text-danger">
          {t("cv.invalidLink")}
        </p>
      )}
      <p className="text-sm leading-relaxed text-ink-3">{t("refinement.projectHint")}</p>
      {(edit.error || add.error) && (
        <p role="alert" className="text-sm text-danger">
          {errorMessage(i18n, edit.error ?? add.error)}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" busy={edit.isPending || add.isPending}>
          {t("onboarding.facts.save")}
        </Button>
        <Button variant="quiet" disabled={edit.isPending || add.isPending} onClick={onDone}>
          {t("onboarding.facts.cancel")}
        </Button>
      </div>
    </form>
  );
}
