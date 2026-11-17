const tabs = ["/today", "/jobs", "/applications", "/interviews", "/profile", "/employer", "/employer/company", "/employer/start"];

export function showBackButton(pathname: string): boolean {
  return !tabs.includes(pathname) && !["/onboarding", "/onboarding/", "/onboarding/language", "/employer/"].includes(pathname);
}

export function parentTab(
  pathname: string,
): "/jobs" | "/applications" | "/interviews" | "/profile" | "/today" | "/onboarding/language" | "/employer" {
  if (pathname.startsWith("/jobs/")) return "/jobs";
  if (pathname.startsWith("/applications/")) return "/applications";
  if (pathname.startsWith("/interviews/")) return "/interviews";
  if (pathname.startsWith("/profile/") || pathname.startsWith("/settings/")) return "/profile";
  if (pathname.startsWith("/onboarding/")) return "/onboarding/language";
  if (pathname.startsWith("/employer/")) return "/employer";
  return "/today";
}
