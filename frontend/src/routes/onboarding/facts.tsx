import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { ContactDetails } from "@/features/profile/ContactDetails";
import type { Profile } from "@/api/types";
import { buttonClass } from "@/components/buttonStyles";
import { EmptyState, Skeleton, QueryState } from "@/components/States";
import { FieldError } from "@/features/auth/parts";
import { documentName } from "@/features/onboarding/cvFile";
import { groupFacts, languageLabel, openQuestions } from "@/features/onboarding/facts";
import { ChipCard, ExperienceCard, MissingCard, OtherCard } from "@/features/onboarding/FactsParts";
import { StepFooter, StepHeading, StepPage } from "@/features/onboarding/OnboardingLayout";
import { BackStep, NextButton } from "@/features/onboarding/parts";
import { latestDocument, useAddFact, useConfirmFacts, useProfile } from "@/features/onboarding/queries";
import { useI18n } from "@/i18n";
import { errorMessage } from "@/lib/errorMessage";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

export const Route = createFileRoute("/onboarding/facts")({
  staticData: { setupStep: 3 },
  component: FactsStep,
});

/** Step 3 (D09 O03): what the CV reader found. Nothing is used until the candidate confirms it. */
function FactsStep() {
  const { t } = useI18n();
  const profile = useProfile();
  useDocumentTitle(t("onboarding.facts.eyebrow"));
  const doc = profile.data && latestDocument(profile.data);
  const source = doc ? documentName(doc, "") : "";

  return (
    <StepPage>
      <StepHeading
        eyebrow={t("onboarding.facts.eyebrow")}
        title={t("onboarding.facts.title")}
        lead={source ? t("onboarding.facts.lead", { file: source }) : t("onboarding.facts.leadAnswers")}
      />
      <QueryState query={profile} loading={<Skeleton className="mt-10 h-96 rounded-card" />}>
        {(data) => <Facts profile={data} />}
      </QueryState>
    </StepPage>
  );
}

function Facts({ profile }: { profile: Profile }) {
  const i18n = useI18n();
  const { t } = i18n;
  const navigate = useNavigate();
  const add = useAddFact();
  const confirm = useConfirmFacts();
  const [contactsDirty, setContactsDirty] = useState(false);
  const groups = groupFacts(profile.facts);
  const questions = openQuestions(latestDocument(profile)?.questions ?? [], profile.facts);
  const empty = !groups.experience.length && !groups.skills.length && !groups.languages.length && !groups.other.length;

  if (empty) {
    return (
      <>
        <div className="mt-10">
          <EmptyState
            title={t("onboarding.facts.nothing")}
            body={t("onboarding.facts.nothingBody")}
            action={
              <Link to="/onboarding/cv" className={buttonClass()}>
                {t("onboarding.facts.backToCv")}
              </Link>
            }
          />
        </div>
        <StepFooter back={<BackStep to="/onboarding/cv" />} />
      </>
    );
  }

  return (
    <>
      <div className="mt-10 flex flex-col gap-3 sm:gap-4">
        {groups.experience.length > 0 && <ExperienceCard facts={groups.experience} />}
        <div className="grid gap-3 sm:gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <ChipCard
            title={t("onboarding.facts.skills")}
            facts={groups.skills}
            label={(fact) => fact.text}
            addLabel={t("onboarding.facts.addSkill")}
            onAdd={(name) => add.mutate({ kind: "skill", text: name, data: { name } })}
          />
          <ChipCard
            title={t("onboarding.facts.languages")}
            facts={groups.languages}
            label={languageLabel}
            addLabel={t("onboarding.facts.addLanguage")}
            onAdd={(language) => add.mutate({ kind: "language", text: language, data: { language, level: null } })}
          />
        </div>
        {groups.other.some((fact) => fact.kind !== "contact") && (
          <OtherCard facts={groups.other.filter((fact) => fact.kind !== "contact")} />
        )}
        <ContactDetails facts={profile.facts} setup onDirtyChange={setContactsDirty} />
        {questions.length > 0 && <MissingCard questions={questions} />}
        {confirm.isError && <FieldError id="confirm-error">{errorMessage(i18n, confirm.error)}</FieldError>}
      </div>
      <StepFooter back={<BackStep to="/onboarding/cv" />}>
        <NextButton
          busy={confirm.isPending}
          disabled={contactsDirty}
          onClick={() => confirm.mutate(undefined, { onSuccess: () => void navigate({ to: "/onboarding/preferences" }) })}
        >
          {t("onboarding.facts.looksRight")}
        </NextButton>
      </StepFooter>
    </>
  );
}
