/**
 * Reach and diagnostics (HIRING_PLAN.md H10), the employer's side: who a posting reaches, the daily diagnostics and
 * their actions, the second language and past applicants. Pure helpers are tested in `reach.test.ts`.
 */
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, unwrap } from "@/api/client";
import type { paths } from "@/api/schema";
import type { Translator } from "@/i18n";
import { postingKeys, type Posting, type PostingPage } from "./postings";

type Base = "/api/v1/employer/companies/{companyId}/postings/{postingId}";
export type Reach = paths[`${Base}/reach`]["post"]["responses"][200]["content"]["application/json"];
export type TranslationState = paths[`${Base}/translation`]["get"]["responses"][200]["content"]["application/json"];
export type TranslationEntry = TranslationState["entries"][number];
export type TranslationLanguage = TranslationEntry["language"];
export type TranslationText = NonNullable<paths[`${Base}/translation/{language}`]["put"]["requestBody"]>["content"]["application/json"];
export type PastApplicant = paths[`${Base}/past-applicants`]["get"]["responses"][200]["content"]["application/json"]["items"][number];
export type InviteResult = paths[`${Base}/past-applicants/invite`]["post"]["responses"][200]["content"]["application/json"];
export type Diagnostic = NonNullable<PostingPage["diagnostics"]>["items"][number];

const keys = {
  reach: (companyId: string, postingId: string, version: string) => [...postingKeys.one(companyId, postingId), "reach", version] as const,
  translation: (companyId: string, postingId: string) => [...postingKeys.one(companyId, postingId), "translation"] as const,
  past: (companyId: string, postingId: string) => [...postingKeys.one(companyId, postingId), "past-applicants"] as const,
};

/**
 * Reach of the saved content. `version` (the posting's `updatedAt`) changes the key after each save, so the line
 * follows the saved text; the server caches each version 10 minutes, so this costs nothing while nothing changes.
 */
export const reachQueryOptions = (companyId: string, postingId: string, version: string) =>
  queryOptions({
    queryKey: keys.reach(companyId, postingId, version),
    queryFn: (): Promise<Reach> =>
      unwrap(api.POST(`/api/v1/employer/companies/{companyId}/postings/{postingId}/reach`, { params: { path: { companyId, postingId } } })),
    staleTime: 10 * 60_000,
    retry: false,
  });

/** One line about the reach, never a number the data can't support. */
export function reachText(reach: Reach, i18n: Translator): string {
  const { t } = i18n;
  if (reach.status !== "ok") return t(`reach.line.${reach.status}`);
  if (reach.fits === null) return t("reach.line.few");
  const fits = i18n.formatNumber(reach.fits);
  return reach.activeThisWeek === null
    ? t("reach.line.okQuiet", { fits })
    : t("reach.line.ok", { fits, active: i18n.formatNumber(reach.activeThisWeek) });
}

/** The editor's sections a diagnostic points to (`PostingEditor` gives each its id). */
export const editorSection = {
  title: "posting-role",
  description: "posting-role",
  salary: "posting-pay",
  mustHaves: "posting-need",
  languagesRequired: "posting-need",
} as const;

export type DiagnosticAction = { kind: "edit"; section: (typeof editorSection)[keyof typeof editorSection] } | { kind: "review" };

/** Where a diagnostic's button goes: the editor section of its field, or the review queue for slow answers. */
export function diagnosticAction(d: Diagnostic): DiagnosticAction | null {
  if (d.code === "slow_answers") return { kind: "review" };
  const section = d.field ? editorSection[d.field as keyof typeof editorSection] : undefined;
  return section ? { kind: "edit", section } : null;
}

const param = (d: Diagnostic, key: string) => d.params[key];
const num = (d: Diagnostic, key: string) => {
  const v = param(d, key);
  return typeof v === "number" ? v : Number(v) || 0;
};

