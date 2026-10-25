import { PersonalDetails } from "@/features/settings/account/PersonalDetails";
import { Languages } from "@/features/profile/Languages";
import { ContactDetails } from "@/features/profile/ContactDetails";
import { Projects } from "@/features/profile/Projects";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import type { CvReview, Fact, Profile } from "@/api/types";
import { Button } from "@/components/Button";
import { buttonClass } from "@/components/buttonStyles";
import { Icon } from "@/components/Icon";
import { QueryState, Skeleton } from "@/components/States";
import { applicationsListOptions } from "@/features/applications/queries";
import { JobRow, MissingCard, OtherRow } from "@/features/onboarding/FactsParts";
import { documentName } from "@/features/onboarding/cvFile";
import { groupFacts, openQuestions } from "@/features/onboarding/facts";
import { AddChip, Chip } from "@/features/onboarding/parts";
import { latestDocument, useAddFact, useConfirmFacts, useEditFact, useProfile } from "@/features/onboarding/queries";
import { useMe } from "@/features/session/queries";
import { answersOptions, profileCvOptions, profileReviewOptions, skillGapsOptions } from "@/features/profile/queries";
import { profilePortfolio, profileSummary, reviewAction, sourceLabel } from "@/features/profile/profile";
import { useI18n } from "@/i18n";
import { formatDay } from "@/lib/dates";
import { errorMessage } from "@/lib/errorMessage";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

export const Route = createFileRoute("/_app/profile")({ component: Page });
function Page() {
  const { t } = useI18n();
  const profile = useProfile();
  useDocumentTitle(t("nav.profile"));
  return (
    <QueryState
      query={profile}
      loading={
        <div className="grid gap-8 lg:grid-cols-[22rem_1fr]">
          <Skeleton className="h-96" />
          <Skeleton className="h-96" />
        </div>
      }
    >
      {(data) => <ProfileView data={data} />}
    </QueryState>
  );
}

function InlineProblem({ error, retry }: { error: unknown; retry: () => void }) {
  const i18n = useI18n();
  return (
    <p role="alert" className="mt-3 text-sm text-danger">
      {errorMessage(i18n, error)}{" "}
      <button type="button" className="min-h-11 font-semibold underline" onClick={retry}>
        {i18n.t("states.retry")}
      </button>
    </p>
  );
}

