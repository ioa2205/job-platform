import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useCallback } from "react";
import type { User } from "@/api/types";
import { sessionKeys } from "@/features/session/queries";

const NEXT_KEY = "auth.next";

/** Only same-app paths: "/jobs/12" yes; "//evil.example", "https://…" and "/\evil" no. */
export function isSafeNext(path: unknown): path is string {
  return typeof path === "string" && path.startsWith("/") && !path.startsWith("//") && !path.startsWith("/\\") && path.length < 512;
}

/** Remembers, for this tab, where to go after signing in (the page that asked for sign-in). */
export function rememberNext(path: unknown): void {
  try {
    if (isSafeNext(path)) window.sessionStorage.setItem(NEXT_KEY, path);
  } catch {
    // Storage unavailable: after sign-in the person lands on Today instead.
  }
}

function takeNext(): string | null {
  try {
    const path = window.sessionStorage.getItem(NEXT_KEY);
    window.sessionStorage.removeItem(NEXT_KEY);
    return isSafeNext(path) ? path : null;
  } catch {
    return null;
  }
}

/**
 * Where a signed-in person starts: admins in the console; people whose home is hiring in the hiring workspace
 * (creating a company first if they have none); everyone else in setup until it is finished, then Today.
 * The API reports "candidate" and no companies while the employer side is off.
 */
export function homeFor(
  user: Pick<User, "onboardingStep"> & Partial<Pick<User, "role" | "discoveryReady" | "homeWorkspace" | "companies">>,
): "/today" | "/onboarding" | "/admin" | "/employer" | "/employer/start" {
  if (user.role === "admin") return "/admin";
  if (user.homeWorkspace === "employer") return user.companies?.length ? "/employer" : "/employer/start";
  return candidateHomeFor(user);
}

/** The job-search home, for "Switch to job search". */
export function candidateHomeFor(user: Pick<User, "onboardingStep"> & Partial<Pick<User, "discoveryReady">>): "/today" | "/onboarding" {
  return user.onboardingStep === "done" || user.discoveryReady ? "/today" : "/onboarding";
}

/**
 * After any successful sign-in: forget anything cached from before (another person may have used this
 * device), store the new session's user, and go to where they were headed.
 */
export function useFinishSignIn() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return useCallback(
    (user: User) => {
      queryClient.clear();
      queryClient.setQueryData(sessionKeys.me, user);
      void navigate({ to: takeNext() ?? homeFor(user), replace: true });
    },
    [navigate, queryClient],
  );
}
