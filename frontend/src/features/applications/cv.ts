import type { TailoredCv } from "@/api/types";
import { webLink } from "@/features/profile/contacts";

export function contactDisplay(contact: TailoredCv["contacts"][number]): { text: string; href: string | null } {
  const value = contact.value.trim();
  if (contact.type === "email" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return { text: value, href: `mailto:${value}` };
  if (contact.type === "phone") return { text: value, href: /^\+?[\d\s().-]+$/.test(value) ? `tel:${value.replace(/[^+\d]/g, "")}` : null };
  if (contact.type === "telegram" && /^@?[a-z\d_]{5,32}$/i.test(value))
    return { text: `@${value.replace(/^@/, "")}`, href: `https://t.me/${value.replace(/^@/, "")}` };
  const href = webLink(value);
  const host = href ? new URL(href).hostname.replace(/^www\./, "") : "";
  return {
    text:
      contact.label ||
      (host === "linkedin.com"
        ? "LinkedIn"
        : host === "github.com"
          ? "GitHub"
          : href
            ? value.replace(/^https?:\/\/(?:www\.)?/, "").replace(/\/$/, "")
            : value),
    href,
  };
}

export function periodDisplay(period: string | null | undefined, locale: string): string {
  return (period ?? "").replace(/\b(\d{4})-(0[1-9]|1[0-2])\b/g, (_, year: string, month: string) =>
    new Intl.DateTimeFormat(locale, { month: "short", year: "numeric", timeZone: "UTC" }).format(
      new Date(Date.UTC(Number(year), Number(month) - 1, 1)),
    ),
  );
}
