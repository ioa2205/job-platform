import { Link } from "@tanstack/react-router";
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Button, type ButtonProps } from "@/components/Button";
import { buttonClass } from "@/components/buttonStyles";
import { Icon } from "@/components/Icon";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/cn";

type StepPath = "/onboarding/language" | "/onboarding/cv" | "/onboarding/facts" | "/onboarding/preferences";

export function BackStep({ to }: { to: StepPath }) {
  const { t } = useI18n();
  return (
    <Link to={to} className="group inline-flex min-h-11 items-center gap-2 text-[0.9375rem] font-semibold text-ink-2 hover:text-ink">
      <Icon name="arrowLeft" className="transition-transform duration-300 ease-settle group-hover:-translate-x-1" />
      {t("onboarding.back")}
    </Link>
  );
}

const nextSize = "group sm:h-15 sm:px-8 sm:text-[1.0625rem]";
const nextArrow = <Icon name="arrowRight" className="text-lime transition-transform duration-300 ease-settle group-hover:translate-x-1" />;

/** The forward action: a large forest pill with a lime arrow. */
export function NextButton({ children, className, ...props }: ButtonProps) {
  return (
    <Button size="lg" className={cn(nextSize, className)} {...props}>
      {children}
      {nextArrow}
    </Button>
  );
}

/** The forward action when it only moves to another page. */
export function NextLink({ to, children }: { to: "/onboarding/cv" | "/onboarding/facts" | "/today"; children: ReactNode }) {
  return (
    <Link to={to} className={cn(buttonClass({ size: "lg" }), nextSize)}>
      {children}
      {nextArrow}
    </Link>
  );
}

/** A removable value: forest for the candidate's choices, apricot for something to double-check. */
export function Chip({
  children,
  onRemove,
  removeLabel,
  tone = "ink",
}: {
  children: ReactNode;
  onRemove?: () => void;
  removeLabel: string;
  tone?: "ink" | "apricot" | "plain";
}) {
  return (
    <span
      className={cn(
        "inline-flex min-h-11 max-w-full animate-pop items-center gap-2 rounded-full py-1 pr-1.5 pl-4 text-[0.9375rem] font-medium [animation-duration:0.35s]",
        tone === "ink" && "bg-ink text-white",
        tone === "apricot" && "bg-apricot-soft text-apricot-ink",
        tone === "plain" && "bg-canvas text-ink",
        !onRemove && "pr-4",
      )}
    >
      <span className="min-w-0 truncate">{children}</span>
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          aria-label={removeLabel}
          className={cn(
            "flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors",
            tone === "ink" && "bg-white/10 hover:bg-white/20",
            tone === "apricot" && "bg-apricot/30 hover:bg-apricot/50",
            tone === "plain" && "bg-ink/5 hover:bg-ink/10",
          )}
        >
          <Icon name="close" size={12} strokeWidth={2.2} />
        </button>
      )}
    </span>
  );
}

/** "+ Add a role": opens a small field; Enter adds, Escape closes. */
export function AddChip({
  buttonId,
  label,
  placeholder,
  onAdd,
  maxLength = 100,
}: {
  buttonId?: string;
  label: string;
  placeholder: string;
  onAdd: (value: string) => void;
  maxLength?: number;
}) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const id = useId();

  // Opening the field is the person's own action, so the field takes focus.
  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);

  const commit = () => {
    const clean = value.trim().replace(/\s+/g, " ");
    if (clean) onAdd(clean);
    setValue("");
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      commit();
    } else if (event.key === "Escape") {
      setValue("");
      setOpen(false);
    }
  };

  if (!open) {
    return (
      <button
        id={buttonId}
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full bg-surface px-4 text-[0.9375rem] font-semibold text-ink-2 transition-colors hover:bg-lime-soft hover:text-ink"
      >
        <Icon name="plus" size={14} />
        {label}
      </button>
    );
  }
  return (
    <span className="inline-flex min-h-11 items-center rounded-full bg-surface pr-1 pl-4 shadow-[0_0_0_3px_var(--d09-lime)]">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <input
        id={id}
        ref={input}
        value={value}
        maxLength={maxLength}
        placeholder={placeholder}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={onKeyDown}
        onBlur={() => {
          commit();
          setOpen(false);
        }}
        className="w-44 bg-transparent text-[0.9375rem] font-medium text-ink outline-none placeholder:font-normal placeholder:text-ink-4 sm:w-52"
      />
      <button
        type="button"
        // Keep focus in the field so blur doesn't close it before the click lands.
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          commit();
          input.current?.focus();
        }}
        aria-label={label}
        className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-ink text-lime"
      >
        <Icon name="plus" size={14} />
      </button>
    </span>
  );
}

/** An on/off choice shown as a pill; on gets a lime check. */
export function ToggleChip({
  pressed,
  onChange,
  children,
}: {
  pressed: boolean;
  onChange: (pressed: boolean) => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={() => onChange(!pressed)}
      className={cn(
        "inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full px-5 text-[0.9375rem] font-semibold transition-colors duration-200",
        pressed ? "bg-ink pl-2.5 text-white" : "bg-surface text-ink-2 hover:bg-lime-soft hover:text-ink",
      )}
    >
      {pressed && (
        <span
          aria-hidden="true"
          className="flex size-6 animate-pop items-center justify-center rounded-full bg-lime text-ink [animation-duration:0.35s]"
        >
          <Icon name="check" size={12} strokeWidth={2.4} />
        </span>
      )}
      {children}
    </button>
  );
}

/** One labelled row of the preferences form: label on the left on wide screens, above on phones. */
export function FormRow({ label, labelId, children, hint }: { label: string; labelId?: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <div className="grid gap-3 py-4 sm:grid-cols-[13.5rem_minmax(0,1fr)] sm:gap-6">
      <p id={labelId} className="pt-2.5 text-[1.0625rem] font-semibold text-ink">
        {label}
      </p>
      <div className="min-w-0">
        {children}
        {hint && <p className="mt-3 text-sm text-ink-3">{hint}</p>}
      </div>
    </div>
  );
}
