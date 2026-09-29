import { isMiniApp } from "@/features/telegram/webApp";
import { openExternal } from "@/features/telegram/links";
import { isSafeNext } from "@/features/auth/session";

const RETURN_KEY = "connect.return";

/**
 * Google always returns to /settings/connections after connecting Gmail. When the connection was
 * started somewhere else (setup), remember that page for this tab so the return lands back there.
 */
export function rememberConnectReturn(path: string): void {
  try {
    if (isSafeNext(path)) window.sessionStorage.setItem(RETURN_KEY, path);
  } catch {
    // Storage unavailable: the person lands on the connections page instead.
  }
}

export function takeConnectReturn(): string | null {
  try {
    const path = window.sessionStorage.getItem(RETURN_KEY);
    window.sessionStorage.removeItem(RETURN_KEY);
    return isSafeNext(path) ? path : null;
  } catch {
    return null;
  }
}

export function openGmailConsent(url: string, returnPath: string): void {
  if (isMiniApp()) {
    if (!openExternal(url, true)) window.open(url, "_blank", "noopener,noreferrer");
  } else {
    rememberConnectReturn(returnPath);
    window.location.assign(url);
  }
}
