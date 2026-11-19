/**
 * The writing assistant (HIRING_PLAN.md H2): a draft from a few words, suggested lines to keep or remove, the
 * assistant's check, the market pay hint and Post again. Everything the model wrote is shown as text.
 */
import { keepPreviousData, queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api, unwrap } from "@/api/client";
import { formatSalary } from "@/features/jobs/format";
import type { Translator } from "@/i18n";
import type { paths } from "@/api/schema";
import { postingKeys, type Posting } from "./postings";

type Postings = "/api/v1/employer/companies/{companyId}/postings";
export type Assist = Posting["assist"];
export type SuggestedField = Assist["suggested"][number]["field"];
export type Check = NonNullable<Assist["check"]>;
export type Suggestion = Check["suggestions"][number];
export type PayHintResult = paths[`${Postings}/pay-hint`]["get"]["responses"][200]["content"]["application/json"];
export type PayHint = NonNullable<PayHintResult["hint"]>;
export type DraftResult = paths[`${Postings}/draft`]["post"]["responses"][201]["content"]["application/json"];

export const NOTES_MIN = 10;
export const NOTES_MAX = 2000;
export const MAX_PHOTOS = 2;
export const PHOTO_MAX_BYTES = 5 * 1024 * 1024;
export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const MAX_CRITERIA = 8;
/** More must-haves than this and almost nobody shows them all (the API's `too_many_must_haves`). */
export const MUST_HAVES_ADVISED = 6;
/** Codes the model writes; their `message` is the model's own words. Every other code is a rule worded by the app. */
export const MODEL_CODES = ["title_unclear", "duty_vague", "requirement_unclear", "wall_of_text", "soft_skill_must_have"] as const;

export const isModelCode = (code: string) => (MODEL_CODES as readonly string[]).includes(code);

/** Why a photo can't be sent, checked before upload (the API checks again by content). */
export function photoProblem(file: { type: string; size: number }): "unsupported_file" | "photo_too_large" | null {
  if (!(PHOTO_TYPES as readonly string[]).includes(file.type)) return "unsupported_file";
  if (file.size > PHOTO_MAX_BYTES) return "photo_too_large";
  return null;
}

function useStorePosting(companyId: string) {
  const client = useQueryClient();
  return async (posting: Posting) => {
    client.setQueryData(postingKeys.one(companyId, posting.id), posting);
    await client.invalidateQueries({ queryKey: postingKeys.all(companyId), exact: true });
  };
}

export function useDraftFromNotes(companyId: string) {
  const store = useStorePosting(companyId);
  return useMutation({
    mutationFn: async ({ notes, photos }: { notes: string; photos: File[] }): Promise<DraftResult> => {
      const path = "/api/v1/employer/companies/{companyId}/postings/draft" as const;
      const params = { path: { companyId } };
      // The route reads JSON or multipart, so its body has no declared schema.
      if (!photos.length) return unwrap(api.POST(path, { params, body: { notes } as never }));
      const form = new FormData();
      form.append("notes", notes);
      for (const photo of photos) form.append("photos", photo, photo.name);
      return unwrap(api.POST(path, { params, body: form as never, bodySerializer: (b) => b as unknown as FormData }));
    },
    onSuccess: (result) => store(result.posting),
  });
}

export function useDuplicatePosting(companyId: string) {
  const store = useStorePosting(companyId);
  return useMutation({
    mutationFn: async (postingId: string) =>
      (
        await unwrap(
          api.POST("/api/v1/employer/companies/{companyId}/postings/{postingId}/duplicate", { params: { path: { companyId, postingId } } }),
        )
      ).posting,
    onSuccess: store,
  });
}

export type AssistAction =
  | { action: "keep"; field?: SuggestedField; index?: number }
  | { action: "remove"; field: SuggestedField; index: number }
  | { action: "clear_left_out" };

export function useAssistAction(companyId: string, postingId: string) {
  const store = useStorePosting(companyId);
  return useMutation({
    mutationFn: async (body: AssistAction) =>
      (
        await unwrap(
          api.POST("/api/v1/employer/companies/{companyId}/postings/{postingId}/assist", {
            params: { path: { companyId, postingId } },
            body,
          }),
        )
      ).posting,
    onSuccess: store,
  });
}

