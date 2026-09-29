import { and, eq, ne } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db/client.js";
import { facts, users } from "../../db/schema.js";
import { badRequest } from "../../http/errors.js";

/** Only web links can become clickable CV links. Never follow a candidate's URL on the server. */
export function webLink(value: string): string | null {
  const text = value.trim();
  if (!text || /\s/.test(text)) return null;
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(text) ? text : `https://${text}`);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || !url.hostname.includes(".")) return null;
    return url.href;
  } catch {
    return null;
  }
}

export function linkType(value: string): "linkedin" | "github" | "website" {
  const url = webLink(value);
  const host = url ? new URL(url).hostname.replace(/^www\./, "") : "";
  return host === "linkedin.com" ? "linkedin" : host === "github.com" ? "github" : "website";
}

export const Contact = z
  .object({
    id: z.uuid().optional(),
    type: z.enum(["email", "phone", "linkedin", "github", "website", "telegram", "other"]),
    value: z.string().trim().min(1).max(300),
    label: z.string().trim().max(60).optional(),
  })
  .superRefine((contact, ctx) => {
    const issue = () => ctx.addIssue({ code: "custom", path: ["value"], message: "Enter a valid contact value" });
    if (contact.type === "email" && !z.email().safeParse(contact.value).success) issue();
    if (contact.type === "phone" && !/^\+?[\d\s().-]{6,40}$/.test(contact.value)) issue();
    if (["linkedin", "github", "website"].includes(contact.type)) {
      if (!webLink(contact.value) || (contact.type !== "website" && linkType(contact.value) !== contact.type)) issue();
    }
  });

export const ContactsBody = z.object({ contacts: z.array(Contact).max(20) }).superRefine(({ contacts }, ctx) => {
  const ids = contacts.flatMap((contact) => (contact.id ? [contact.id] : []));
  if (new Set(ids).size !== ids.length) ctx.addIssue({ code: "custom", path: ["contacts"], message: "Duplicate contact" });
});

/** One save is atomic. Stable fact IDs keep edits associated with the candidate's original entries. */
export async function saveContacts(userId: string, contacts: z.infer<typeof Contact>[]) {
  return db.transaction(async (tx) => {
    await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for("update");
    const existing = await tx
      .select()
      .from(facts)
      .where(and(eq(facts.userId, userId), eq(facts.kind, "contact")));
    if (contacts.some((contact) => contact.id && !existing.some((fact) => fact.id === contact.id))) throw badRequest("Unknown contact");
    const kept = new Set(contacts.map((contact) => contact.id));
    for (const fact of existing.filter((fact) => fact.status !== "rejected" && !kept.has(fact.id))) {
      await tx.update(facts).set({ status: "rejected", updatedAt: new Date() }).where(eq(facts.id, fact.id));
    }
    for (const [index, contact] of contacts.entries()) {
      const value = ["linkedin", "github", "website"].includes(contact.type) ? webLink(contact.value)! : contact.value;
      const values = {
        text: value,
        data: { type: contact.type, value, ...(contact.label ? { label: contact.label } : {}) },
        status: "confirmed" as const,
        updatedAt: new Date(),
      };
      if (contact.id) await tx.update(facts).set(values).where(eq(facts.id, contact.id));
      else await tx.insert(facts).values({ userId, kind: "contact", source: "candidate", sortOrder: index, ...values });
    }
    return tx
      .select()
      .from(facts)
      .where(and(eq(facts.userId, userId), eq(facts.kind, "contact"), ne(facts.status, "rejected")));
  });
}
