import { DropdownMenu } from "radix-ui";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Icon } from "./Icon";

/**
 * Menus built on Radix (keyboard navigation, typeahead, focus return, Escape). D09 look: a white
 * surface with a soft shadow, no border lines; groups are separated by space, not rules.
 */
export const Menu = DropdownMenu.Root;
export const MenuTrigger = DropdownMenu.Trigger;
export const MenuRadioGroup = DropdownMenu.RadioGroup;

export function MenuContent({ className, children, ...props }: ComponentProps<typeof DropdownMenu.Content>) {
  return (
    <DropdownMenu.Portal>
      <DropdownMenu.Content
        sideOffset={10}
        collisionPadding={12}
        className={cn(
          "z-50 min-w-60 rounded-panel bg-surface p-2 text-ink shadow-menu outline-none",
          "origin-(--radix-dropdown-menu-content-transform-origin) data-[state=open]:animate-menu-in",
          className,
        )}
        {...props}
      >
        {children}
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  );
}

const itemClass =
  "flex min-h-11 cursor-pointer items-center gap-3 rounded-2xl px-3 text-[0.9375rem] font-medium outline-none select-none data-highlighted:bg-canvas data-disabled:cursor-default data-disabled:opacity-50";

export function MenuItem({ className, ...props }: ComponentProps<typeof DropdownMenu.Item>) {
  return <DropdownMenu.Item className={cn(itemClass, className)} {...props} />;
}

export function MenuRadioItem({ className, children, ...props }: ComponentProps<typeof DropdownMenu.RadioItem>) {
  return (
    <DropdownMenu.RadioItem className={cn(itemClass, "justify-between", className)} {...props}>
      {children}
      <DropdownMenu.ItemIndicator className="inline-flex size-[1.375rem] items-center justify-center rounded-full bg-lime">
        <Icon name="check" size={12} strokeWidth={2} />
      </DropdownMenu.ItemIndicator>
    </DropdownMenu.RadioItem>
  );
}

export function MenuLabel({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <DropdownMenu.Label className={cn("px-3 pt-2 pb-1 text-[0.8125rem] font-medium text-ink-3", className)}>{children}</DropdownMenu.Label>
  );
}

/** Space between groups. D09 has no divider lines. */
export function MenuGap() {
  return <DropdownMenu.Separator className="h-2" />;
}
