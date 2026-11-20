/**
 * Interview invitations (EMPLOYER_ADMIN_PLAN.md M6), both sides: the employer invites and cancels; the candidate
 * accepts or says "I can't". Times are checked here with the same bounds as the API (one hour to 60 days ahead).
 */
import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { api, unwrap } from "@/api/client";
import type { paths } from "@/api/schema";
import { applicationsKeys } from "@/features/applications/queries";
import { interviewKeys } from "@/features/interviews/queries";
import { profileKeys } from "@/features/onboarding/queries";
import { submissionKeys, type Submission } from "./submissions";

export type EmployerInvite = Submission["invites"][number];
export type InviteFormat = EmployerInvite["format"];
export type DeclineReason = "time" | "not_interested";
export type CandidateInvites = paths["/api/v1/applications/invites"]["get"]["responses"][200]["content"]["application/json"]["items"];
export type CandidateInvite = Omit<CandidateInvites[number], "vacancyId" | "title">;
export type InviteInput =
  paths["/api/v1/employer/companies/{companyId}/submissions/{submissionId}/invites"]["post"]["requestBody"]["content"]["application/json"];

export const INVITE_DURATIONS = [15, 30, 45, 60, 90, 120] as const;
const HOUR = 3_600_000;
const DAY = 86_400_000;

/** Why a chosen time cannot be used, or null. A booked interview with someone added may be from now on (H7). */
export function inviteTimeProblem(startsAt: string, now: number, minLeadMs = HOUR): "soon" | "far" | null {
  const at = Date.parse(startsAt);
  if (!Number.isFinite(at) || at - now < minLeadMs) return "soon";
  if (at - now > 60 * DAY) return "far";
  return null;
}

export const SLOTS_MAX = 3;
const SLOT_GAP_MS = 30 * 60_000;

/** H7: the first problem with the offered times (each as for one time, and 30 minutes apart), or null. */
export function slotsProblem(startsAts: string[], now: number, minLeadMs = HOUR): "soon" | "far" | "tooClose" | null {
  for (const at of startsAts) {
    const problem = inviteTimeProblem(at, now, minLeadMs);
    if (problem) return problem;
  }
  const sorted = startsAts.map((a) => Date.parse(a)).sort((a, b) => a - b);
  for (let i = 1; i < sorted.length; i++) if (sorted[i]! - sorted[i - 1]! < SLOT_GAP_MS) return "tooClose";
  return null;
}

/** https links only, with no spaces or line breaks (they would reach the candidate's calendar file). */
export function isHttpsLink(value: string): boolean {
  if (/\s/.test(value) || [...value].some((ch) => ch.charCodeAt(0) < 0x20 || ch.charCodeAt(0) === 0x7f)) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname.includes(".") && !url.username && !url.password;
  } catch {
    return false;
  }
}

/** The invitation that is still in play (waiting for an answer, or accepted), if any. Newest first from the API. */
export const liveInvite = <T extends { status: string }>(invites: T[]): T | undefined =>
  invites.find((invite) => invite.status === "proposed" || invite.status === "accepted");

// ── Employer ────────────────────────────────────────────────────────────────

/** The applicant, the lists (hasInvite), the overview (next interview) and the calendar change with an invitation. */
function useRefresh(companyId: string) {
  const client = useQueryClient();
  return () =>
    Promise.all([
      client.invalidateQueries({ queryKey: submissionKeys.all(companyId) }),
      client.invalidateQueries({ queryKey: ["employer", "interviews", companyId] }),
    ]).then(() => undefined);
}

export function useCreateInvite(companyId: string, submissionId: string) {
  const refresh = useRefresh(companyId);
  return useMutation({
    mutationFn: async (body: InviteInput) =>
      (
        await unwrap(
          api.POST("/api/v1/employer/companies/{companyId}/submissions/{submissionId}/invites", {
            params: { path: { companyId, submissionId } },
            body,
          }),
        )
      ).invite,
    onSuccess: refresh,
  });
}

export function useCancelInvite(companyId: string, submissionId: string) {
  const refresh = useRefresh(companyId);
  return useMutation({
    mutationFn: async (inviteId: string) =>
      (
        await unwrap(
          api.POST("/api/v1/employer/companies/{companyId}/submissions/{submissionId}/invites/{inviteId}/cancel", {
            params: { path: { companyId, submissionId, inviteId } },
          }),
        )
      ).invite,
    onSuccess: refresh,
  });
}

// ── Candidate ───────────────────────────────────────────────────────────────

export const openInvitesOptions = queryOptions({
  queryKey: ["applications", "invites"] as const,
  queryFn: async () => (await unwrap(api.GET("/api/v1/applications/invites"))).items,
  refetchOnWindowFocus: true,
});

function useAnswered(applicationId: string) {
  const client = useQueryClient();
  return () =>
    Promise.all([
      client.invalidateQueries({ queryKey: openInvitesOptions.queryKey }),
      client.invalidateQueries({ queryKey: applicationsKeys.one(applicationId) }),
      client.invalidateQueries({ queryKey: applicationsKeys.list }),
      client.invalidateQueries({ queryKey: interviewKeys.all }),
      client.invalidateQueries({ queryKey: profileKeys.today }),
    ]).then(() => undefined);
}

/**
 * `onAnswered` runs before the lists refresh: on Today the refreshed list no longer has the invitation, and a card that
 * unmounts never gets the mutate call's own callbacks.
 */
export function useAcceptInvite(applicationId: string, onAnswered?: (invite: CandidateInvite) => void) {
  const answered = useAnswered(applicationId);
  return useMutation({
    // H7: `slotIndex` is the offered time they picked (needed when more than one was offered).
    mutationFn: async ({ inviteId, slotIndex }: { inviteId: string; slotIndex?: number }) =>
      (
        await unwrap(
          api.POST("/api/v1/applications/{id}/invites/{inviteId}/accept", {
            params: { path: { id: applicationId, inviteId } },
            body: slotIndex === undefined ? {} : { slotIndex },
          }),
        )
      ).invite,
    onSuccess: (invite) => {
      onAnswered?.(invite);
      return answered();
    },
  });
}

export function useDeclineInvite(applicationId: string, onAnswered?: (invite: CandidateInvite) => void) {
  const answered = useAnswered(applicationId);
  return useMutation({
    mutationFn: async ({ inviteId, reason }: { inviteId: string; reason: DeclineReason }) =>
      (
        await unwrap(
          api.POST("/api/v1/applications/{id}/invites/{inviteId}/decline", {
            params: { path: { id: applicationId, inviteId } },
            body: { reason },
          }),
        )
      ).invite,
    onSuccess: (invite) => {
      onAnswered?.(invite);
      return answered();
    },
  });
}
