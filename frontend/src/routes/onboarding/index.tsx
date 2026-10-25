import { createFileRoute, redirect } from "@tanstack/react-router";
import { meQueryOptions } from "@/features/session/queries";
import { MinimalSetup } from "@/features/onboarding/MinimalSetup";

/** "/onboarding" resumes where the account is: the server moves the step on as the CV is read and preferences are saved. */
export const Route = createFileRoute("/onboarding/")({
  beforeLoad: async ({ context }) => {
    const me = await context.queryClient.ensureQueryData(meQueryOptions);
    if (me?.discoveryReady) throw redirect({ to: "/jobs", search: { tab: "new" }, replace: true });
    if (me?.onboardingStep === "cv") return;
    const to = {
      cv: "/onboarding/language",
      facts: "/onboarding/facts",
      preferences: "/onboarding/preferences",
      done: "/today",
    } as const;
    throw redirect({ to: to[me?.onboardingStep ?? "cv"], replace: true });
  },
  component: MinimalSetup,
});
