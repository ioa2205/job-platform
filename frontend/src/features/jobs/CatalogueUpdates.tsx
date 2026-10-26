import type { CatalogueRefresh } from "@/api/types";
import { Button } from "@/components/Button";
import { useI18n } from "@/i18n";
import { useCatalogueRefresh } from "./catalogue-refresh";

export function CatalogueUpdates({ initial }: { initial: CatalogueRefresh | undefined }) {
  const { t } = useI18n();
  const { pending, failed, retry } = useCatalogueRefresh(initial);
  if (!initial || (!pending && !failed)) return null;
  return (
    <div
      role="status"
      className={`mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3 text-sm leading-relaxed ${failed ? "bg-apricot-soft text-apricot-ink" : "bg-lime-soft text-lime-ink"}`}
    >
      <p>{t(failed ? "feedRefresh.failed" : "feedRefresh.updating")}</p>
      {failed && (
        <Button size="sm" variant="secondary" busy={retry.isPending} onClick={() => retry.mutate()}>
          {t("feedRefresh.retry")}
        </Button>
      )}
    </div>
  );
}
