import { useI18n } from "@/i18n";
import { isMiniApp } from "./webApp";

export function GmailNote() {
  const { t } = useI18n();
  return isMiniApp() ? (
    <p className="mb-3 rounded-panel bg-apricot-soft p-3 text-sm text-apricot-ink">{t("telegram.googleBrowser")}</p>
  ) : null;
}
