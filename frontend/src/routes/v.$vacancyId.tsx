import { createFileRoute } from "@tanstack/react-router";
import { PublicVacancyPage } from "@/features/public-vacancy/PublicVacancyPage";

/** A shared link to an employer's vacancy, readable signed out (EMPLOYER_ADMIN_PLAN.md M7). */
export const Route = createFileRoute("/v/$vacancyId")({ component: Page });

function Page() {
  const { vacancyId } = Route.useParams();
  return <PublicVacancyPage vacancyId={vacancyId} />;
}
