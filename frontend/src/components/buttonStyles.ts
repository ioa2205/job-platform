import { cn } from "@/lib/cn";

/**
 * D09 buttons are pills. Forest (ink) is the candidate's action; lime is the action on dark surfaces;
 * white sits on the canvas; quiet is a text-weight secondary choice ("Skip").
 */
export type ButtonVariant = "primary" | "secondary" | "quiet" | "lime" | "night";
export type ButtonSize = "xl" | "lg" | "md" | "sm";

const base =
  "inline-flex shrink-0 cursor-pointer items-center justify-center gap-2.5 rounded-full font-semibold whitespace-nowrap transition-[transform,background-color,color] duration-200 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100 aria-busy:cursor-progress";

const variants: Record<ButtonVariant, string> = {
  primary: "bg-ink text-white hover:bg-ink-hover",
  secondary: "bg-surface text-ink hover:bg-lime-soft",
  quiet: "bg-transparent text-ink-2 hover:text-ink",
  lime: "bg-lime text-ink hover:brightness-95",
  night: "bg-night-raised text-on-night hover:bg-white/15",
};

const sizes: Record<ButtonSize, string> = {
  xl: "h-15 px-7.5 text-[1.0625rem]",
  lg: "h-[3.375rem] px-7 text-base",
  md: "h-11 px-5 text-[0.9375rem]",
  sm: "min-h-[1.875rem] px-3.5 text-[0.8125rem]",
};

export function buttonClass({ variant = "primary", size = "md" }: { variant?: ButtonVariant; size?: ButtonSize } = {}): string {
  return cn(base, variants[variant], sizes[size]);
}
