import { createFileRoute } from "@tanstack/react-router";
import { PublicCompanyPage } from "@/features/public-company/PublicCompanyPage";

/** A verified company's public page, readable signed out (HIRING_PLAN.md H11). */
export const Route = createFileRoute("/c/$slug")({ component: Page });

function Page() {
  const { slug } = Route.useParams();
  return <PublicCompanyPage slug={slug} />;
}
