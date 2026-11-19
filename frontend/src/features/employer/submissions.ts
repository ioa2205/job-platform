import { keepPreviousData, queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { api, unwrap } from "@/api/client";
import type { paths } from "@/api/schema";
import type { TailoredCv } from "@/api/types";

type Base = "/api/v1/employer/companies/{companyId}/submissions/{submissionId}";
export type Submission = paths[Base]["get"]["responses"][200]["content"]["application/json"]["submission"];
export type SubmissionList =
  paths["/api/v1/employer/companies/{companyId}/submissions"]["get"]["responses"][200]["content"]["application/json"];
export type SubmissionRow = SubmissionList["items"][number];
export type Overview = paths["/api/v1/employer/companies/{companyId}/overview"]["get"]["responses"][200]["content"]["application/json"];
export type Stage = Submission["stage"];
export type StageFilter = "new" | "shortlisted" | "interview" | "offer" | "rejected" | "all";
export type StageTarget = "shortlisted" | "contacted" | "interview" | "offer" | "hired" | "rejected";
export type RejectionReason = "position_filled" | "other_candidate" | "requirements_not_met" | "not_stated";
/** The assistant's reading on a row and on the applicant's page (HIRING_PLAN.md H3). */
export type RowReview = NonNullable<SubmissionRow["review"]>;
export type Review = NonNullable<Submission["review"]>;
export type ReviewItem = Review["items"][number];
export type ReviewResult = ReviewItem["result"];
/** Orders: fit is only offered inside one vacancy; a posting with must-haves uses it by default. */
export type Sort = "fit" | "newest" | "oldest";
export type BandFilter = "all" | "most" | "some" | "none" | "no_checklist" | "check" | "unreviewed";
export const POSTING_SORTS: readonly Sort[] = ["fit", "newest", "oldest"];
export const COMPANY_SORTS: readonly Sort[] = ["newest", "oldest"];
export const BAND_FILTERS: readonly BandFilter[] = ["all", "most", "some", "none", "check", "unreviewed", "no_checklist"];

/** The pills over every applicant list, in the order the plan gives (section 6). */
export const STAGE_FILTERS: readonly StageFilter[] = ["new", "shortlisted", "interview", "offer", "rejected", "all"];
export const STAGE_TARGETS: readonly StageTarget[] = ["shortlisted", "contacted", "interview", "offer", "hired", "rejected"];
export const REJECTION_REASONS: readonly RejectionReason[] = ["position_filled", "other_candidate", "requirements_not_met", "not_stated"];
const FINAL: readonly Stage[] = ["rejected", "hired", "withdrawn"];

export const isFinal = (stage: Stage) => FINAL.includes(stage);

/** Actions offered for an applicant: every target except where they already are. None once the outcome is final. */
export function stageActions(stage: Stage): StageTarget[] {
  if (isFinal(stage)) return [];
  return STAGE_TARGETS.filter((target) => target !== stage);
}

/** Dot colour per stage: apricot while it needs an answer, forest for the employer's own steps, plain when closed. */
export function stageTone(stage: Stage): "apricot" | "forest" | "muted" {
  if (stage === "new" || stage === "viewed") return "apricot";
  if (stage === "rejected" || stage === "withdrawn") return "muted";
  return "forest";
}

export const submissionKeys = {
  all: (companyId: string) => ["employer", "submissions", companyId] as const,
  list: (companyId: string, postingId: string | null, state: ListState) =>
    [
      "employer",
      "submissions",
      companyId,
      "list",
      postingId ?? "all",
      state.exact ?? state.stage,
      state.sort ?? "default",
      state.band ?? "any",
      state.page,
    ] as const,
  one: (companyId: string, submissionId: string) => ["employer", "submissions", companyId, "one", submissionId] as const,
  overview: (companyId: string) => ["employer", "submissions", companyId, "overview"] as const,
};

export const submissionsQueryOptions = (companyId: string, postingId: string | null, state: ListState) =>
  queryOptions({
    queryKey: submissionKeys.list(companyId, postingId, state),
    queryFn: () => {
      const { stage, page, sort, band, exact } = state;
      const common = { stage, page, ...(band ? { band } : {}) };
      return postingId
        ? unwrap(
            api.GET("/api/v1/employer/companies/{companyId}/postings/{postingId}/submissions", {
              params: { path: { companyId, postingId }, query: { ...common, ...(sort ? { sort } : {}), ...(exact ? { exact } : {}) } },
            }),
          )
        : unwrap(
            api.GET("/api/v1/employer/companies/{companyId}/submissions", {
              params: { path: { companyId }, query: { ...common, ...(sort === "newest" || sort === "oldest" ? { sort } : {}) } },
            }),
          );
    },
    placeholderData: keepPreviousData,
  });

export const submissionQueryOptions = (companyId: string, submissionId: string) =>
  queryOptions({
    queryKey: submissionKeys.one(companyId, submissionId),
    queryFn: async () =>
      (
        await unwrap(
          api.GET("/api/v1/employer/companies/{companyId}/submissions/{submissionId}", { params: { path: { companyId, submissionId } } }),
        )
      ).submission,
  });

export const overviewQueryOptions = (companyId: string) =>
  queryOptions({
    queryKey: submissionKeys.overview(companyId),
    queryFn: () => unwrap(api.GET("/api/v1/employer/companies/{companyId}/overview", { params: { path: { companyId } } })),
    refetchOnWindowFocus: true,
  });

/** Lists and the overview change with every decision; the applicant's own cache takes the answer directly. */
function useStore(companyId: string) {
  const client = useQueryClient();
  return async (submission: Submission) => {
    client.setQueryData(submissionKeys.one(companyId, submission.id), submission);
    await client.invalidateQueries({
      queryKey: submissionKeys.all(companyId),
      predicate: (query) => query.queryKey[3] !== "one",
    });
  };
}

export function useChangeStage(companyId: string) {
  const store = useStore(companyId);
  return useMutation({
    mutationFn: async ({
      submissionId,
      stage,
      rejectionReason,
    }: {
      submissionId: string;
      stage: StageTarget;
      rejectionReason?: RejectionReason;
    }) =>
      (
        await unwrap(
          api.POST("/api/v1/employer/companies/{companyId}/submissions/{submissionId}/stage", {
            params: { path: { companyId, submissionId } },
            body: { stage, ...(rejectionReason ? { rejectionReason } : {}) },
          }),
        )
      ).submission,
    onSuccess: store,
  });
}

/** The employer's own check of one line ("I checked: has it" or "doesn't have it"), or undoing it. */
export function useCheckLine(companyId: string, submissionId: string) {
  const store = useStore(companyId);
  return useMutation({
    mutationFn: async ({ itemId, verdict }: { itemId: string; verdict: "meets" | "not_met" | "clear" }) =>
      (
        await unwrap(
          api.PUT("/api/v1/employer/companies/{companyId}/submissions/{submissionId}/review/items/{itemId}", {
            params: { path: { companyId, submissionId, itemId } },
            body: { verdict },
          }),
        )
      ).submission,
    onSuccess: store,
  });
}

/** "Report a mistake": only the line's id goes to the platform. */
export function useReportLine(companyId: string, submissionId: string) {
  return useMutation({
    mutationFn: async (itemId: string) => {
      const { error } = await api.POST("/api/v1/employer/companies/{companyId}/submissions/{submissionId}/review/report", {
        params: { path: { companyId, submissionId } },
        body: { itemId },
      });
      if (error) throw error;
    },
  });
}

export function useSaveNotes(companyId: string, submissionId: string) {
  const store = useStore(companyId);
  return useMutation({
    mutationFn: async (internalNotes: string) =>
      (
        await unwrap(
          api.PUT("/api/v1/employer/companies/{companyId}/submissions/{submissionId}/notes", {
            params: { path: { companyId, submissionId } },
            body: { internalNotes },
          }),
        )
      ).submission,
    onSuccess: store,
  });
}

/** Contact buttons from the CV: phone, Telegram and email only, as safe links. Anything else is left out. */
export function contactLinks(contacts: Submission["contacts"]): { kind: "call" | "telegram" | "email"; value: string; href: string }[] {
  const links: { kind: "call" | "telegram" | "email"; value: string; href: string }[] = [];
  for (const contact of contacts) {
    const value = contact.value.trim();
    if (contact.type === "phone") {
      const digits = value.replace(/[^\d+]/g, "");
      if (/^\+?\d{9,15}$/.test(digits)) links.push({ kind: "call", value, href: `tel:${digits}` });
    } else if (contact.type === "telegram") {
      const handle = value.replace(/^https?:\/\/t\.me\//i, "").replace(/^@/, "");
      if (/^[A-Za-z][A-Za-z0-9_]{3,31}$/.test(handle))
        links.push({ kind: "telegram", value: `@${handle}`, href: `https://t.me/${handle}` });
    } else if (contact.type === "email" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      links.push({ kind: "email", value, href: `mailto:${value}` });
    }
  }
  return links;
}

export const cvPdfPath = (companyId: string, submissionId: string) =>
  `/api/v1/employer/companies/${encodeURIComponent(companyId)}/submissions/${encodeURIComponent(submissionId)}/cv.pdf`;
export const csvPath = (companyId: string, postingId: string) =>
  `/api/v1/employer/companies/${encodeURIComponent(companyId)}/postings/${encodeURIComponent(postingId)}/submissions.csv`;

/**
 * `exact`: one stage, from the vacancy page's pipeline strip (HIRING_PLAN.md H1); it takes the place of `stage`.
 * `sort` and `band` are left out for the server's default order and for everyone (H3).
 */
export type ListState = { stage: StageFilter; sort?: Sort; band?: BandFilter; page: number; exact?: Stage };

const STAGES: readonly Stage[] = ["new", "viewed", "shortlisted", "contacted", "interview", "offer", "hired", "rejected", "withdrawn"];

/** The inbox filter, order and page from the URL, with safe defaults for anything unexpected. */
export const listSearch = (search: Record<string, unknown>): ListState => ({
  stage: STAGE_FILTERS.includes(search.stage as StageFilter) ? (search.stage as StageFilter) : "all",
  ...(POSTING_SORTS.includes(search.sort as Sort) ? { sort: search.sort as Sort } : {}),
  ...(BAND_FILTERS.includes(search.band as BandFilter) ? { band: search.band as BandFilter } : {}),
  page: Math.min(1000, Math.max(1, Number.parseInt(String(search.page ?? "1"), 10) || 1)),
  ...(STAGES.includes(search.exact as Stage) ? { exact: search.exact as Stage } : {}),
});

type Cv = NonNullable<Submission["cv"]>;
const withRefs = <T extends object>(item: T) => ({ ...item, factIds: [] as string[] });
const entry = (e: Cv["experience"][number]) => ({ ...e, factId: "", bullets: e.bullets.map(withRefs) });

/** The employer's copy carries no fact references; the shared CV renderer only reads the text. */
export function asTailoredCv(cv: Cv): TailoredCv {
  return {
    ...cv,
    summary: cv.summary ? withRefs(cv.summary) : null,
    experience: cv.experience.map(entry),
    projects: cv.projects?.map(entry),
    volunteering: cv.volunteering?.map(entry),
    education: cv.education.map(withRefs),
    achievements: cv.achievements?.map(withRefs),
    skills: cv.skills.map(withRefs),
    languages: cv.languages.map(withRefs),
    certificates: cv.certificates.map(withRefs),
  } as TailoredCv;
}

/**
 * The chip on a row (HIRING_PLAN.md H3 step 8): which message, its numbers and its tone. Null when there is no
 * checklist answer to show (not read yet, applied before H3, AI off): the row keeps the skills it mentions instead.
 */
export type Chip =
  | { key: "all"; count: number; partly: 0; tone: "lime" }
  | { key: "none"; count: number; partly: number; tone: "plain" }
  | { key: "of"; count: number; met: number; partly: number; tone: "soft" | "plain" }
  | { key: "nice"; count: number; met: number; partly: 0; tone: "plain" }
  | { key: "check"; tone: "apricot" };

export function reviewChip(review: RowReview | null | undefined): Chip | null {
  if (!review) return null;
  if (review.band === "check") return { key: "check", tone: "apricot" };
  if (review.mustTotal === null || review.mustMet === null) return null;
  const partly = review.mustPartly ?? 0;
  if (review.mustTotal === 0) {
    if (!review.niceTotal) return null;
    return { key: "nice", count: review.niceTotal, met: review.niceMet ?? 0, partly: 0, tone: "plain" };
  }
  if (review.mustMet === review.mustTotal) return { key: "all", count: review.mustTotal, partly: 0, tone: "lime" };
  if (review.mustMet === 0) return { key: "none", count: review.mustTotal, partly, tone: "plain" };
  return { key: "of", count: review.mustTotal, met: review.mustMet, partly, tone: review.band === "most" ? "soft" : "plain" };
}

/** The status line while there is no current answer: reading, waiting for the allowance, or none. */
export function reviewStatus(review: RowReview | null | undefined): "pending" | "waiting" | "failed" | null {
  if (!review) return null;
  if (review.status === "pending") return "pending";
  if (review.status === "waiting_allowance") return "waiting";
  if (review.status === "failed" && review.mustTotal === null && review.band !== "check") return "failed";
  return null;
}

/** Checklist lines by kind, in the vacancy's order. */
export function reviewGroups(review: Review): { must: ReviewItem[]; nice: ReviewItem[] } {
  return { must: review.items.filter((i) => i.kind === "must"), nice: review.items.filter((i) => i.kind === "nice") };
}
