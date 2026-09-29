import { readSession } from "@/lib/storage";

export interface TelegramWebApp {
  initData: string;
  isVersionAtLeast(version: string): boolean;
  ready(): void;
  expand(): void;
  disableVerticalSwipes?(): void;
  setHeaderColor?(color: string): void;
  setBackgroundColor?(color: string): void;
  setBottomBarColor?(color: string): void;
  BackButton?: {
    show(): void;
    hide(): void;
    onClick(callback: () => void): void;
    offClick(callback: () => void): void;
  };
  openLink?(url: string): void;
  openTelegramLink?(url: string): void;
  HapticFeedback?: {
    notificationOccurred(type: "success" | "error"): void;
    selectionChanged(): void;
  };
  onEvent?(event: "activated" | "themeChanged", callback: () => void): void;
  offEvent?(event: "activated" | "themeChanged", callback: () => void): void;
}

declare global {
  interface Window {
    Telegram?: { WebApp?: TelegramWebApp };
  }
}

/** Read-only detection; boot remembers the launch before the router replaces the hash. */
export function isMiniApp(hash = window.location.hash, sessionFlag = readSession("tg.miniApp")): boolean {
  return new URLSearchParams(hash.replace(/^#/, "")).has("tgWebAppData") || sessionFlag === "1";
}

export function webApp(): TelegramWebApp | undefined {
  return isMiniApp() ? window.Telegram?.WebApp : undefined;
}