/** Runs the check (cached by the API per content version) and puts the result on the posting's cache. */
export function useCheckPosting(companyId: string, postingId: string) {
  const client = useQueryClient();
  const keep = (check: Check) =>
    client.setQueryData<Posting>(postingKeys.one(companyId, postingId), (p) => (p ? { ...p, assist: { ...p.assist, check } } : p));
  const run = useMutation({
    mutationFn: () =>
      unwrap(api.POST("/api/v1/employer/companies/{companyId}/postings/{postingId}/check", { params: { path: { companyId, postingId } } })),
    onSuccess: keep,
  });
  const dismiss = useMutation({
    mutationFn: (suggestionId: string) =>
      unwrap(
        api.POST("/api/v1/employer/companies/{companyId}/postings/{postingId}/check/{suggestionId}/dismiss", {
          params: { path: { companyId, postingId, suggestionId } },
        }),
      ),
    onSuccess: keep,
  });
  return { run, dismiss };
}

/** The value after `delay` ms without change. */
export function useDebounced<T>(value: T, delay = 500): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return settled;
}

export const payHintQueryOptions = (companyId: string, title: string, city: string) =>
  queryOptions({
    queryKey: ["employer", "pay-hint", companyId, title, city] as const,
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/employer/companies/{companyId}/postings/pay-hint", {
          params: { path: { companyId }, query: city ? { title, city } : { title } },
        }),
      ),
    staleTime: 10 * 60_000,
    retry: false,
  });

export function usePayHint(companyId: string, title: string, city: string) {
  const settled = useDebounced({ title: title.trim(), city: city.trim() }, 600);
  return useQuery({
    ...payHintQueryOptions(companyId, settled.title, settled.city),
    enabled: settled.title.length >= 3,
    placeholderData: keepPreviousData,
  });
}

/** How many of a pay period make a month; `project` has no fixed length. */
const PER_MONTH: Record<string, number | null> = { month: 1, hour: 168, day: 22, week: 4.33, year: 1 / 12, project: null };

/**
 * The hint's monthly so'm in the posting's currency and period, rounded for reading, or null when they can't be
 * converted honestly (a project, or a currency without a configured rate).
 */
export function hintIn(
  hint: PayHint,
  usdUzsRate: number,
  currency: string,
  period: string,
): { p25: number; median: number; p75: number; currency: "UZS" | "USD"; period: string } | null {
  const perMonth = PER_MONTH[period];
  if (!perMonth) return null;
  const rate = currency === "UZS" ? 1 : currency === "USD" ? usdUzsRate : null;
  if (!rate) return null;
  const convert = (monthlyUzs: number) => {
    const value = monthlyUzs / rate / perMonth;
    const step = currency === "UZS" ? (value >= 1_000_000 ? 100_000 : 1_000) : value >= 1_000 ? 10 : 1;
    return Math.round(value / step) * step;
  };
  return { p25: convert(hint.p25), median: convert(hint.median), p75: convert(hint.p75), currency: currency as "UZS" | "USD", period };
}

/** "Pay more" when the offered maximum (or the minimum, when no maximum) is below the market's lower quarter. */
export function belowMarket(offered: { min: number | null; max: number | null }, p25: number): boolean {
  const top = offered.max ?? offered.min;
  return top !== null && top < p25;
}

/** The position in the form's list of the `index`-th non-empty line (the API counts only non-empty lines). */
export function formIndex(lines: string[], contentIndex: number): number {
  let seen = -1;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i]!.trim()) seen++;
    if (seen === contentIndex) return i;
  }
  return -1;
}

/** A suggestion's words: the app's text for rule codes, the model's message (with what it is about) otherwise. */
export function suggestionText(i18n: Translator, s: Suggestion): string {
  if (isModelCode(s.code)) {
    const about = i18n.tCode("employer.writing.about", s.code);
    return about && s.message ? `${about}: ${s.message}` : (s.message ?? i18n.t("employer.vacancies.checksFallback"));
  }
  const params: Record<string, string | number> = { ...(s.params ?? {}) };
  if (typeof params.p25 === "number")
    params.p25 =
      formatSalary({ salaryMin: params.p25, salaryMax: params.p25, salaryCurrency: "UZS", salaryPeriod: "month" }, i18n)?.amount ?? "";
  return i18n.tCode("employer.writing.codes", s.code, params) ?? i18n.t("employer.vacancies.checksFallback");
}
