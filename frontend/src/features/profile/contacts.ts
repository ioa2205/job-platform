import type { Fact } from "@/api/types";

export type ContactType = "email" | "phone" | "linkedin" | "github" | "website" | "telegram" | "other";
export type ContactDraft = { id?: string; type: ContactType; value: string; label?: string };
export const CONTACT_FIELDS = ["email", "phone", "linkedin", "github", "website"] as const;

export function webLink(value: string): string | null {
  const text = value.trim();
  if (!text || /\s/.test(text)) return null;
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(text) ? text : `https://${text}`);
    return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password && url.hostname.includes(".") ? url.href : null;
  } catch {
    return null;
  }
}

export function contactDrafts(facts: Fact[]): ContactDraft[] {
  const contacts = facts
    .filter((fact) => fact.kind === "contact" && fact.status !== "rejected")
    .map((fact): ContactDraft => {
      const value = String(fact.data.value ?? fact.text);
      const url = webLink(value);
      const host = url ? new URL(url).hostname.replace(/^www\./, "") : "";
      const raw = String(fact.data.type ?? "other");
      const type: ContactType =
        raw === "email" || raw === "phone" || raw === "telegram"
          ? raw
          : host === "linkedin.com"
            ? "linkedin"
            : host === "github.com"
              ? "github"
              : url
                ? "website"
                : "other";
      return { id: fact.id, type, value, ...(typeof fact.data.label === "string" ? { label: fact.data.label } : {}) };
    });
  const primary = CONTACT_FIELDS.map((type) => {
    const index = contacts.findIndex((contact) => contact.type === type);
    return index < 0 ? { type, value: "" } : contacts.splice(index, 1)[0]!;
  });
  return [...primary, ...contacts];
}

export function contactProblem(contact: ContactDraft): "invalidEmail" | "invalidPhone" | "invalidLink" | null {
  const value = contact.value.trim();
  if (!value) return null;
  if (contact.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return "invalidEmail";
  if (contact.type === "phone" && !/^\+?[\d\s().-]{6,40}$/.test(value)) return "invalidPhone";
  if (["linkedin", "github", "website"].includes(contact.type)) {
    const url = webLink(value);
    if (!url) return "invalidLink";
    const host = new URL(url).hostname.replace(/^www\./, "");
    if (contact.type !== "website" && host !== `${contact.type}.com`) return "invalidLink";
  }
  return null;
}
