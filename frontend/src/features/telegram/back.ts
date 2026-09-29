const tabs = ["/today", "/jobs", "/applications", "/interviews", "/profile"];

export function showBackButton(pathname: string): boolean {
  return !tabs.includes(pathname) && !["/onboarding", "/onboarding/", "/onboarding/language"].includes(pathname);
}

export function parentTab(pathname: string): "/jobs" | "/applications" | "/interviews" | "/profile" | "/today" | "/onboarding/language" {
  if (pathname.startsWith("/jobs/")) return "/jobs";
  if (pathname.startsWith("/applications/")) return "/applications";
  if (pathname.startsWith("/interviews/")) return "/interviews";
  if (pathname.startsWith("/profile/") || pathname.startsWith("/settings/")) return "/profile";
  if (pathname.startsWith("/onboarding/")) return "/onboarding/language";
  return "/today";
}
