export function pageCategory(pathname: string) {
  const first = pathname.split("/")[1] ?? "";
  if (first === "admin" || pathname.startsWith("/api/")) return null;
  if (!first) return "home";
  if (
    ["today", "jobs", "applications", "interviews", "profile", "settings", "onboarding", "pricing", "privacy", "login", "signup"].includes(
      first,
    )
  )
    return first as
      "today" | "jobs" | "applications" | "interviews" | "profile" | "settings" | "onboarding" | "pricing" | "privacy" | "login" | "signup";
  return "other";
}
