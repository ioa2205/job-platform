import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { ErrorState, Skeleton, QueryState } from "@/components/States";
import { CvOptions, DropZone, FailedCard, ReadCard, ReadingCard } from "@/features/onboarding/CvParts";
import { checkCvFile, documentName, MAX_CV_MB } from "@/features/onboarding/cvFile";
import { StepFooter, StepHeading, StepPage } from "@/features/onboarding/OnboardingLayout";
import { BackStep, NextButton, NextLink } from "@/features/onboarding/parts";
import { isReading, latestDocument, profileKeys, useDocument, useProfile, useUploadCv } from "@/features/onboarding/queries";
import { FieldError } from "@/features/auth/parts";
import { sessionKeys } from "@/features/session/queries";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { errorMessage } from "@/lib/errorMessage";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

export const Route = createFileRoute("/onboarding/cv")({
  staticData: { setupStep: 2 },
  component: CvStep,
});

/** Step 2 (D09 O02): a file, a photo, or answers. Coming back shows the CV already given and how reading it went. */
function CvStep() {
  const { t } = useI18n();
  const profile = useProfile();
  useDocumentTitle(t("onboarding.cv.eyebrow"));

  return (
    <StepPage>
      <StepHeading eyebrow={t("onboarding.cv.eyebrow")} title={t("onboarding.cv.title")} lead={t("onboarding.cv.lead")} />
      <QueryState query={profile} loading={<Skeleton className="mt-10 h-80 rounded-card" />}>
        {(data) => {
          // Keyed by the newest CV, so one sent from the questions page (or another device) takes over when the profile refreshes.
          const latest = latestDocument(data)?.id;
          return <CvBody key={latest ?? "none"} initialId={latest} />;
        }}
      </QueryState>
    </StepPage>
  );
}

function CvBody({ initialId }: { initialId: string | undefined }) {
  const i18n = useI18n();
  const { t } = i18n;
  const queryClient = useQueryClient();
  const [docId, setDocId] = useState(initialId);
  const [problem, setProblem] = useState<string | null>(null);
  const upload = useUploadCv();
  const doc = useDocument(docId);
  const settled = useRef<string | null>(null);
  const current = doc.data;

  // Once the CV is read, the account moves on to "facts" and the profile has new suggestions.
  useEffect(() => {
    if (!current || isReading(current) || settled.current === current.id) return;
    settled.current = current.id;
    if (current.status === "processed") {
      void queryClient.invalidateQueries({ queryKey: sessionKeys.me });
      void queryClient.invalidateQueries({ queryKey: profileKeys.profile });
      announce(t("onboarding.cv.read", { count: current.factCount ?? 0 }));
    }
  }, [current, queryClient, t]);

  const send = (file: File) => {
    const reason = checkCvFile(file);
    if (reason) return setProblem(t(`onboarding.cv.${reason}`, { mb: MAX_CV_MB }));
    setProblem(null);
    upload.mutate(file, {
      onSuccess: (created) => setDocId(created.id),
      onError: (error) => setProblem(errorMessage(i18n, error)),
    });
  };
  const replace = () => {
    setDocId(undefined);
    setProblem(null);
    upload.reset();
  };

  const answers = t("onboarding.cv.yourAnswers");
  let body;
  if (upload.isPending) {
    body = <ReadingCard phase="uploading" name={upload.variables?.name ?? ""} />;
  } else if (docId && !current) {
    body = doc.isError ? <ErrorState error={doc.error} onRetry={() => void doc.refetch()} /> : <Skeleton className="h-64 rounded-card" />;
  } else if (current && isReading(current)) {
    body = <ReadingCard phase="reading" name={documentName(current, answers)} />;
  } else if (current?.status === "processed") {
    body = <ReadCard name={documentName(current, answers)} count={current.factCount ?? 0} onReplace={replace} />;
  } else if (current?.status === "failed") {
    body = <FailedCard message={t("onboarding.cv.failed")} onRetry={replace} />;
  } else {
    body = (
      <>
        <DropZone onFile={send} />
        {problem && (
          <div className="mt-4">
            <FieldError id="cv-problem">{problem}</FieldError>
          </div>
        )}
        <CvOptions onFile={send} />
      </>
    );
  }

  return (
    <>
      <div className="mt-10">{body}</div>
      <StepFooter back={<BackStep to="/onboarding/language" />}>
        {current?.status === "processed" ? (
          <NextLink to="/onboarding/facts">{t("onboarding.continue")}</NextLink>
        ) : (
          <NextButton disabled>{t("onboarding.continue")}</NextButton>
        )}
      </StepFooter>
    </>
  );
}
