import type { QueryClient } from "@tanstack/react-query";
import { api, unwrap } from "@/api/client";
import type { User } from "@/api/types";
import { profileKeys } from "@/features/onboarding/queries";
import { sessionKeys } from "@/features/session/queries";
import { writeSession } from "@/lib/storage";
import { installExternalLinks } from "./links";
import { isMiniApp, webApp, type TelegramWebApp } from "./webApp";

let scriptPromise: Promise<void> | undefined;

// Telegram updates this unversioned script in place, so SRI would break future launches.
// Load only in the Mini App, only from telegram.org; the host CSP must use
// script-src 'self' https://telegram.org (no arbitrary third-party script origins).
export function loadTelegramScript(): Promise<void> {
  if (!isMiniApp() || webApp()) return Promise.resolve();
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://telegram.org/js/telegram-web-app.js";
    script.async = true;
    const finish = (error?: Error) => {
      window.clearTimeout(timer);
      script.onload = null;
      script.onerror = null;
      if (error) {
        script.remove();
        reject(error);
      } else resolve();
    };
    const timer = window.setTimeout(() => finish(new Error("Telegram script timed out")), 3000);
    script.onload = () => finish();
    script.onerror = () => finish(new Error("Telegram script unavailable"));
    document.head.append(script);
  });
  return scriptPromise;
}

function setChrome(app: TelegramWebApp) {
  // Arbitrary header hex colours require 6.9; the background setter accepts them in 6.1.
  if (app.isVersionAtLeast("6.9")) app.setHeaderColor?.("#f1f3ee");
  if (app.isVersionAtLeast("6.1")) app.setBackgroundColor?.("#f1f3ee");
  if (app.isVersionAtLeast("7.10")) app.setBottomBarColor?.("#f1f3ee");
}

export function installMiniAppEvents(app: TelegramWebApp, client: QueryClient): () => void {
  const refresh = () => {
    void client.invalidateQueries({ queryKey: profileKeys.connections });
  };
  const onVisible = () => {
    if (document.visibilityState === "visible") refresh();
  };
  const onTheme = () => setChrome(app);
  document.addEventListener("visibilitychange", onVisible);
  if (app.isVersionAtLeast("8.0")) app.onEvent?.("activated", refresh);
  if (app.isVersionAtLeast("6.0")) app.onEvent?.("themeChanged", onTheme);
  return () => {
    document.removeEventListener("visibilitychange", onVisible);
    if (app.isVersionAtLeast("8.0")) app.offEvent?.("activated", refresh);
    if (app.isVersionAtLeast("6.0")) app.offEvent?.("themeChanged", onTheme);
  };
}

export async function bootMiniApp(client: QueryClient, signal?: AbortSignal): Promise<void> {
  if (!isMiniApp()) return;
  writeSession("tg.miniApp", "1");
  document.documentElement.dataset.miniApp = "";
  try {
    await loadTelegramScript();
    if (signal?.aborted) return;
    const app = webApp();
    if (!app) return;
    if (app.isVersionAtLeast("6.0")) {
      app.ready();
      app.expand();
    }
    if (app.isVersionAtLeast("7.7")) app.disableVerticalSwipes?.();
    setChrome(app);
    const removeLinks = installExternalLinks();
    const removeEvents = installMiniAppEvents(app, client);
    import.meta.hot?.dispose(() => {
      removeLinks();
      removeEvents();
    });
    if (!app.initData) return;
    const { user } = await unwrap(api.POST("/api/v1/auth/telegram", { body: { initData: app.initData }, signal }));
    if (signal?.aborted) return;
    if (client.getQueryData<User | null>(sessionKeys.me)?.id !== user.id) client.clear();
    client.setQueryData(sessionKeys.me, user);
  } catch {
    // Fall back to the ordinary sign-in screens, which explain how to retry in Telegram.
    // Never log initData or the authentication response.
  }
}

/** Stop both waiting and the auth request: a late response must not replace an interactive session. */
export async function bootWithTimeout(client: QueryClient): Promise<void> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    bootMiniApp(client, controller.signal),
    new Promise<void>((resolve) => {
      timer = setTimeout(() => {
        controller.abort();
        resolve();
      }, 4000);
    }),
  ]).finally(() => clearTimeout(timer));
}
