import { useState, type ComponentProps } from "react";
import { Button } from "@/components/Button";
import { useI18n } from "@/i18n";
import { openExternal } from "./links";
import { isMiniApp } from "./webApp";

/** Session-bound files cannot be handed to another browser with the webview's cookie. */
export function DownloadLink({ children, className, ...props }: ComponentProps<"a">) {
  const { t } = useI18n();
  const [showNote, setShowNote] = useState(false);
  if (!isMiniApp())
    return (
      <a {...props} className={className}>
        {children}
      </a>
    );
  return (
    <span className="inline-flex max-w-full flex-col items-start gap-2">
      <button type="button" className={className} onClick={() => setShowNote(true)} aria-expanded={showNote}>
        {children}
      </button>
      {showNote && (
        <span className="block rounded-panel bg-apricot-soft p-4 text-sm text-apricot-ink">
          <span role="status" className="block">
            {t("telegram.downloads")}
          </span>
          <Button
            variant="quiet"
            size="sm"
            onClick={() => {
              const url = `${location.origin}${location.pathname}${location.search}`;
              if (!openExternal(url, true)) window.open(url, "_blank", "noopener,noreferrer");
            }}
          >
            {t("telegram.openBrowser")}
          </Button>
        </span>
      )}
    </span>
  );
}
