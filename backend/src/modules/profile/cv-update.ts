import { createHash } from "node:crypto";
import { and, desc, eq, ne } from "drizzle-orm";
import { db } from "../../db/client.js";
import { documents, facts, users } from "../../db/schema.js";
import { ApiError, notFound } from "../../http/errors.js";
import { canonicalSkill } from "../../lib/skills.js";

type Fact = typeof facts.$inferSelect;
type Document = typeof documents.$inferSelect;
export type CvChange = {
  incoming: Fact;
  current: Fact | null;
  change: "add" | "update" | "unchanged";
  selected: boolean;
  ambiguous: boolean;
};
const text = (value: unknown) => (typeof value === "string" ? value.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ") : "");
const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const ordered = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(ordered)
    : value && typeof value === "object"
      ? Object.fromEntries(
          Object.entries(value)
            .filter(([key, value]) => key !== "textOnly" && value != null && value !== "")
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([key, value]) => [key, ordered(value)]),
        )
      : value;

/** A missing value in the new CV is not evidence that a confirmed detail became untrue. */
function importedData(current: Fact, incoming: Fact): Record<string, unknown> {
  const data = { ...current.data };
  for (const [key, value] of Object.entries(incoming.data))
    if (value != null && value !== "" && !(Array.isArray(value) && value.length === 0)) data[key] = value;
  if (incoming.data.current === true) data.end = null;
  if (current.data.textOnly === true) data.textOnly = false;
  return data;
}

function identity(fact: Fact): string | null {
  const data = fact.data.textOnly === true ? {} : fact.data;
  const key = (...values: unknown[]) => values.map(text).join("|");
  if (["headline", "summary", "location"].includes(fact.kind)) return fact.kind;
  if (fact.kind === "skill") return `skill:${text(canonicalSkill(String(data.name ?? fact.text)))}`;
  if (fact.kind === "language") return `language:${text(data.language ?? fact.text.split(/[—–·]/)[0])}`;
  if (fact.kind === "project" && data.title) return `project:${text(data.title)}`;
  if (["experience", "volunteering"].includes(fact.kind) && data.title && data.company)
    return `${fact.kind}:${key(data.title, data.company, data.start)}`;
  if (fact.kind === "education" && data.institution) return `education:${key(data.institution, data.degree, data.field, data.start)}`;
  if (fact.kind === "certificate" && data.name) return `certificate:${key(data.name, data.issuer)}`;
  if (fact.kind === "contact") {
    const type = text(data.type);
    if (["email", "phone", "linkedin", "github", "telegram"].includes(type)) return `contact:${type}`;
    if (data.label) return `contact:${type}:${text(data.label)}`;
  }
  return null;
}

/** Conservative, deterministic reconciliation. Ambiguous identities require a deliberate choice. */
export function cvChanges(incoming: Fact[], current: Fact[]): CvChange[] {
  const used = new Set<string>();
  const seen = new Set<string>();
  return incoming.flatMap((entry) => {
    const fingerprint = digest([entry.kind, text(entry.text), ordered(entry.data)]);
    if (seen.has(fingerprint)) return [];
    seen.add(fingerprint);
    const sameKind = current.filter((fact) => fact.kind === entry.kind && !used.has(fact.id));
    const exact = sameKind.filter((fact) => text(fact.text) === text(entry.text));
    const key = identity(entry);
    const candidates = exact.length ? exact : key ? sameKind.filter((fact) => identity(fact) === key) : [];
    const previous = candidates.length === 1 ? candidates[0]! : null;
    if (previous) used.add(previous.id);
    const unchanged =
      previous &&
      text(previous.text) === text(entry.text) &&
      digest(ordered(previous.data)) === digest(ordered(importedData(previous, entry)));
    return [
      {
        incoming: previous ? { ...entry, data: importedData(previous, entry) } : entry,
        current: previous,
        change: unchanged ? "unchanged" : previous ? "update" : "add",
        selected: !unchanged && (!previous || previous.source === "cv") && candidates.length <= 1,
        ambiguous: candidates.length > 1,
      },
    ];
  });
}

