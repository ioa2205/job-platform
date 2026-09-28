import { useEffect, useRef } from "react";
import { Icon } from "@/components/Icon";
import { useI18n } from "@/i18n";
import { announce, useAnnouncement } from "@/lib/announce";
import { useOnline } from "@/lib/useOnline";

/** Shown under the top bar while there is no connection. Cached screens stay readable behind it. */
export function OfflineBanner() {
  const { t } = useI18n();
  const online = useOnline();
  const wasOffline = useRef(false);

  useEffect(() => {
    if (!online) wasOffline.current = true;
    else if (wasOffline.current) {
      wasOffline.current = false;
      announce(t("states.backOnline"));
    }
  }, [online, t]);

  if (online) return null;
  return (
    <div role="status" className="mx-auto w-full max-w-[90rem] px-4 sm:px-6 lg:px-10 xl:px-18">
      <p className="flex items-start gap-3 rounded-panel bg-apricot-soft px-5 py-3.5 text-[0.9375rem] leading-snug text-apricot-ink">
        <Icon name="offline" size={18} className="mt-0.5 shrink-0" />
        {t("states.offlineBanner")}
      </p>
    </div>
  );
}

/** One polite live region for the whole app; see lib/announce.ts. */
export function LiveRegion() {
  const { message, id } = useAnnouncement();
  return (
    <div aria-live="polite" aria-atomic="true" className="sr-only">
      <span key={id}>{message}</span>
    </div>
  );
}
