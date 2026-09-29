import { webApp } from "./webApp";

export function linkAction(href: string, origin: string, target = ""): "telegram" | "external" | "leave" {
  let url: URL;
  try {
    url = new URL(href, origin);
  } catch {
    return "leave";
  }
  if (!["https:", "http:"].includes(url.protocol)) return "leave";
  if (url.origin === origin && target !== "_blank") return "leave";
  return url.hostname === "t.me" ? "telegram" : "external";
}

/** True means Telegram handled it; callers may preserve a normal link otherwise. */
export function openExternal(href: string, forceBrowser = false): boolean {
  const app = webApp();
  if (!app?.isVersionAtLeast("6.1")) return false;
  const action = linkAction(href, window.location.origin, "_blank");
  if (action === "leave") return false;
  const url = new URL(href, window.location.origin).href;
  if (action === "telegram" && !forceBrowser && app.openTelegramLink) app.openTelegramLink(url);
  else if (app.openLink) app.openLink(url);
  else return false;
  return true;
}

export function installExternalLinks(): () => void {
  const onClick = (event: MouseEvent) => {
    if (event.defaultPrevented || event.button !== 0) return;
    const anchor = event.target instanceof Element ? event.target.closest("a") : null;
    if (!anchor || linkAction(anchor.href, window.location.origin, anchor.target) === "leave") return;
    if (openExternal(anchor.href)) {
      event.preventDefault();
      event.stopPropagation();
    }
  };
  document.addEventListener("click", onClick, true);
  return () => document.removeEventListener("click", onClick, true);
}
