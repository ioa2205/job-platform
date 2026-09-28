import { createFileRoute } from "@tanstack/react-router";
import { PagePlaceholder } from "@/features/layout/PagePlaceholder";
import { useI18n } from "@/i18n";

export const Route = createFileRoute("/_app/applications")({
  component: Page,
});

function Page() {
  const { t } = useI18n();
  return <PagePlaceholder title={t("nav.applications")} />;
}
