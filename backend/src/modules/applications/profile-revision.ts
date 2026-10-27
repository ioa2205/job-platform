import { createHash } from "node:crypto";

/** Stable content revision: timestamps, pending imports and job-matching preferences cannot stale a CV. */
export function profileRevision(input: {
  name: string | null;
  facts: Array<{ id: string; kind: string; text: string; data: Record<string, unknown>; sortOrder: number; documentId: string | null }>;
}) {
  const ordered = (value: unknown): unknown =>
    Array.isArray(value)
      ? value.map(ordered)
      : value && typeof value === "object"
        ? Object.fromEntries(
            Object.entries(value)
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([key, item]) => [key, ordered(item)]),
          )
        : value;
  return createHash("sha256")
    .update(JSON.stringify(ordered({ version: 1, name: input.name, facts: [...input.facts].sort((a, b) => a.id.localeCompare(b.id)) })))
    .digest("hex");
}
