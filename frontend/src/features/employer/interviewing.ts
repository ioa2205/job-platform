/**
 * Interviews and offers (HIRING_PLAN.md H7), both sides. The team: the calendar, the applicant's kit, feedback,
 * "How did it go?" and offers. The candidate: open offers and their answer. Checks here match the API's bounds.
 */
import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { api, unwrap } from "@/api/client";
import type { paths } from "@/api/schema";
import { applicationsKeys } from "@/features/applications/queries";
import { formatSalary } from "@/features/jobs/format";
import { profileKeys } from "@/features/onboarding/queries";
import type { Translator } from "@/i18n";
import { submissionKeys } from "./submissions";

type Json<T> = T extends { content: { "application/json": infer J } } ? J : never;
type Base = "/api/v1/employer/companies/{companyId}";

export type CalendarItem = Json<paths[`${Base}/interviews`]["get"]["responses"][200]>["interviews"][number];
export type Interviewing = Json<paths[`${Base}/submissions/{submissionId}/interviewing`]["get"]["responses"][200]>;
export type Kit = NonNullable<Interviewing["kit"]>;
export type Feedback = Interviewing["feedback"][number];
export type Offer = Interviewing["offers"][number];
export type Outcome = NonNullable<CalendarItem["invite"]["outcome"]>;
export type Rating = Feedback["ratings"][string];
export type Overall = Feedback["overall"];
export type OfferInput = NonNullable<
  paths[`${Base}/submissions/{submissionId}/offers`]["post"]["requestBody"]
>["content"]["application/json"];
export type CandidateOffer = Json<paths["/api/v1/applications/offers"]["get"]["responses"][200]>["items"][number];
export type OfferAnswer = "accept" | "discuss" | "decline";

export const OUTCOMES: readonly Outcome[] = ["next_round", "offer", "not_fit", "no_show"];
export const RATINGS: readonly Rating[] = ["strong", "ok", "weak", "not_covered"];
export const OVERALLS: readonly Overall[] = ["yes", "maybe", "no"];
export const OFFER_ANSWER_MAX_DAYS = 14;
const DAY = 86_400_000;

/** A local calendar day as YYYY-MM-DD. */
export function localDay(at: number): string {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Why an offer can't be sent as filled in, or null. `answerBy` from tomorrow to 14 days ahead, like the API. */
export function offerProblem(input: { amount: number; answerBy: string }, now: number): "amountRequired" | "answerByRange" | null {
  if (!Number.isInteger(input.amount) || input.amount <= 0) return "amountRequired";
  const today = localDay(now);
  if (!input.answerBy || input.answerBy <= today || input.answerBy > localDay(now + OFFER_ANSWER_MAX_DAYS * DAY)) return "answerByRange";
  return null;
}

/** The calendar's three groups (H7): today, the rest of this week (to Sunday), and later. By the interview's time. */
export function calendarGroups<T extends { invite: { startsAt: string } }>(items: T[], now: number) {
  const startOfTomorrow = new Date(now);
  startOfTomorrow.setHours(24, 0, 0, 0);
  const endOfWeek = new Date(now);
  endOfWeek.setHours(0, 0, 0, 0);
  // Monday-first weeks: Sunday is the last day.
  endOfWeek.setDate(endOfWeek.getDate() + (7 - ((endOfWeek.getDay() + 6) % 7)));
  const groups = { today: [] as T[], week: [] as T[], later: [] as T[] };
  for (const item of [...items].sort((a, b) => a.invite.startsAt.localeCompare(b.invite.startsAt))) {
    const at = Date.parse(item.invite.startsAt);
    if (at < startOfTomorrow.getTime()) groups.today.push(item);
    else if (at < endOfWeek.getTime()) groups.week.push(item);
    else groups.later.push(item);
  }
  return groups;
}

/** "How did it go?" is asked for an agreed interview that started and has no outcome yet. */
export const needsOutcome = (invite: { status: string; startsAt: string; outcome: string | null }, now: number) =>
  invite.status === "accepted" && !invite.outcome && Date.parse(invite.startsAt) <= now;

// ── The team ────────────────────────────────────────────────────────────────

export const interviewingKeys = {
  calendar: (companyId: string, postingId: string | null) => ["employer", "interviews", companyId, postingId ?? "all"] as const,
  one: (companyId: string, submissionId: string) => ["employer", "submissions", companyId, "interviewing", submissionId] as const,
};

/** From the start of today to 120 days ahead (the API's longest range). */
export const calendarOptions = (companyId: string, postingId: string | null) =>
  queryOptions({
    queryKey: interviewingKeys.calendar(companyId, postingId),
    queryFn: async () => {
      const from = new Date();
      from.setHours(0, 0, 0, 0);
      const to = new Date(from.getTime() + 119 * DAY);
      return (
        await unwrap(
          api.GET(`/api/v1/employer/companies/{companyId}/interviews`, {
            params: {
              path: { companyId },
              query: { from: from.toISOString(), to: to.toISOString(), ...(postingId ? { postingId } : {}) },
            },
          }),
        )
      ).interviews;
    },
  });

export const interviewingOptions = (companyId: string, submissionId: string) =>
  queryOptions({
    queryKey: interviewingKeys.one(companyId, submissionId),
    queryFn: async () =>
      unwrap(
        api.GET(`/api/v1/employer/companies/{companyId}/submissions/{submissionId}/interviewing`, {
          params: { path: { companyId, submissionId } },
        }),
      ),
  });

/** Everything about this applicant (the page, the lists, the calendar) can change with these. */
function useRefresh(companyId: string) {
  const client = useQueryClient();
  return () =>
    Promise.all([
      client.invalidateQueries({ queryKey: submissionKeys.all(companyId) }),
      client.invalidateQueries({ queryKey: ["employer", "interviews", companyId] }),
    ]).then(() => undefined);
}

export function useBuildKit(companyId: string, submissionId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async () =>
      unwrap(
        api.POST(`/api/v1/employer/companies/{companyId}/submissions/{submissionId}/kit`, {
          params: { path: { companyId, submissionId } },
        }),
      ),
    onSuccess: ({ kit }) =>
      client.setQueryData(interviewingKeys.one(companyId, submissionId), (old: Interviewing | undefined) => (old ? { ...old, kit } : old)),
  });
}

