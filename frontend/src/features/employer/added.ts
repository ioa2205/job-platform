import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, unwrap } from "@/api/client";
import type { Translator } from "@/i18n";
import { MAX_UPLOAD_BYTES, shrinkImage } from "@/lib/shrinkImage";
import { submissionKeys, type SubmissionRow } from "./submissions";

/**
 * Applicants the employer adds (HIRING_PLAN.md H6): CVs that reached them elsewhere. The server checks every file by its
 * content; these checks only spare a round trip for files it would refuse anyway.
 */
export const ADDED_MAX_FILES = 10;
export const ADDED_MAX_BYTES = MAX_UPLOAD_BYTES;
/** A photo may be larger: it is made smaller before it is sent. */
const ADDED_PHOTO_MAX_BYTES = 10 * 1024 * 1024;
const TYPES: Record<string, readonly string[]> = {
  "application/pdf": ["pdf"],
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ["docx"],
  "image/jpeg": ["jpg", "jpeg"],
  "image/png": ["png"],
  "image/webp": ["webp"],
};
export const ADDED_ACCEPT = [...Object.keys(TYPES), ...Object.values(TYPES).flatMap((exts) => exts.map((ext) => `.${ext}`))].join(",");

export type AddedFileProblem = "file_too_large" | "unsupported_file";

/** Why a chosen file can't be added, before sending it; null when the server should have it. */
export function addedFileProblem(file: Pick<File, "name" | "type" | "size">): AddedFileProblem | null {
  const ext = file.name.toLowerCase().split(".").pop() ?? "";
  const known = file.type ? file.type in TYPES : Object.values(TYPES).some((exts) => exts.includes(ext));
  if (!known) return "unsupported_file";
  if (file.size === 0 || file.size > (file.type.startsWith("image/") ? ADDED_PHOTO_MAX_BYTES : ADDED_MAX_BYTES)) return "file_too_large";
  return null;
}

/** Joins newly chosen files to the list, at most 10, skipping a file already in it; `dropped` is how many didn't fit. */
export function mergeFiles(current: readonly File[], incoming: readonly File[]): { files: File[]; dropped: number } {
  const key = (f: File) => `${f.name}:${f.size}:${f.lastModified}`;
  const seen = new Set(current.map(key));
  const files = [...current];
  let dropped = 0;
  for (const file of incoming) {
    if (seen.has(key(file))) continue;
    seen.add(key(file));
    if (files.length >= ADDED_MAX_FILES) dropped += 1;
    else files.push(file);
  }
  return { files, dropped };
}

/**
 * Adds one file as one applicant. Files go one request each, so every file shows its own progress and one refused file
 * (a scan that isn't a CV type, the day's limit) doesn't stop the others.
 */
export function useAddApplicant(companyId: string, postingId: string) {
  return useMutation({
    mutationFn: async (original: File) => {
      const file = await shrinkImage(original);
      const form = new FormData();
      form.append("confirm", "true");
      form.append("files", file, file.name);
      // openapi-fetch leaves FormData alone, so the browser sets the multipart boundary.
      return (
        await unwrap(
          api.POST("/api/v1/employer/companies/{companyId}/postings/{postingId}/applicants", {
            params: { path: { companyId, postingId } },
            body: form as never,
            bodySerializer: (body) => body as unknown as FormData,
          }),
        )
      ).ids;
    },
  });
}

/** After adding: lists, the overview and the vacancy pages count the new people. */
export function useRefreshAfterAdding(companyId: string) {
  const client = useQueryClient();
  return () =>
    Promise.all([
      client.invalidateQueries({ queryKey: submissionKeys.all(companyId) }),
      client.invalidateQueries({ queryKey: ["employer", "postings", companyId] }),
    ]);
}

/** Deletes an applicant the employer added: the row, the review, the notes and the original file. */
export function useDeleteApplicant(companyId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (submissionId: string) =>
      unwrap(
        api.DELETE("/api/v1/employer/companies/{companyId}/submissions/{submissionId}", {
          params: { path: { companyId, submissionId } },
        }),
      ),
    onSuccess: async (_data, submissionId) => {
      client.removeQueries({ queryKey: submissionKeys.one(companyId, submissionId) });
      await Promise.all([
        client.invalidateQueries({ queryKey: submissionKeys.all(companyId) }),
        client.invalidateQueries({ queryKey: ["employer", "postings", companyId] }),
      ]);
    },
  });
}

export const originalPath = (companyId: string, submissionId: string) =>
  `/api/v1/employer/companies/${encodeURIComponent(companyId)}/submissions/${encodeURIComponent(submissionId)}/original`;

/** Where a row came from: "Added by Dilnoza · Telegram"; null for people who applied on the platform. */
export function addedLine(row: Pick<SubmissionRow, "source" | "added">, i18n: Pick<Translator, "t">): string | null {
  if (row.source !== "added" || !row.added) return null;
  const { t } = i18n;
  const who = row.added.by ? t("employer.added.row.by", { name: row.added.by }) : t("employer.added.row.anonymous");
  return row.added.via ? `${who} · ${t(`employer.added.row.via.${row.added.via}`)}` : who;
}

/** The name on a row: what the CV says; "New applicant" for an added person not read yet; withdrawn otherwise. */
export function rowName(row: Pick<SubmissionRow, "fullName" | "source" | "added">, i18n: Pick<Translator, "t">): string {
  if (row.fullName) return row.fullName;
  if (row.source === "added" && row.added?.read) return i18n.t("employer.added.row.unnamed");
  return i18n.t("employer.applicants.withdrawnName");
}

/** An added person whose CV is still being read, or couldn't be read: the row and the page say so. */
export const readState = (row: Pick<SubmissionRow, "source" | "added">) =>
  row.source === "added" && (row.added?.read === "reading" || row.added?.read === "failed") ? row.added.read : null;
