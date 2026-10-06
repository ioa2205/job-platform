/** Keep CV destinations explicit. Never guess accounts from a name or a label. */
export function webLink(value: string): string | null {
  const text = value.trim();
  if (!text || /[\s\\]/.test(text) || [...text].some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127))
    return null;
  try {
    const url = new URL(text.startsWith("//") ? `https:${text}` : /^[a-z][a-z\d+.-]*:/i.test(text) ? text : `https://${text}`);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || !url.hostname.includes(".")) return null;
    return url.href;
  } catch {
    return null;
  }
}

/** Retain the account, repository, query and fragment in text as well as the clickable target. */
export function visibleWebLink(href: string): string {
  return href.replace(/^https?:\/\/(?:www\.)?/i, "").replace(/\/$/, "");
}

type Contact = { type: string; value: string; label?: string };
export function contactDisplay(contact: Contact): { text: string; href: string | null } {
  const value = contact.value.trim();
  if (contact.type === "email") {
    const email = value.replace(/^mailto:/i, "");
    return {
      text: email,
      href: /^[^\s@<>"?#]+@[^\s@<>"?#]+\.[^\s@<>"?#]+$/.test(email) ? `mailto:${encodeURIComponent(email).replace(/%40/g, "@")}` : null,
    };
  }
  if (contact.type === "phone") {
    const phone = value.replace(/^tel:/i, "");
    const digits = phone.replace(/[^+\d]/g, "");
    return { text: phone, href: /^\+?[\d\s().-]+$/.test(phone) && /^\+?\d{6,15}$/.test(digits) ? `tel:${digits}` : null };
  }
  if (contact.type === "telegram" && /^@?[a-z\d_]{5,32}$/i.test(value))
    return { text: `@${value.replace(/^@/, "")}`, href: `https://t.me/${value.replace(/^@/, "")}` };
  const href = webLink(value);
  const host = href ? new URL(href).hostname.replace(/^www\./, "") : "";
  if ((["linkedin", "github"].includes(contact.type) && host !== `${contact.type}.com`) || (contact.type === "telegram" && host !== "t.me"))
    return { text: value, href: null };
  const address = href ? visibleWebLink(href) : value;
  const label = contact.label?.trim();
  if (!href) return { text: value, href: null };
  if (label) return { text: label, href };
  if (host === "linkedin.com") return { text: "LinkedIn", href };
  if (host === "github.com" && new URL(href).pathname.split("/").filter(Boolean).length === 1) return { text: "GitHub", href };
  return { text: address, href };
}
