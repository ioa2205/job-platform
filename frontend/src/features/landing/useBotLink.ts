import { useQuery } from "@tanstack/react-query";
import { authConfigQueryOptions } from "@/features/session/queries";
import { telegramLink } from "@/lib/config";

/** The bot's link when Telegram is on; otherwise null (and Telegram calls to action go to sign-up). */
export function useBotLink(): string | null {
  const auth = useQuery(authConfigQueryOptions).data;
  return auth?.telegramEnabled && auth.botUsername ? telegramLink(auth.botUsername) : null;
}
