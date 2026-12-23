import type { CvDocument } from "@/api/types";
import { MAX_UPLOAD_BYTES } from "@/lib/shrinkImage";

/** What one upload may weigh (lib/shrinkImage.ts), so a large file is refused before it is sent. */
export const MAX_CV_MB = MAX_UPLOAD_BYTES / 1024 / 1024;
/** A photo of a CV may be larger: it is made smaller before it is sent. */
const MAX_PHOTO_MB = 10;

const TYPES: Record<string, string[]> = {
  "application/pdf": ["pdf"],
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ["docx"],
  "image/jpeg": ["jpg", "jpeg"],
  "image/png": ["png"],
  "image/webp": ["webp"],
};

/** For the file picker: the same list as the API accepts (it checks the content again). */
export const CV_ACCEPT = [...Object.keys(TYPES), ...Object.values(TYPES).flatMap((exts) => exts.map((ext) => `.${ext}`))].join(",");

export type CvFileProblem = "tooBig" | "wrongType" | "empty";

/** Why a file can't be sent, or null. Some systems give no type, so the extension counts too. */
export function checkCvFile(file: Pick<File, "name" | "size" | "type">): CvFileProblem | null {
  if (file.size === 0) return "empty";
  if (file.size > (file.type.startsWith("image/") ? MAX_PHOTO_MB : MAX_CV_MB) * 1024 * 1024) return "tooBig";
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  const known = file.type in TYPES || Object.values(TYPES).some((exts) => exts.includes(ext));
  return known ? null : "wrongType";
}

/**
 * Answers to the "No CV?" questions become a short plain-text CV. Each answer keeps its question as a
 * heading, so the reader knows what it is looking at.
 */
export function answersToCv(sections: { question: string; answer: string }[]): string {
  return sections
    .map(({ question, answer }) => ({ question, answer: answer.trim() }))
    .filter(({ answer }) => answer)
    .map(({ question, answer }) => `${question}\n${answer}`)
    .join("\n\n");
}

/** A CV made from the "No CV?" answers has no file name worth showing. */
export function documentName(doc: Pick<CvDocument, "filename" | "mimeType">, answersLabel: string): string {
  return doc.mimeType === "text/plain" && doc.filename === "cv.txt" ? answersLabel : doc.filename;
}
