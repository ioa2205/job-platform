import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/api/client";
import type { User } from "@/api/types";
import { sessionKeys } from "@/features/session/queries";
import { readSession, writeSession } from "@/lib/storage";
import { parentTab, showBackButton } from "./back";
import { bootMiniApp, bootWithTimeout, installMiniAppEvents } from "./boot";
import { haptic } from "./haptics";
import { installExternalLinks, linkAction, openExternal } from "./links";
import { isMiniApp, type TelegramWebApp } from "./webApp";

function stub(): TelegramWebApp {
  return {
    initData: "test-data",
    isVersionAtLeast: vi.fn(() => true),
    ready: vi.fn(),
    expand: vi.fn(),
    disableVerticalSwipes: vi.fn(),
    setHeaderColor: vi.fn(),
    setBackgroundColor: vi.fn(),
    setBottomBarColor: vi.fn(),
    openLink: vi.fn(),
    openTelegramLink: vi.fn(),
    onEvent: vi.fn(),
    offEvent: vi.fn(),
    HapticFeedback: { notificationOccurred: vi.fn(), selectionChanged: vi.fn() },
  };
}

beforeEach(() => {
  sessionStorage.clear();
  window.history.replaceState({}, "", "/");
  delete window.Telegram;
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  delete document.documentElement.dataset.miniApp;
  document.querySelectorAll('script[src="https://telegram.org/js/telegram-web-app.js"]').forEach((script) => script.remove());
});

describe("Mini App detection and navigation", () => {
  it.each([
    ["", null, false],
    ["#section", null, false],
    ["#not_tgWebAppData=x", null, false],
    ["#tgWebAppData=abc%26def", null, true],
    ["#tgWebAppVersion=8.0&tgWebAppData=", null, true],
    ["", "1", true],
    ["#section", "0", false],
  ])("detects %s with flag %s", (hash, flag, expected) => expect(isMiniApp(hash, flag)).toBe(expected));

  it("uses guarded session storage, including when the browser blocks it", () => {
    writeSession("tg.miniApp", "1");
    expect(isMiniApp()).toBe(true);
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(readSession("tg.miniApp")).toBeNull();
    expect(() => writeSession("tg.miniApp", "1")).not.toThrow();
    expect(isMiniApp("#tgWebAppData=x")).toBe(true);
  });

  it.each([
    ["/jobs/abc", "/jobs"],
    ["/applications/abc", "/applications"],
    ["/interviews/new", "/interviews"],
    ["/profile/cv", "/profile"],
    ["/settings/account", "/profile"],
    ["/notifications", "/today"],
    ["/onboarding/cv", "/onboarding/language"],
    ["/jobs-other", "/today"],
  ])("maps %s to %s", (path, tab) => expect(parentTab(path)).toBe(tab));

  it("hides back on the five tabs and first setup step only", () => {
    for (const path of ["/today", "/jobs", "/applications", "/interviews", "/profile", "/onboarding/language"])
      expect(showBackButton(path)).toBe(false);
    for (const path of ["/settings/account", "/notifications", "/onboarding/cv", "/jobs/123"]) expect(showBackButton(path)).toBe(true);
  });

  it.each([
    ["https://t.me/x", "", "telegram"],
    ["https://example.com", "", "external"],
    ["mailto:hr@example.com", "_blank", "leave"],
    ["tel:+998123456789", "", "leave"],
    ["/jobs", "", "leave"],
    ["/jobs", "_blank", "external"],
    ["javascript:alert(1)", "", "leave"],
    ["https://t.me.example.com/x", "", "external"],
  ])("routes %s correctly", (url, target, action) => expect(linkAction(url, "http://localhost:3000", target)).toBe(action));

  it("captures nested anchor clicks and cleans up the listener", () => {
    const app = stub();
    window.Telegram = { WebApp: app };
    writeSession("tg.miniApp", "1");
    const cleanup = installExternalLinks();
    const anchor = document.createElement("a");
    anchor.href = "https://t.me/x";
    const span = document.createElement("span");
    anchor.append(span);
    document.body.append(anchor);
    const event = new MouseEvent("click", { bubbles: true, cancelable: true });
    span.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(app.openTelegramLink).toHaveBeenCalledWith("https://t.me/x");
    expect(openExternal("https://example.com")).toBe(true);
    expect(app.openLink).toHaveBeenCalledWith("https://example.com/");
    cleanup();
    anchor.remove();
    expect(openExternal("mailto:x@example.com")).toBe(false);
  });

  it("never sends haptics outside Telegram or to unsupported versions", () => {
    const app = stub();
    window.Telegram = { WebApp: app };
    haptic("success");
    expect(app.HapticFeedback?.notificationOccurred).not.toHaveBeenCalled();
    writeSession("tg.miniApp", "1");
    haptic("success");
    haptic("error");
    haptic("selection");
    expect(app.HapticFeedback?.notificationOccurred).toHaveBeenCalledTimes(2);
    expect(app.HapticFeedback?.selectionChanged).toHaveBeenCalledOnce();
    vi.mocked(app.isVersionAtLeast).mockReturnValue(false);
    haptic("error");
    expect(app.HapticFeedback?.notificationOccurred).toHaveBeenCalledTimes(2);
  });
});

