import { useState } from "react";
import type { User } from "@/api/types";
import { Icon } from "@/components/Icon";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/cn";
import { config } from "@/lib/config";
import { displayNameOf, initialOf } from "./user";

export function Avatar({ user, className }: { user: User; className?: string }) {
  const { locale } = useI18n();
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const initial = initialOf(displayNameOf(user), locale);
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-apricot-soft font-display text-apricot-ink",
        className,
      )}
    >
      {user.avatarUrl && user.avatarUrl !== failedUrl ? (
        <img
          src={`${config.apiUrl}${user.avatarUrl}`}
          crossOrigin="use-credentials"
          alt=""
          className="size-full object-cover"
          onError={() => setFailedUrl(user.avatarUrl)}
        />
      ) : (
        (initial ?? <Icon name="profile" />)
      )}
    </span>
  );
}
