/**
 * Working as a team (HIRING_PLAN.md H12): roles, assignment, a vacancy's owner and team, interviewers on an
 * interview, the notes thread with mentions, and a vacancy's activity. Team features show only once a company has two
 * or more members.
 */
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, unwrap } from "@/api/client";
import type { paths } from "@/api/schema";
import type { useI18n } from "@/i18n";
import { membersQueryOptions } from "./queries";
import { postingKeys } from "./postings";
import { submissionKeys, type Submission } from "./submissions";
import type { CompanyRole, Member } from "./types";

export type Note = Submission["notes"][number];
type ActivityPath = "/api/v1/employer/companies/{companyId}/postings/{postingId}/activity";
export type ActivityItem = paths[ActivityPath]["get"]["responses"][200]["content"]["application/json"]["activity"][number];

export const NOTE_MAX = 2000;
export const MENTIONS_MAX = 10;
export const TEAM_MAX = 20;
export const INTERVIEWERS_MAX = 10;

/** Owners and recruiters decide; interviewers see only the applicants given to them. */
export const isDeciding = (role: CompanyRole | undefined) => role === "owner" || role === "recruiter";
export const ROLES: readonly CompanyRole[] = ["owner", "recruiter", "interviewer"];

/** Team features (assignment, mentions, a vacancy's team) appear once a company has two or more members. */
export const isTeam = (members: readonly Member[] | undefined) => (members?.length ?? 0) >= 2;

export const memberName = (member: Pick<Member, "displayName"> | undefined, fallback: string) => member?.displayName?.trim() || fallback;

/**
 * Mention suggestions for the word being typed: `@` then letters, at the caret. Returns the query and where the `@`
 * starts, or null when the caret is not in a mention.
 */
export function mentionAt(text: string, caret: number): { query: string; start: number } | null {
  const before = text.slice(0, caret);
  const match = /(^|\s)@([\p{L}\p{N}_'’ʻ‘-]{0,30})$/u.exec(before);
  if (!match) return null;
  return { query: match[2]!, start: caret - match[2]!.length - 1 };
}

/** The colleagues whose name starts any word with the query (case-insensitive), never yourself. */
export function suggestions(members: readonly Member[], query: string, me: string, canMention: (m: Member) => boolean): Member[] {
  const q = query.toLocaleLowerCase();
  return members
    .filter((m) => m.userId !== me && !!m.displayName?.trim() && canMention(m))
    .filter(
      (m) =>
        !q ||
        m
          .displayName!.toLocaleLowerCase()
          .split(/\s+/)
          .some((word) => word.startsWith(q)),
    )
    .slice(0, 6);
}

/** The mentions still written in the text: a chosen colleague whose `@Name` was deleted is not told. */
export function keptMentions(text: string, chosen: readonly Member[]): string[] {
  return [...new Set(chosen.filter((m) => m.displayName && text.includes(`@${m.displayName.trim()}`)).map((m) => m.userId))].slice(
    0,
    MENTIONS_MAX,
  );
}

function useStoreSubmission(companyId: string, submissionId: string) {
  const client = useQueryClient();
  return (patch: Partial<Submission>) => {
    client.setQueryData(submissionKeys.one(companyId, submissionId), (old: Submission | undefined) => (old ? { ...old, ...patch } : old));
  };
}

export function useAddNote(companyId: string, submissionId: string) {
  const store = useStoreSubmission(companyId, submissionId);
  return useMutation({
    mutationFn: async (input: { body: string; mentions: string[] }) =>
      (
        await unwrap(
          api.POST("/api/v1/employer/companies/{companyId}/submissions/{submissionId}/notes", {
            params: { path: { companyId, submissionId } },
            body: input,
          }),
        )
      ).notes,
    onSuccess: (notes) => store({ notes }),
  });
}

export function useDeleteNote(companyId: string, submissionId: string) {
  const store = useStoreSubmission(companyId, submissionId);
  return useMutation({
    mutationFn: async (noteId: string) =>
      (
        await unwrap(
          api.DELETE("/api/v1/employer/companies/{companyId}/submissions/{submissionId}/notes/{noteId}", {
            params: { path: { companyId, submissionId, noteId } },
          }),
        )
      ).notes,
    onSuccess: (notes) => store({ notes }),
  });
}

export function useAssign(companyId: string, submissionId: string) {
  const store = useStoreSubmission(companyId, submissionId);
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (userId: string | null) =>
      (
        await unwrap(
          api.PUT("/api/v1/employer/companies/{companyId}/submissions/{submissionId}/assignee", {
            params: { path: { companyId, submissionId } },
            body: { userId },
          }),
        )
      ).assigneeUserId,
    onSuccess: async (assigneeUserId) => {
      store({ assigneeUserId });
      await client.invalidateQueries({
        queryKey: submissionKeys.all(companyId),
        predicate: (query) => query.queryKey[3] !== "one",
      });
    },
  });
}

export function useSetInterviewers(companyId: string, submissionId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ inviteId, userIds }: { inviteId: string; userIds: string[] }) =>
      (
        await unwrap(
          api.PUT("/api/v1/employer/companies/{companyId}/submissions/{submissionId}/invites/{inviteId}/interviewers", {
            params: { path: { companyId, submissionId, inviteId } },
            body: { userIds },
          }),
        )
      ).invite,
    onSuccess: (invite) => {
      client.setQueryData(submissionKeys.one(companyId, submissionId), (old: Submission | undefined) =>
        old ? { ...old, invites: old.invites.map((i) => (i.id === invite.id ? invite : i)) } : old,
      );
    },
  });
}

export function useSetPostingTeam(companyId: string, postingId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: { ownerUserId: string | null; team: string[] }) =>
      unwrap(
        api.PUT("/api/v1/employer/companies/{companyId}/postings/{postingId}/team", {
          params: { path: { companyId, postingId } },
          body: input,
        }),
      ),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: postingKeys.all(companyId) });
      await client.invalidateQueries({ queryKey: activityKey(companyId, postingId) });
    },
  });
}

const activityKey = (companyId: string, postingId: string) => ["employer", "activity", companyId, postingId] as const;

export const activityQueryOptions = (companyId: string, postingId: string) =>
  queryOptions({
    queryKey: activityKey(companyId, postingId),
    queryFn: async () =>
      (
        await unwrap(
          api.GET("/api/v1/employer/companies/{companyId}/postings/{postingId}/activity", { params: { path: { companyId, postingId } } }),
        )
      ).activity,
  });

export function useMembers(companyId: string) {
  return useQuery({ ...membersQueryOptions(companyId), staleTime: 60_000, enabled: !!companyId });
}

export function activityLine(item: ActivityItem, i18n: Pick<ReturnType<typeof useI18n>, "t" | "tCode">): string {
  const { t } = i18n;
  const name = item.fullName ?? t("teamwork.activity.unnamed");
  const stage = item.stage ? (i18n.tCode("employer.applicants.stage", item.stage) ?? item.stage) : "";
  const action = i18n.tCode("teamwork.activity", item.type.replace(".", "_"), { name, stage, count: item.count ?? 0 }) ?? item.type;
  return `${item.byName ?? t("teamwork.activity.someone")} ${action}`;
}
