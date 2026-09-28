import { EmptyState } from "@/components/States";
import { useI18n } from "@/i18n";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

/** Temporary content for places whose screens come in later build steps (see FRONTEND_PROMPT.md). */
export function PagePlaceholder({ title }: { title: string }) {
  const { t } = useI18n();
  useDocumentTitle(title);
  return (
    <div className="flex flex-col gap-8">
      <h1 className="font-display text-display-md font-medium lg:text-display-xl">{title}</h1>
      <EmptyState title={t("states.comingSoon")} />
    </div>
  );
}
