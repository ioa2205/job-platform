/** Public, build-time settings. Everything here ends up in the bundle; never put secrets in VITE_ variables. */
export const config = {
  /** API origin. Empty means same origin (the Vite proxy in development, a reverse proxy or same-site API in production). */
  apiUrl: (import.meta.env.VITE_API_URL ?? "").replace(/\/+$/, ""),
  /** Product name. "ish" is a placeholder until the owner picks the final name; this one variable changes it everywhere. */
  appName: import.meta.env.VITE_APP_NAME || "ish",
} as const;