function ProfileView({ data }: { data: Profile }) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const me = useMe().data;
  const groups = groupFacts(data.facts.filter((fact) => fact.status === "confirmed"));
  const localPortfolio = profilePortfolio(data.facts);
  const recoveredCv = useQuery({
    ...profileCvOptions,
    enabled:
      localPortfolio.projects.some((project) => !project.url) &&
      data.facts.some((fact) => fact.kind === "contact" && fact.status === "confirmed"),
  });
  const portfolio = profilePortfolio(data.facts, recoveredCv.data?.cv.projects);
  const about = groups.other.filter((fact) => ["headline", "summary", "location"].includes(fact.kind));
  const suggested = data.facts.filter((fact) => fact.status === "suggested");
  const latestDoc = latestDocument(data);
  const questions = latestDoc ? openQuestions(latestDoc.questions, data.facts) : [];
  const answers = useQuery(answersOptions);
  const applications = useQuery(applicationsListOptions);
  const review = useQuery(profileReviewOptions);
  const gaps = useQuery(skillGapsOptions);
  const confirm = useConfirmFacts();
  const add = useAddFact();
  const edit = useEditFact();
  const [addExperience, setAddExperience] = useState(false);
  const [addKind, setAddKind] = useState<Fact["kind"] | null>(null);
  const [addText, setAddText] = useState("");
  const [editId, setEditId] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const source = (fact: Fact) => {
    const label = sourceLabel(fact);
    return (
      <span className="flex items-center gap-1.5 text-xs text-ink-3">
        <span aria-hidden="true" className="flex size-5 items-center justify-center rounded-full bg-lime text-ink">
          ✓
        </span>
        {label.source === "cv"
          ? t("profile.source.cv")
          : label.source === "answer"
            ? t("profile.source.answer", { day: formatDay(label.at!, locale) })
            : t("profile.source.candidate", { day: formatDay(label.at!, locale) })}
      </span>
    );
  };
  const handleReview = (item: CvReview["items"][number]) => {
    const action = reviewAction(item);
    if (action === "edit" && item.factId) {
      setEditId(item.factId);
      document.getElementById(`fact-${item.factId}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    if (action === "add") {
      const raw = item.code.replace(/^add_/, "");
      const kind: Fact["kind"] = raw === "skills" ? "skill" : raw === "languages" ? "language" : (raw as Fact["kind"]);
      if (kind === "experience") {
        setAddExperience(true);
        document.getElementById("experience-section")?.scrollIntoView({ behavior: "smooth" });
      } else if (kind === "skill") {
        document.getElementById("profile-add-skill")?.click();
        document.getElementById("skills-section")?.scrollIntoView({ behavior: "smooth" });
      } else if (kind === "contact") {
        document.getElementById("contacts-section")?.scrollIntoView({ behavior: "smooth", block: "center" });
        document.querySelector<HTMLButtonElement>("#contacts-section button")?.click();
      } else {
        setAddKind(kind);
        requestAnimationFrame(() =>
          document
            .getElementById(kind === "language" ? "languages-section" : kind === "project" ? "projects-section" : "education-section")
            ?.scrollIntoView({ behavior: "smooth" }),
        );
      }
    }
    if (action === "confirm") document.getElementById("suggested-facts")?.scrollIntoView({ behavior: "smooth" });
  };
  return (
    <div className="min-w-0 pt-4">
      <header className="mb-7 flex flex-wrap items-start justify-between gap-5">
        <div className="min-w-0 flex-1 basis-80">
          <h1 className="font-display text-display-md font-medium lg:text-display-lg">{t("profile.title")}</h1>
          <p className="mt-3 max-w-3xl text-lg leading-relaxed text-ink-2">{t("refinement.aboutHelp")}</p>
        </div>
        <Link to="/profile/update-cv" className={buttonClass()}>
          <Icon name="upload" />
          {t("cvUpdate.action")}
        </Link>
      </header>
      {me && (
        <div className="mb-8 rounded-card bg-surface p-6 sm:p-8">
          <PersonalDetails user={me} profile summary={profileSummary(data.facts, (years) => t("profile.years", { count: years }))} />
        </div>
      )}
      <div className="grid min-w-0 gap-8 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-10 xl:gap-14">
        <aside className="order-2 min-w-0 lg:col-start-2 lg:row-start-1">
          <ContactDetails facts={data.facts} displayFacts={portfolio.contactFacts} compact />
          <Languages
            facts={groups.languages}
            adding={addKind === "language"}
            onAdd={() => setAddKind("language")}
            onClose={() => setAddKind(null)}
          />
          <nav aria-label={t("nav.profile")} className="mt-8 space-y-2 rounded-card bg-surface p-4">
            <h2 className="px-3 pt-2 pb-3 text-sm font-semibold text-ink-3">{t("refinement.profileTools")}</h2>
            {[
              {
                to: "/profile/update-cv" as const,
                title: t("cvUpdate.action"),
                detail: t("cvUpdate.lead"),
              },
              {
                to: "/profile/cv" as const,
                title: t("profile.links.cv"),
                detail: latestDoc
                  ? `${documentName(latestDoc, t("onboarding.cv.yourAnswers"))} · ${t("profile.updated", { day: formatDay(latestDoc.createdAt, locale) })}`
                  : data.facts.some((fact) => fact.status === "confirmed")
                    ? t("cv.fromProfile")
                    : t("profile.links.noCv"),
              },
              {
                to: "/applications" as const,
                title: t("profile.links.tailored"),
                detail: applications.data
                  ? t("profile.versions", { count: applications.data.items.filter((item) => item.status !== "preparing").length })
                  : "",
              },
              {
                to: "/profile/answers" as const,
                title: t("profile.links.answers"),
                detail: answers.data ? t("profile.answerCount", { count: answers.data.answers.length }) : "",
              },
              {
                to: "/profile/preferences" as const,
                title: t("profile.links.preferences"),
                detail: [data.preferences.targetRoles[0], data.preferences.locations[0]].filter(Boolean).join(" · "),
              },
              { to: "/settings/account" as const, title: t("settings.account.title"), detail: t("personal.accountHelp") },
            ].map((link) => (
              <Link
                key={link.to}
                to={link.to}
                className="flex min-h-16 items-center justify-between gap-3 rounded-panel px-3 hover:bg-canvas"
              >
                <span>
                  <strong className="block font-semibold">{link.title}</strong>
                  <span className="mt-0.5 block text-sm text-ink-3">{link.detail}</span>
                </span>
                <span aria-hidden="true" className="text-ink-3">
                  ›
                </span>
              </Link>
            ))}
          </nav>
          {applications.error && <InlineProblem error={applications.error} retry={() => void applications.refetch()} />}
          {answers.error && <InlineProblem error={answers.error} retry={() => void answers.refetch()} />}
        </aside>
        <div id="profile-facts" className="order-1 min-w-0 lg:col-start-1 lg:row-start-1">
          {about.length > 0 && (
            <section aria-labelledby="profile-about-heading" className="rounded-card bg-surface p-6 sm:p-8">
              <h2 id="profile-about-heading" className="mb-2 text-xl font-semibold">
                {t("refinement.about")}
              </h2>
              {about.map((fact) => (
                <div id={`fact-${fact.id}`} key={fact.id}>
                  <OtherRow key={`${fact.id}-${editId === fact.id}`} fact={fact} startEditing={editId === fact.id} />
                </div>
              ))}
            </section>
          )}
          <Projects
            projects={portfolio.projects}
            adding={addKind === "project"}
            onAdd={() => setAddKind("project")}
            onClose={() => setAddKind(null)}
            editId={editId}
            source={source}
          />
          {recoveredCv.error && <InlineProblem error={recoveredCv.error} retry={() => void recoveredCv.refetch()} />}
          {suggested.length > 0 && (
            <section id="suggested-facts" className="mt-8 rounded-card bg-apricot-soft p-6 sm:p-8">
              <h2 className="font-semibold text-apricot-ink">{t("profile.suggested", { count: suggested.length })}</h2>
              {latestDoc && suggested.some((fact) => fact.source === "cv") ? (
                <>
                  <p className="mt-2 text-sm leading-relaxed text-ink-2">{t("cvUpdate.pendingHelp")}</p>
                  <Link to="/profile/update-cv" search={{ document: latestDoc.id }} className={`${buttonClass()} mt-4`}>
                    {t("cvUpdate.resume")}
                  </Link>
                </>
              ) : (
                <>
                  <div className="mt-4 flex flex-wrap gap-2">
                    {suggested.map((fact) => (
                      <Chip
                        key={fact.id}
                        tone="apricot"
                        removeLabel={t("onboarding.facts.removeLabel", { name: fact.text })}
                        onRemove={() => edit.mutate({ id: fact.id, status: "rejected" })}
                      >
                        {fact.text}
                      </Chip>
                    ))}
                  </div>
                  <Button className="mt-5" busy={confirm.isPending} onClick={() => confirm.mutate(suggested.map((fact) => fact.id))}>
                    {t("onboarding.facts.looksRight")}
                  </Button>
                  {confirm.error && (
                    <p role="alert" className="mt-2 text-sm text-danger">
                      {errorMessage(i18n, confirm.error)}
                    </p>
                  )}
                </>
              )}
            </section>
          )}
          {questions.length > 0 && (
            <div className="mt-8">
              <MissingCard questions={questions} />
            </div>
          )}
          <section className="mt-8">
            {review.data ? (
              review.data.items.length > 0 ? (
                <div className="rounded-card bg-surface p-6 sm:p-8">
                  <div className="flex justify-between gap-4">
                    <h2 className="text-xl font-semibold">{t("profile.reviewTitle")}</h2>
                    <span className="shrink-0 font-display text-xl whitespace-nowrap">
                      {t("profile.reviewScore", { score: review.data.score })}
                    </span>
                  </div>
                  <div className="mt-4 h-2 rounded-full bg-canvas">
                    <div className="h-2 rounded-full bg-lime" style={{ width: `${review.data.score}%` }} />
                  </div>
                  <ul className="mt-5 space-y-3">
                    {[...review.data.items]
                      .sort((a, b) => (a.severity === b.severity ? 0 : a.severity === "important" ? -1 : 1))
                      .slice(0, showAll ? undefined : 3)
                      .map((item, n) => (
                        <li key={n} className="flex items-start justify-between gap-4">
                          <span>{i18n.tCode("profile.review", item.code, item.params) ?? t("profile.reviewFallback")}</span>
                          {reviewAction(item) && (
                            <button type="button" className="min-h-11 shrink-0 font-semibold text-ink-2" onClick={() => handleReview(item)}>
                              {t(`profile.reviewAction.${reviewAction(item)!}`)}
                            </button>
                          )}
                        </li>
                      ))}
                  </ul>
                  {review.data.items.length > 3 && (
                    <Button variant="quiet" onClick={() => setShowAll(!showAll)} className="mt-3">
                      {showAll ? t("profile.showLess") : t("profile.showAll", { count: review.data.items.length })}
                    </Button>
                  )}
                </div>
              ) : (
                <p className="text-ink-3">{t("profile.reviewClear")}</p>
              )
            ) : review.error ? (
              <InlineProblem error={review.error} retry={() => void review.refetch()} />
            ) : (
              <Skeleton className="h-36" />
            )}
          </section>
          <section id="experience-section" className="mt-10">
            <div className="mb-3 flex justify-between">
              <h2 className="text-sm font-semibold text-ink-3">{t("onboarding.facts.experience")}</h2>
              <button type="button" className="min-h-11 font-semibold" onClick={() => setAddExperience(true)}>
                {t("profile.add")}
              </button>
            </div>
            <div className="rounded-card bg-surface p-6 sm:p-8">
              {!groups.experience.length && !addExperience && <p className="text-ink-3">{t("personal.experienceEmpty")}</p>}
              {addExperience && <JobRow startEditing onAdded={() => setAddExperience(false)} />}
              {groups.experience.map((fact) => (
                <div id={`fact-${fact.id}`} key={fact.id}>
                  <JobRow key={`${fact.id}-${editId === fact.id}`} fact={fact} source={source(fact)} startEditing={editId === fact.id} />
                </div>
              ))}
            </div>
          </section>
          <section id="skills-section" className="mt-10">
            <h2 className="mb-3 text-sm font-semibold text-ink-3">{t("onboarding.facts.skills")}</h2>
            <div className="flex flex-wrap gap-2 rounded-card bg-surface p-6 sm:p-8">
              {!groups.skills.length && <p className="w-full pb-2 text-sm text-ink-3">{t("personal.skillsEmpty")}</p>}
              {groups.skills.map((fact) => (
                <Chip
                  key={fact.id}
                  tone="plain"
                  removeLabel={t("onboarding.facts.removeLabel", { name: fact.text })}
                  onRemove={() => edit.mutate({ id: fact.id, status: "rejected" })}
                >
                  {fact.text}
                </Chip>
              ))}
              <AddChip
                buttonId="profile-add-skill"
                label={t("profile.addSkill")}
                placeholder={t("profile.addSkill")}
                onAdd={(skill) => add.mutate({ kind: "skill", text: skill })}
              />
              {suggested
                .filter((fact) => fact.kind === "skill")
                .map((fact) => (
                  <button
                    key={fact.id}
                    type="button"
                    disabled={edit.isPending}
                    className="min-h-11 rounded-full bg-apricot-soft px-4 text-sm font-semibold text-apricot-ink"
                    onClick={() => edit.mutate({ id: fact.id, status: "confirmed" })}
                  >
                    {t("profile.unconfirmedSkill", { skill: fact.text })}
                  </button>
                ))}
            </div>
          </section>
          {gaps.data?.items.length ? (
            <section className="mt-10 rounded-card bg-surface p-6 sm:p-8">
              <h2 className="text-xl font-semibold">{t("profile.gapsTitle")}</h2>
              <p className="mt-2 text-ink-2">{t("profile.gapsLead", { count: gaps.data.jobsConsidered })}</p>
              <div className="mt-5 space-y-4">
                {gaps.data.items.slice(0, 5).map((item) => (
                  <div key={item.skill} className="flex items-center gap-3">
                    <span className="w-28 truncate text-sm font-semibold">{item.skill}</span>
                    <div className="h-1.5 min-w-0 flex-1 rounded-full bg-canvas">
                      <div className="h-1.5 rounded-full bg-lime-deep" style={{ width: `${Math.round(item.share * 100)}%` }} />
                    </div>
                    <span className="text-sm text-ink-3 tabular-nums">{Math.round(item.share * 100)}%</span>
                    <button
                      type="button"
                      disabled={add.isPending}
                      className="min-h-11 text-sm font-semibold"
                      onClick={() => add.mutate({ kind: "skill", text: item.skill })}
                    >
                      {t("profile.haveIt")}
                    </button>
                  </div>
                ))}
              </div>
            </section>
          ) : gaps.error ? (
            <InlineProblem error={gaps.error} retry={() => void gaps.refetch()} />
          ) : null}
          <section id="education-section" className="mt-10">
            <div className="mb-3 flex justify-between">
              <h2 className="text-xl font-semibold">{t("refinement.moreDetails")}</h2>
              <button type="button" className="min-h-11 font-semibold" onClick={() => setAddKind("education")}>
                {t("profile.add")}
              </button>
            </div>
            <div className="rounded-card bg-surface p-6 sm:p-8">
              <p className="mb-4 text-sm leading-relaxed text-ink-3">{t("personal.detailsHelp")}</p>
              {addKind && addKind !== "language" && addKind !== "project" && (
                <form
                  className="mb-4"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (addText.trim())
                      add.mutate(
                        { kind: addKind, text: addText.trim(), ...(addKind === "location" ? { data: { city: addText.trim() } } : {}) },
                        {
                          onSuccess: () => {
                            setAddKind(null);
                            setAddText("");
                          },
                        },
                      );
                  }}
                >
                  <label className="mb-3 block text-sm font-semibold">
                    {t("personal.kind")}
                    <select
                      className="mt-2 h-12 w-full rounded-panel bg-canvas px-4"
                      value={addKind}
                      onChange={(event) => setAddKind(event.target.value as Fact["kind"])}
                    >
                      {(
                        ["headline", "summary", "location", "education", "volunteering", "certificate", "achievement", "other"] as const
                      ).map((kind) => (
                        <option key={kind} value={kind}>
                          {t(`onboarding.facts.kinds.${kind === "other" ? "misc" : kind}`)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block text-sm font-semibold" htmlFor="new-fact">
                    {t("profile.addFact")}
                  </label>
                  {addKind === "volunteering" && <p className="mt-2 text-sm text-ink-3">{t("cv.entryHint")}</p>}
                  <textarea
                    id="new-fact"
                    maxLength={4000}
                    rows={3}
                    required
                    value={addText}
                    onChange={(e) => setAddText(e.target.value)}
                    className="mt-2 w-full rounded-panel bg-canvas p-4"
                  />
                  <div className="mt-2 flex gap-2">
                    <Button type="submit" busy={add.isPending}>
                      {t("onboarding.facts.save")}
                    </Button>
                    <Button variant="quiet" onClick={() => setAddKind(null)}>
                      {t("onboarding.facts.cancel")}
                    </Button>
                  </div>
                </form>
              )}
              {groups.other
                .filter((fact) => !["contact", "project", "headline", "summary", "location"].includes(fact.kind))
                .map((fact) => (
                  <div id={`fact-${fact.id}`} key={fact.id}>
                    <OtherRow
                      key={`${fact.id}-${editId === fact.id}`}
                      fact={fact}
                      source={source(fact)}
                      startEditing={editId === fact.id}
                    />
                  </div>
                ))}
            </div>
          </section>
          {(add.error || edit.error) && (
            <p role="alert" className="mt-3 text-sm text-danger">
              {errorMessage(i18n, add.error ?? edit.error)}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
