export const ADMIN_TABS = [
  "overview",
  "costs",
  "ai",
  "growth",
  "traffic",
  "marketplace",
  "people",
  "employers",
  "moderation",
  "operations",
  "system",
] as const;

export type AdminTab = (typeof ADMIN_TABS)[number];

/** The navigation in three groups: the daily queue first, then reports, then the machinery. Every tab appears once. */
export const ADMIN_NAV_GROUPS = [
  { key: "navWork", tabs: ["overview", "moderation", "employers", "people"] },
  { key: "navReports", tabs: ["growth", "traffic", "marketplace", "costs", "ai"] },
  { key: "navPlatform", tabs: ["operations", "system"] },
] as const satisfies ReadonlyArray<{ key: string; tabs: readonly AdminTab[] }>;

export const ADMIN_DAYS = [1, 7, 30, 90] as const;
export type AdminDays = (typeof ADMIN_DAYS)[number];

export type AdminSearch = {
  tab: AdminTab;
  days: AdminDays;
};

export function parseAdminSearch(raw: Record<string, unknown>): AdminSearch {
  const rawTab = typeof raw.tab === "string" ? raw.tab : "overview";
  const tab: AdminTab = (ADMIN_TABS as readonly string[]).includes(rawTab) ? (rawTab as AdminTab) : "overview";

  const n = typeof raw.days === "number" ? raw.days : typeof raw.days === "string" ? Number(raw.days) : 30;
  const days: AdminDays = (ADMIN_DAYS as readonly number[]).includes(n) ? (n as AdminDays) : 30;

  return { tab, days };
}
