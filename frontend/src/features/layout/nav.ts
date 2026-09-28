import type { IconName } from "@/components/Icon";

/** The five main places, in D09 order. Used by the desktop top bar and the phone tab bar. */
export const navItems = [
  { to: "/today", label: "nav.today", icon: "today" },
  { to: "/jobs", label: "nav.jobs", icon: "jobs" },
  { to: "/applications", label: "nav.applications", icon: "applications" },
  { to: "/interviews", label: "nav.interviews", icon: "interviews" },
  { to: "/profile", label: "nav.profile", icon: "profile" },
] as const satisfies readonly { to: string; label: `nav.${string}`; icon: IconName }[];