/** The card's body, with the stored numbers in the reader's format. Unknown codes return null (not shown). */
export function diagnosticBody(d: Diagnostic, i18n: Translator): string | null {
  const { t, formatNumber } = i18n;
  switch (d.code) {
    case "few_fit":
    case "pay_missing":
      return t(`reach.diagnostics.${d.code}.body`);
    case "pay_below_market":
      return t("reach.diagnostics.pay_below_market.body", {
        median: formatNumber(num(d, "median")),
        sample: formatNumber(num(d, "sample")),
      });
    case "low_open_rate":
      return t("reach.diagnostics.low_open_rate.body", { suggested: formatNumber(num(d, "suggested")), share: num(d, "share") });
    case "low_apply_rate":
      return t("reach.diagnostics.low_apply_rate.body", {
        opened: formatNumber(num(d, "opened")),
        applied: formatNumber(num(d, "applied")),
      });
    case "language_gate":
      return t("reach.diagnostics.language_gate.body", { language: String(param(d, "language") ?? ""), share: num(d, "share") });
    case "too_many_must_haves":
      return t("reach.diagnostics.too_many_must_haves.body", { count: num(d, "count"), advised: num(d, "advised") });
    case "slow_answers":
      return t("reach.diagnostics.slow_answers.body", { count: num(d, "days") });
    default:
      return null;
  }
}

export const translationQueryOptions = (companyId: string, postingId: string) =>
  queryOptions({
    queryKey: keys.translation(companyId, postingId),
    queryFn: (): Promise<TranslationState> =>
      unwrap(
        api.GET(`/api/v1/employer/companies/{companyId}/postings/{postingId}/translation`, { params: { path: { companyId, postingId } } }),
      ),
    // The job translates a minute or so after publishing: look again while an expected entry is missing.
    refetchInterval: (query) => {
      const data = query.state.data;
      if (!data?.aiAvailable) return false;
      return data.targets.some((lang) => !data.entries.some((e) => e.language === lang)) ? 15_000 : false;
    },
  });

export function useSaveTranslation(companyId: string, postingId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ language, text }: { language: TranslationLanguage; text: TranslationText }) =>
      unwrap(
        api.PUT(`/api/v1/employer/companies/{companyId}/postings/{postingId}/translation/{language}`, {
          params: { path: { companyId, postingId, language } },
          body: text,
        }),
      ),
    onSuccess: (data) => client.setQueryData(keys.translation(companyId, postingId), data),
  });
}

/** The original's lines, so each translated line sits under the line it translates. */
export function originalText(content: {
  title?: string | null;
  description?: string | null;
  responsibilities?: string[] | null;
  requirements?: string[] | null;
  benefits?: string[] | null;
}): TranslationText {
  return {
    title: content.title ?? "",
    description: content.description ?? "",
    responsibilities: content.responsibilities ?? [],
    requirements: content.requirements ?? [],
    benefits: content.benefits ?? [],
  };
}

/** A form for one language: the entry when there is one, else empty lines paired with the original's. */
export function translationForm(entry: TranslationEntry | undefined, original: TranslationText): TranslationText {
  const pad = (rows: string[] | undefined, like: string[]) => like.map((_, i) => rows?.[i] ?? "");
  return {
    title: entry?.title ?? "",
    description: entry?.description ?? "",
    responsibilities: pad(entry?.responsibilities, original.responsibilities),
    requirements: pad(entry?.requirements, original.requirements),
    benefits: pad(entry?.benefits, original.benefits),
  };
}

export const pastApplicantsQueryOptions = (companyId: string, postingId: string) =>
  queryOptions({
    queryKey: keys.past(companyId, postingId),
    queryFn: async (): Promise<PastApplicant[]> =>
      (
        await unwrap(
          api.GET(`/api/v1/employer/companies/{companyId}/postings/{postingId}/past-applicants`, {
            params: { path: { companyId, postingId } },
          }),
        )
      ).items,
  });

export function useInvitePast(companyId: string, postingId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (submissionIds: string[]): Promise<InviteResult> =>
      unwrap(
        api.POST(`/api/v1/employer/companies/{companyId}/postings/{postingId}/past-applicants/invite`, {
          params: { path: { companyId, postingId } },
          body: { submissionIds },
        }),
      ),
    onSettled: () => client.invalidateQueries({ queryKey: keys.past(companyId, postingId) }),
  });
}

/** Original plus each language the vacancy is translated into; nothing for drafts or mixed originals. */
export function useTranslationTabs(posting: Posting): TranslationLanguage[] {
  const query = useQuery({ ...translationQueryOptions(posting.companyId, posting.id), enabled: !!posting.vacancyId });
  return posting.vacancyId ? (query.data?.targets ?? []) : [];
}
