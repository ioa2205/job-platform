export { contactDisplay, visibleWebLink } from "@/lib/cv-links";

export function periodDisplay(period: string | null | undefined, locale: string): string {
  return (period ?? "").replace(/\b(\d{4})-(0[1-9]|1[0-2])\b/g, (_, year: string, month: string) =>
    new Intl.DateTimeFormat(locale, { month: "short", year: "numeric", timeZone: "UTC" }).format(
      new Date(Date.UTC(Number(year), Number(month) - 1, 1)),
    ),
  );
}