describe("Mini App boot", () => {
  it("never loads the script on the normal website", async () => {
    const { loadTelegramScript } = await import("./boot");
    await loadTelegramScript();
    await bootMiniApp(new QueryClient());
    expect(document.querySelector('script[src*="telegram.org"]')).toBeNull();
    expect(document.documentElement.hasAttribute("data-mini-app")).toBe(false);
  });

  it("loads only once and rejects a missing script after three seconds", async () => {
    vi.useFakeTimers();
    writeSession("tg.miniApp", "1");
    const { loadTelegramScript } = await import("./boot");
    const pending = loadTelegramScript();
    expect(loadTelegramScript()).toBe(pending);
    expect(document.querySelectorAll('script[src*="telegram.org"]')).toHaveLength(1);
    const rejected = expect(pending).rejects.toThrow("timed out");
    await vi.advanceTimersByTimeAsync(3000);
    await rejected;
  });

  it("replaces another cached account and applies light chrome", async () => {
    const app = stub();
    window.Telegram = { WebApp: app };
    window.history.replaceState({}, "", "/#tgWebAppData=x");
    const client = new QueryClient();
    client.setQueryData(sessionKeys.me, { id: "old" });
    client.setQueryData(["private-data"], "old");
    const user = { id: "telegram-user" } as User;
    vi.spyOn(api, "POST").mockResolvedValue({ data: { user }, response: new Response() });
    await bootMiniApp(client);
    expect(client.getQueryData(sessionKeys.me)).toEqual(user);
    expect(client.getQueryData(["private-data"])).toBeUndefined();
    expect(readSession("tg.miniApp")).toBe("1");
    expect(app.ready).toHaveBeenCalledOnce();
    expect(app.expand).toHaveBeenCalledOnce();
    expect(app.setHeaderColor).toHaveBeenCalledWith("#f1f3ee");
    expect(app.setBottomBarColor).toHaveBeenCalledWith("#f1f3ee");
    client.clear();
  });

  it("falls back on sign-in failure without changing the cached session", async () => {
    window.Telegram = { WebApp: stub() };
    writeSession("tg.miniApp", "1");
    vi.spyOn(api, "POST").mockRejectedValue(new Error("unavailable"));
    const client = new QueryClient();
    client.setQueryData(sessionKeys.me, null);
    await expect(bootMiniApp(client)).resolves.toBeUndefined();
    expect(client.getQueryData(sessionKeys.me)).toBeNull();
    client.clear();
  });

  it("aborts a slow auth call at four seconds and ignores its late response", async () => {
    vi.useFakeTimers();
    window.Telegram = { WebApp: stub() };
    writeSession("tg.miniApp", "1");
    let complete: ((value: { data: { user: User }; response: Response }) => void) | undefined;
    const post = vi.spyOn(api, "POST").mockImplementation(
      () =>
        new Promise((resolve) => {
          complete = resolve;
        }),
    );
    const client = new QueryClient();
    const boot = bootWithTimeout(client);
    await vi.advanceTimersByTimeAsync(4000);
    await boot;
    expect(post).toHaveBeenCalledWith(
      "/api/v1/auth/telegram",
      expect.objectContaining({ signal: expect.objectContaining({ aborted: true }) }),
    );
    complete?.({ data: { user: { id: "late" } as User }, response: new Response() });
    await vi.advanceTimersByTimeAsync(0);
    expect(client.getQueryData(sessionKeys.me)).toBeUndefined();
    client.clear();
  });

  it("refetches connections on activation and visibility, removing both listeners", () => {
    const client = new QueryClient();
    const invalidate = vi.spyOn(client, "invalidateQueries");
    const app = stub();
    const cleanup = installMiniAppEvents(app, client);
    const activated = vi.mocked(app.onEvent!).mock.calls.find(([name]) => name === "activated")?.[1];
    activated?.();
    document.dispatchEvent(new Event("visibilitychange"));
    expect(invalidate).toHaveBeenCalledTimes(2);
    cleanup();
    document.dispatchEvent(new Event("visibilitychange"));
    expect(invalidate).toHaveBeenCalledTimes(2);
    expect(app.offEvent).toHaveBeenCalledWith("activated", activated);
    client.clear();
  });
});
