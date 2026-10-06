import { webLink } from "./cv-links.js";

type Contact = { type: string; value: string; label?: string };
type Entry = { title: string; url?: string | null };
type Cv = { contacts: Contact[]; experience: Entry[]; projects?: Entry[]; volunteering?: Entry[] };
export type SourceLink = { label: string; url: string };
const key = (text: string) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
const destination = (value: string) => webLink(value)?.replace(/\/$/, "") ?? null;

/** Recover hidden title hyperlinks only from exact labels and already-confirmed destinations. */
export function attachProjectLinks<T extends Cv>(cv: T, sourceLinks: SourceLink[] = []): T {
  const allowed = new Set(cv.contacts.map((c) => destination(c.value)).filter(Boolean));
  const candidates = [...sourceLinks, ...cv.contacts.map((c) => ({ label: c.label ?? "", url: c.value }))].filter(
    (link) => key(link.label) && allowed.has(destination(link.url)),
  );
  const projects = cv.projects?.map((entry) => {
    const exact = [...new Set(candidates.filter((link) => key(link.label) === key(entry.title)).map((link) => webLink(link.url)!))];
    if (exact.length === 1) return { ...entry, url: exact[0] };
    if (entry.url && webLink(entry.url)) return entry;
    // Slugs may be matched exactly; never infer an account or a semantic project-to-URL association.
    const slugs = cv.contacts.flatMap((contact) => {
      const href = webLink(contact.value);
      if (!href) return [];
      const url = new URL(href);
      const parts = url.pathname.split("/").filter(Boolean);
      return url.hostname.replace(/^www\./, "") === "github.com" && parts.length === 2 && key(parts[1]!) === key(entry.title) ? [href] : [];
    });
    return new Set(slugs).size === 1 ? { ...entry, url: slugs[0] } : entry;
  });
  const contacts = cv.contacts.map((contact) => {
    if (contact.label?.trim()) return contact;
    const original = sourceLinks.find((link) => destination(link.url) === destination(contact.value) && destination(link.url));
    return original?.label.trim() ? { ...contact, label: original.label.trim() } : contact;
  });
  return { ...cv, contacts, projects };
}

/** Keep personal contacts compact; repositories belong with projects, never in the identity block. */
export function cvLayout<T extends Cv>(input: T) {
  const cv = attachProjectLinks(input);
  const used = new Set(
    [...cv.experience, ...(cv.projects ?? []), ...(cv.volunteering ?? [])].map((e) => destination(e.url ?? "")).filter(Boolean),
  );
  const headerContacts: Contact[] = [];
  const additionalContacts: Contact[] = [];
  const seen = new Set<string>();
  for (const contact of cv.contacts) {
    const href = destination(contact.value);
    const identity = href ?? `${contact.type}:${contact.value}`;
    if (seen.has(identity)) continue;
    seen.add(identity);
    if (href && used.has(href)) continue;
    const url = href ? new URL(href) : null;
    const repository = url?.hostname.replace(/^www\./, "") === "github.com" && url.pathname.split("/").filter(Boolean).length > 1;
    if (repository) additionalContacts.push(contact);
    else headerContacts.push(contact);
  }
  return { cv, headerContacts, additionalContacts };
}
