export { contactDisplay, visibleWebLink } from "@/lib/cv-links";
import { formatDate } from "@/lib/date-format";
import type { Locale } from "@/i18n/locales";

export function periodDisplay(period: string | null | undefined, locale: string): string {
  return (period ?? "").replace(/\b(\d{4})-(0[1-9]|1[0-2])\b/g, (_, year: string, month: string) =>
    formatDate(new Date(Date.UTC(Number(year), Number(month) - 1, 1)), locale as Locale, {
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    }),
  );
}
