/**
 * Browser storage for per-device conveniences only (the chosen language). Never tokens or personal data:
 * the session lives in an httpOnly cookie. Storage can be missing or throw (private mode, blocked site data),
 * so every access is guarded and callers get null instead.
 */
export function readStored(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeStored(key: string, value: string | null): void {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // Storage unavailable: the preference lasts for this visit only.
  }
}
