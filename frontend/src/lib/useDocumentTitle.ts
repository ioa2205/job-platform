import { useEffect } from "react";
import { useI18n } from "@/i18n";
import { config } from "./config";

/** Sets the tab title to "<page> · <app>", or just the app name. */
export function useDocumentTitle(page?: string): void {
  const { t } = useI18n();
  useEffect(() => {
    document.title = page ? t("app.pageTitle", { page, app: config.appName }) : config.appName;
  }, [page, t]);
}
