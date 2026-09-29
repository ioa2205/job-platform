import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useId, useState, type FormEvent } from "react";
import { FieldError } from "@/features/auth/parts";
import { answersToCv } from "@/features/onboarding/cvFile";
import { StepFooter, StepHeading, StepPage } from "@/features/onboarding/OnboardingLayout";
import { BackStep, NextButton } from "@/features/onboarding/parts";
import { useSendCvText } from "@/features/onboarding/queries";
import { useI18n } from "@/i18n";
import { errorMessage } from "@/lib/errorMessage";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

export const Route = createFileRoute("/onboarding/questions")({
  staticData: { setupStep: 2 },
  component: QuestionsStep,
});

const FIELDS = [
  { key: "role", rows: 1, required: true },
  { key: "experience", rows: 4, required: true },
  { key: "education", rows: 2, required: false },
  { key: "skills", rows: 2, required: false },
  { key: "languages", rows: 1, required: false },
  { key: "city", rows: 1, required: false },
] as const;

type Key = (typeof FIELDS)[number]["key"];

const fieldBox =
  "w-full resize-none rounded-panel bg-surface px-5 py-3.5 text-base font-medium text-ink outline-none transition-shadow placeholder:font-normal placeholder:text-ink-4 focus-visible:shadow-[0_0_0_3px_var(--d09-lime)]";

/**
 * "No CV?" (step 2, no design): a few plain questions. The answers go to the same reader as a CV,
 * so the next step, "Is this right?", works the same way.
 */
function QuestionsStep() {
  const i18n = useI18n();
  const { t } = i18n;
  const navigate = useNavigate();
  const send = useSendCvText();
  const [values, setValues] = useState<Record<Key, string>>({
    role: "",
    experience: "",
    education: "",
    skills: "",
    languages: "",
    city: "",
  });
  const [problem, setProblem] = useState<string | null>(null);
  const baseId = useId();
  useDocumentTitle(t("onboarding.questions.title"));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const text = answersToCv(FIELDS.map(({ key }) => ({ question: t(`onboarding.questions.${key}`), answer: values[key] })));
    // The reader needs a little to work with (the API asks for at least 50 characters).
    if (!values.role.trim() || !values.experience.trim() || text.length < 50) return setProblem(t("onboarding.questions.tooShort"));
    setProblem(null);
    send.mutate(text, {
      onSuccess: () => void navigate({ to: "/onboarding/cv" }),
      onError: (error) => setProblem(errorMessage(i18n, error)),
    });
  };

  return (
    <StepPage>
      <StepHeading eyebrow={t("onboarding.cv.eyebrow")} title={t("onboarding.questions.title")} lead={t("onboarding.questions.lead")} />
      <form id="cv-questions" onSubmit={submit} noValidate className="mt-10 flex max-w-[44rem] flex-col gap-7">
        {FIELDS.map(({ key, rows, required }) => {
          const id = `${baseId}-${key}`;
          const Field = rows > 1 ? "textarea" : "input";
          return (
            <div key={key} className="flex flex-col gap-2.5">
              <label htmlFor={id} className="font-semibold text-ink">
                {t(`onboarding.questions.${key}`)}
                {!required && <span className="ml-2 font-normal text-ink-3">{t("onboarding.questions.optional")}</span>}
              </label>
              {key === "experience" && <p className="-mt-1 text-sm text-ink-3">{t("onboarding.questions.experienceHint")}</p>}
              <Field
                id={id}
                rows={rows > 1 ? rows : undefined}
                value={values[key]}
                maxLength={key === "experience" ? 4000 : 1000}
                placeholder={t(`onboarding.questions.${key}Placeholder`)}
                onChange={(event) => setValues((all) => ({ ...all, [key]: event.target.value }))}
                aria-invalid={!!problem && required && !values[key].trim()}
                className={rows > 1 ? fieldBox : `${fieldBox} h-[3.375rem] rounded-full py-0`}
              />
            </div>
          );
        })}
        {problem && <FieldError id={`${baseId}-problem`}>{problem}</FieldError>}
      </form>
      <StepFooter back={<BackStep to="/onboarding/cv" />}>
        <NextButton type="submit" form="cv-questions" busy={send.isPending}>
          {t("onboarding.questions.submit")}
        </NextButton>
      </StepFooter>
    </StepPage>
  );
}
