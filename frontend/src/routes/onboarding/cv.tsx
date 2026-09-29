import { createFileRoute } from "@tanstack/react-router";
import { StepHeading, StepPage } from "@/features/onboarding/OnboardingLayout";
import { CvUpload } from "@/features/onboarding/CvUpload";
import { useI18n } from "@/i18n";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

export const Route = createFileRoute("/onboarding/cv")({ staticData: { setupStep: 2 }, component: Page });
function Page() {
  const { t } = useI18n();
  useDocumentTitle(t("onboarding.cv.eyebrow"));
  return (
    <StepPage>
      <StepHeading eyebrow={t("onboarding.cv.eyebrow")} title={t("onboarding.cv.title")} lead={t("onboarding.cv.lead")} />
      <CvUpload allowQuestions />
    </StepPage>
  );
}
