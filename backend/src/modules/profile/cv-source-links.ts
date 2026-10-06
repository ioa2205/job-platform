import { eq, inArray, and, desc } from "drizzle-orm";
import { db } from "../../db/client.js";
import { documents, type ApplicationMaterials } from "../../db/schema.js";
import { getFile } from "../../lib/storage.js";
import { attachProjectLinks, type SourceLink } from "../../lib/cv-layout.js";
import { readDocument } from "./cv.js";

/** Older imports lost anchor labels. Recover them from the candidate's original document at generation/export. */
export async function restoreSourceProjectLinks(userId: string, cv: ApplicationMaterials["cv"], documentIds: string[] = []) {
  if (!cv.projects?.length) return cv;
  if (cv.projects.every((project) => project.url)) return cv;
  const docs = await db.query.documents.findMany({
    where: and(
      eq(documents.userId, userId),
      eq(documents.status, "processed"),
      ...(documentIds.length ? [inArray(documents.id, [...new Set(documentIds)])] : []),
    ),
    limit: 5,
    orderBy: [desc(documents.createdAt)],
  });
  const links: SourceLink[] = [];
  for (const doc of docs) {
    try {
      const read = await readDocument(await getFile(doc.storageKey), doc.mimeType);
      links.push(...(read.linkTargets ?? []));
    } catch {
      /* Missing originals must not prevent exporting confirmed profile data. */
    }
  }
  return attachProjectLinks(cv, links);
}
