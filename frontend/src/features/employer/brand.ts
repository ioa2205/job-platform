/**
 * Sharing, brand and trust (HIRING_PLAN.md H11): the ready Telegram post, the company's logo and photos, its own
 * Telegram channel and its public page address. Image files are checked here first; the API checks them again by
 * content and stores WebP copies without metadata.
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, unwrap } from "@/api/client";
import type { paths } from "@/api/schema";
import { config } from "@/lib/config";
import { shrinkImage } from "@/lib/shrinkImage";
import { employerKeys } from "./queries";
import type { Company } from "./types";

type CompanyPath = "/api/v1/employer/companies/{companyId}";
export type CompanyImages = Company["images"];
export type CompanyChannel = NonNullable<Company["telegramChannel"]>;
export type PostStyle =
  paths[`${CompanyPath}/postings/{postingId}/telegram-post`]["post"]["requestBody"]["content"]["application/json"]["style"];
export type TelegramPost =
  paths[`${CompanyPath}/postings/{postingId}/telegram-post`]["post"]["responses"][200]["content"]["application/json"];

export const POST_STYLES = ["short", "full"] as const satisfies readonly PostStyle[];
export const MAX_PHOTOS = 6;
export const IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const IMAGE_ACCEPT = IMAGE_TYPES.join(",");

/** Why a picture can't be sent, checked before upload (the API's own codes). */
export function imageProblem(file: { type: string; size: number }): "invalid_image" | "image_too_large" | null {
  if (!(IMAGE_TYPES as readonly string[]).includes(file.type)) return "invalid_image";
  if (file.size > IMAGE_MAX_BYTES) return "image_too_large";
  return null;
}

/** The members' private preview of the logo or a photo (the public copies need a verified company). */
export function memberLogoUrl(companyId: string, version: string): string {
  return `${config.apiUrl}/api/v1/employer/companies/${companyId}/logo?v=${encodeURIComponent(version)}`;
}
export function memberPhotoUrl(companyId: string, photo: { id: string; version: string }): string {
  return `${config.apiUrl}/api/v1/employer/companies/${companyId}/photos/${photo.id}?v=${encodeURIComponent(photo.version)}`;
}

/** The company's public page on this site's own address. */
export function publicCompanyUrl(slug: string, origin = window.location.origin): string {
  return `${origin}/c/${slug}`;
}

/** An API image path ("/api/v1/public/…") as a usable address. */
export const apiImageUrl = (path: string) => `${config.apiUrl}${path}`;

function useStoreCompany(companyId: string) {
  const client = useQueryClient();
  return (patch: Partial<Company>) =>
    client.setQueryData<Company>(employerKeys.company(companyId), (old) => (old ? { ...old, ...patch } : old));
}

const multipart = (file: File) => {
  const form = new FormData();
  form.append("file", file, file.name);
  return form;
};
// openapi-fetch leaves FormData alone, so the browser sets the multipart boundary.
const asForm = (body: unknown) => body as FormData;

export function useUploadImage(companyId: string) {
  const store = useStoreCompany(companyId);
  return useMutation({
    mutationFn: async ({ kind, file }: { kind: "logo" | "photo"; file: File }) => {
      const params = { path: { companyId } };
      const body = multipart(await shrinkImage(file)) as never;
      return kind === "logo"
        ? unwrap(api.POST("/api/v1/employer/companies/{companyId}/logo", { params, body, bodySerializer: asForm }))
        : unwrap(api.POST("/api/v1/employer/companies/{companyId}/photos", { params, body, bodySerializer: asForm }));
    },
    onSuccess: ({ images }) => store({ images }),
  });
}

export function useRemoveImage(companyId: string) {
  const store = useStoreCompany(companyId);
  return useMutation({
    mutationFn: async (target: { kind: "logo" } | { kind: "photo"; photoId: string }) =>
      target.kind === "logo"
        ? unwrap(api.DELETE("/api/v1/employer/companies/{companyId}/logo", { params: { path: { companyId } } }))
        : unwrap(
            api.DELETE("/api/v1/employer/companies/{companyId}/photos/{photoId}", {
              params: { path: { companyId, photoId: target.photoId } },
            }),
          ),
    onSuccess: ({ images }) => store({ images }),
  });
}

export function useConnectChannel(companyId: string) {
  const store = useStoreCompany(companyId);
  return useMutation({
    mutationFn: async (username: string) =>
      unwrap(api.PUT("/api/v1/employer/companies/{companyId}/telegram-channel", { params: { path: { companyId } }, body: { username } })),
    onSuccess: ({ channel }) => store({ telegramChannel: channel }),
  });
}

export function useDisconnectChannel(companyId: string) {
  const store = useStoreCompany(companyId);
  return useMutation({
    mutationFn: async () =>
      unwrap(api.DELETE("/api/v1/employer/companies/{companyId}/telegram-channel", { params: { path: { companyId } } })),
    onSuccess: ({ channel }) => store({ telegramChannel: channel }),
  });
}

/** The ready post. The API caches it per content and style, so asking again is cheap. */
export function useTelegramPost(companyId: string, postingId: string) {
  return useMutation({
    mutationFn: async (style: PostStyle): Promise<TelegramPost> =>
      unwrap(
        api.POST("/api/v1/employer/companies/{companyId}/postings/{postingId}/telegram-post", {
          params: { path: { companyId, postingId } },
          body: { style },
        }),
      ),
  });
}