export function useSaveFeedback(companyId: string, submissionId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({
      inviteId,
      ...body
    }: {
      inviteId: string;
      ratings: Record<string, Rating>;
      overall: Overall;
      notes: string | null;
    }) =>
      unwrap(
        api.PUT(`/api/v1/employer/companies/{companyId}/submissions/{submissionId}/invites/{inviteId}/feedback`, {
          params: { path: { companyId, submissionId, inviteId } },
          body,
        }),
      ),
    onSuccess: ({ feedback, summary }) =>
      client.setQueryData(interviewingKeys.one(companyId, submissionId), (old: Interviewing | undefined) =>
        old ? { ...old, feedback, summary } : old,
      ),
  });
}

export function useRecordOutcome(companyId: string, submissionId: string) {
  const refresh = useRefresh(companyId);
  return useMutation({
    mutationFn: async ({ inviteId, outcome }: { inviteId: string; outcome: Outcome }) =>
      (
        await unwrap(
          api.POST(`/api/v1/employer/companies/{companyId}/submissions/{submissionId}/invites/{inviteId}/outcome`, {
            params: { path: { companyId, submissionId, inviteId } },
            body: { outcome },
          }),
        )
      ).invite,
    onSuccess: refresh,
  });
}

export function useSendOffer(companyId: string, submissionId: string) {
  const refresh = useRefresh(companyId);
  return useMutation({
    mutationFn: async (body: OfferInput) =>
      (
        await unwrap(
          api.POST(`/api/v1/employer/companies/{companyId}/submissions/{submissionId}/offers`, {
            params: { path: { companyId, submissionId } },
            body,
          }),
        )
      ).offer,
    onSuccess: refresh,
  });
}

export function useWithdrawOffer(companyId: string, submissionId: string) {
  const refresh = useRefresh(companyId);
  return useMutation({
    mutationFn: async (offerId: string) =>
      (
        await unwrap(
          api.POST(`/api/v1/employer/companies/{companyId}/submissions/{submissionId}/offers/{offerId}/withdraw`, {
            params: { path: { companyId, submissionId, offerId } },
          }),
        )
      ).offer,
    onSuccess: refresh,
  });
}

/** The team's calendar file for an agreed interview (a plain link: the browser downloads it with the session). */
export const calendarFileUrl = (companyId: string, inviteId: string) =>
  `/api/v1/employer/companies/${encodeURIComponent(companyId)}/interviews/${encodeURIComponent(inviteId)}/calendar.ics`;

// ── Candidate ───────────────────────────────────────────────────────────────

export const openOffersOptions = queryOptions({
  queryKey: ["applications", "employer-offers"] as const,
  queryFn: async () => (await unwrap(api.GET("/api/v1/applications/offers"))).items,
  refetchOnWindowFocus: true,
});

/** `onAnswered` runs before the lists refresh, as for invitations: on Today the answered card may unmount. */
export function useAnswerOffer(applicationId: string, onAnswered?: (offer: CandidateOffer) => void) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ offerId, answer }: { offerId: string; answer: OfferAnswer }) =>
      (
        await unwrap(
          api.POST("/api/v1/applications/{id}/offers/{offerId}/answer", {
            params: { path: { id: applicationId, offerId } },
            body: { answer },
          }),
        )
      ).offer,
    onSuccess: async (offer) => {
      onAnswered?.(offer);
      await Promise.all([
        client.invalidateQueries({ queryKey: openOffersOptions.queryKey }),
        client.invalidateQueries({ queryKey: applicationsKeys.one(applicationId) }),
        client.invalidateQueries({ queryKey: applicationsKeys.list }),
        client.invalidateQueries({ queryKey: applicationsKeys.offers }),
        client.invalidateQueries({ queryKey: profileKeys.today }),
      ]);
    },
  });
}

/** The offer's pay as one line: "5 mln so‘m a month, before tax". */
export function offerPay(offer: { amount: number; currency: string; period: string; gross: boolean | null }, i18n: Translator): string {
  const pay = formatSalary(
    { salaryMin: offer.amount, salaryMax: offer.amount, salaryCurrency: offer.currency, salaryPeriod: offer.period },
    i18n,
  );
  const text = [pay?.amount ?? i18n.formatNumber(offer.amount), pay?.period].filter(Boolean).join(" ");
  return offer.gross === null ? text : `${text}, ${i18n.t(offer.gross ? "money.beforeTax" : "money.afterTax")}`;
}

/** A YYYY-MM-DD date as a moment in the middle of that day, so it shows as the same day in any time zone. */
export const dayIso = (date: string) => `${date}T12:00:00`;