function revision(doc: Document, current: Fact[], incoming: Fact[]) {
  return digest([
    doc.id,
    doc.status,
    [...current, ...incoming]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((fact) => [fact.id, fact.kind, fact.text, ordered(fact.data), fact.status, fact.source, fact.updatedAt.toISOString()]),
  ]);
}
const stale = () => new ApiError(409, "cv_update_stale", "Your profile or newest CV changed. Review the latest changes again.");
type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function load(tx: Transaction, userId: string, documentId: string, lock = false) {
  const [doc] = await tx
    .select()
    .from(documents)
    .where(and(eq(documents.id, documentId), eq(documents.userId, userId), eq(documents.kind, "cv_original")))
    .limit(1);
  if (!doc) throw notFound("Document");
  const [latest] = await tx
    .select({ id: documents.id })
    .from(documents)
    .where(and(eq(documents.userId, userId), eq(documents.kind, "cv_original")))
    .orderBy(desc(documents.createdAt), desc(documents.id))
    .limit(1);
  if (latest?.id !== doc.id) throw stale();
  if (doc.status !== "processed") throw new ApiError(409, "cv_not_ready", "Wait for your CV to finish processing.");
  const query = tx
    .select()
    .from(facts)
    .where(and(eq(facts.userId, userId), ne(facts.status, "rejected")))
    .orderBy(facts.sortOrder, facts.createdAt, facts.id);
  const rows = await (lock ? query.for("update") : query);
  const current = rows.filter((fact) => fact.status === "confirmed");
  const incoming = rows.filter((fact) => fact.status === "suggested" && fact.source === "cv" && fact.documentId === doc.id);
  const changes = cvChanges(incoming, current);
  const matched = new Set(changes.flatMap((change) => (change.current ? [change.current.id] : [])));
  return {
    doc,
    current,
    incoming,
    changes,
    retained: current.filter((fact) => !matched.has(fact.id)),
    revision: revision(doc, current, incoming),
  };
}

export async function reviewCvUpdate(userId: string, documentId: string) {
  return db.transaction(
    async (tx) => {
      const review = await load(tx, userId, documentId);
      return { ...review, applied: review.doc.analysis?.profileUpdate ?? null };
    },
    { isolationLevel: "repeatable read" },
  );
}

export async function applyCvUpdate(userId: string, documentId: string, expectedRevision: string, acceptedIds: string[]) {
  return db.transaction(async (tx) => {
    await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for("update");
    const review = await load(tx, userId, documentId, true);
    const selection = digest([...new Set(acceptedIds)].sort());
    const applied = review.doc.analysis?.profileUpdate;
    if (applied) {
      if (applied.revision === expectedRevision && applied.selection === selection) return applied;
      throw stale();
    }
    if (review.revision !== expectedRevision) throw stale();
    const accepted = new Set(acceptedIds);
    const available = new Set(review.changes.map((change) => change.incoming.id));
    if ([...accepted].some((id) => !available.has(id))) throw stale();
    let added = 0,
      updated = 0;
    for (const change of review.changes) {
      if (!accepted.has(change.incoming.id) || change.change === "unchanged") continue;
      if (change.current) {
        await tx
          .update(facts)
          .set({
            text: change.incoming.text,
            data: importedData(change.current, change.incoming),
            source: "cv",
            documentId,
            updatedAt: new Date(),
          })
          .where(and(eq(facts.id, change.current.id), eq(facts.userId, userId)));
        updated++;
      } else {
        await tx.update(facts).set({ status: "confirmed", updatedAt: new Date() }).where(eq(facts.id, change.incoming.id));
        added++;
      }
    }
    // Resolve the whole reviewed import, including duplicates and unchecked entries. Historical facts remain intact.
    await tx
      .update(facts)
      .set({ status: "rejected", updatedAt: new Date() })
      .where(and(eq(facts.userId, userId), eq(facts.documentId, documentId), eq(facts.status, "suggested")));
    const result = {
      revision: expectedRevision,
      selection,
      added,
      updated,
      unchanged: review.changes.filter((change) => change.change === "unchanged").length,
      skipped: review.changes.filter((change) => change.change !== "unchanged" && !accepted.has(change.incoming.id)).length,
      appliedAt: new Date().toISOString(),
    };
    await tx
      .update(documents)
      .set({
        analysis: {
          questions: review.doc.analysis?.questions ?? [],
          extractedBy: review.doc.analysis?.extractedBy ?? "unknown",
          factCount: review.doc.analysis?.factCount ?? review.incoming.length,
          profileUpdate: result,
        },
      })
      .where(eq(documents.id, documentId));
    return result;
  });
}
