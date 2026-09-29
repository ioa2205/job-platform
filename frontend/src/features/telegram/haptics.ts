import { webApp } from "./webApp";

export function haptic(type: "success" | "error" | "selection"): void {
  const app = webApp();
  if (!app?.isVersionAtLeast("6.1")) return;
  if (type === "selection") app.HapticFeedback?.selectionChanged();
  else app.HapticFeedback?.notificationOccurred(type);
}
